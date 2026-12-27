use super::{CmdResult, StringifyErr as _};
use crate::{
    config::Config,
    core::{CoreManager, handle::Handle},
    enhance::residential_chain::{self, ChainConfig, PROBE_GROUP_NAME},
};
use serde::{Deserialize, Serialize};
use serde_yaml_ng::Value;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

/// Serialize probes so concurrent front + exit checks never fight over `__chain_probe__`.
static PROBE_LOCK: LazyLock<Mutex<()>> = LazyLock::new(|| Mutex::new(()));

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChainCandidates {
    pub groups: Vec<String>,
    pub proxies: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ExitIpInfo {
    pub ok: bool,
    pub ip: String,
    pub country: String,
    pub region: String,
    pub city: String,
    pub isp: String,
    pub org: String,
    pub asn: String,
    pub hosting: bool,
    pub proxy: bool,
    pub mobile: bool,
    pub has_flags: bool,
    pub source: String,
    pub latency_ms: u32,
    pub resolved_path: String,
    pub dialer_path: String,
    pub error: String,
}

#[tauri::command]
#[specta::specta]
pub async fn get_residential_chains() -> CmdResult<ChainConfig> {
    Ok(residential_chain::read_chains())
}

#[tauri::command]
#[specta::specta]
pub async fn save_residential_chains(config: ChainConfig) -> CmdResult<()> {
    residential_chain::write_chains(&config).stringify_err()?;
    // Reload runtime config so injected landing nodes take effect immediately.
    if let Err(err) = CoreManager::global().update_config_forced().await {
        log::warn!("[Chain] reload after saving chains.json failed: {err:#}");
    } else {
        Handle::refresh_clash();
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn query_chain_candidates() -> CmdResult<ChainCandidates> {
    let cfg = residential_chain::read_chains();
    let mut excluded: HashSet<String> = [
        "DIRECT",
        "REJECT",
        "REJECT-DROP",
        "COMPATIBLE",
        "PASS",
        "PASS-RULE",
        "GLOBAL",
        PROBE_GROUP_NAME,
    ]
    .into_iter()
    .map(str::to_string)
    .collect();
    excluded.insert(cfg.effective_group_name());
    excluded.insert(cfg.effective_front_name());
    for node in &cfg.nodes {
        excluded.insert(node.runtime_name());
    }

    let mut groups = Vec::new();
    let mut proxies = Vec::new();

    if let Some(runtime) = Config::runtime().await.latest_arc().config.as_ref() {
        if let Some(seq) = runtime.get("proxy-groups").and_then(Value::as_sequence) {
            for item in seq {
                if item.get("hidden").and_then(Value::as_bool) == Some(true) {
                    continue;
                }
                if let Some(name) = item.get("name").and_then(Value::as_str)
                    && !excluded.contains(name)
                {
                    groups.push(name.to_string());
                }
            }
        }
        if let Some(seq) = runtime.get("proxies").and_then(Value::as_sequence) {
            for item in seq {
                if let Some(name) = item.get("name").and_then(Value::as_str)
                    && !excluded.contains(name)
                {
                    proxies.push(name.to_string());
                }
            }
        }
    }

    Ok(ChainCandidates { groups, proxies })
}

fn collect_dialer_map(runtime: Option<&serde_yaml_ng::Mapping>) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Some(cfg) = runtime else {
        return map;
    };
    if let Some(seq) = cfg.get("proxies").and_then(Value::as_sequence) {
        for item in seq {
            if let (Some(name), Some(dialer)) = (
                item.get("name").and_then(Value::as_str),
                item.get("dialer-proxy").and_then(Value::as_str),
            ) && !dialer.is_empty()
            {
                map.insert(name.to_string(), dialer.to_string());
            }
        }
    }
    map
}

fn resolve_proxy_path(
    proxies: &HashMap<String, tauri_plugin_mihomo::models::Proxy>,
    start: &str,
) -> (String, Option<String>) {
    let mut seen = HashSet::new();
    let mut parts = Vec::new();
    let mut cur = start.to_string();
    let mut leaf = None;

    for _ in 0..12 {
        if cur.is_empty() || !seen.insert(cur.clone()) {
            break;
        }
        parts.push(cur.clone());
        let Some(p) = proxies.get(&cur) else {
            leaf = Some(cur);
            break;
        };
        leaf = Some(cur.clone());
        let Some(now) = p.now.as_deref() else {
            break;
        };
        if now.is_empty() || now == cur {
            break;
        }
        cur = now.to_string();
    }

    (parts.join(" → "), leaf)
}

async fn query_ip_api(client: &reqwest::Client) -> Result<ExitIpInfo, String> {
    #[derive(Deserialize)]
    struct Resp {
        status: Option<String>,
        message: Option<String>,
        query: Option<String>,
        country: Option<String>,
        #[serde(rename = "regionName")]
        region_name: Option<String>,
        city: Option<String>,
        isp: Option<String>,
        org: Option<String>,
        #[serde(rename = "as")]
        asn: Option<String>,
        hosting: Option<bool>,
        proxy: Option<bool>,
        mobile: Option<bool>,
    }
    let resp = client
        .get("http://ip-api.com/json/?lang=zh-CN&fields=status,message,country,regionName,city,isp,org,as,query,proxy,hosting,mobile")
        .send()
        .await
        .map_err(|e| format!("ip-api: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("ip-api: HTTP {}", resp.status()));
    }
    let r: Resp = resp.json().await.map_err(|e| format!("ip-api json: {e}"))?;
    if r.status.as_deref() != Some("success") {
        return Err(format!("ip-api: {}", r.message.unwrap_or_default()));
    }
    Ok(ExitIpInfo {
        ok: true,
        ip: r.query.unwrap_or_default(),
        country: r.country.unwrap_or_default(),
        region: r.region_name.unwrap_or_default(),
        city: r.city.unwrap_or_default(),
        isp: r.isp.unwrap_or_default(),
        org: r.org.unwrap_or_default(),
        asn: r.asn.unwrap_or_default(),
        hosting: r.hosting.unwrap_or(false),
        proxy: r.proxy.unwrap_or(false),
        mobile: r.mobile.unwrap_or(false),
        has_flags: true,
        source: "ip-api.com".to_string(),
        ..Default::default()
    })
}

async fn query_ipinfo(client: &reqwest::Client) -> Result<ExitIpInfo, String> {
    #[derive(Deserialize)]
    struct Resp {
        ip: Option<String>,
        city: Option<String>,
        region: Option<String>,
        country: Option<String>,
        org: Option<String>,
    }
    let resp = client
        .get("https://ipinfo.io/json")
        .send()
        .await
        .map_err(|e| format!("ipinfo: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("ipinfo: HTTP {}", resp.status()));
    }
    let r: Resp = resp.json().await.map_err(|e| format!("ipinfo json: {e}"))?;
    let ip = r.ip.unwrap_or_default();
    if ip.is_empty() {
        return Err("ipinfo: empty response".to_string());
    }
    let org = r.org.unwrap_or_default();
    Ok(ExitIpInfo {
        ok: true,
        ip,
        country: r.country.unwrap_or_default(),
        region: r.region.unwrap_or_default(),
        city: r.city.unwrap_or_default(),
        isp: org.clone(),
        org,
        source: "ipinfo.io".to_string(),
        ..Default::default()
    })
}

async fn query_ipsb(client: &reqwest::Client) -> Result<ExitIpInfo, String> {
    #[derive(Deserialize)]
    struct Resp {
        ip: Option<String>,
        country: Option<String>,
        region: Option<String>,
        city: Option<String>,
        isp: Option<String>,
        organization: Option<String>,
        asn: Option<u64>,
    }
    let resp = client
        .get("https://api.ip.sb/geoip")
        .send()
        .await
        .map_err(|e| format!("ip.sb: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("ip.sb: HTTP {}", resp.status()));
    }
    let r: Resp = resp.json().await.map_err(|e| format!("ip.sb json: {e}"))?;
    let ip = r.ip.unwrap_or_default();
    if ip.is_empty() {
        return Err("ip.sb: empty response".to_string());
    }
    Ok(ExitIpInfo {
        ok: true,
        ip,
        country: r.country.unwrap_or_default(),
        region: r.region.unwrap_or_default(),
        city: r.city.unwrap_or_default(),
        isp: r.isp.unwrap_or_default(),
        org: r.organization.unwrap_or_default(),
        asn: r.asn.map(|a| format!("AS{a}")).unwrap_or_default(),
        source: "ip.sb".to_string(),
        ..Default::default()
    })
}

#[tauri::command]
#[specta::specta]
pub async fn query_chain_exit_ip(name: String) -> CmdResult<ExitIpInfo> {
    let _guard = PROBE_LOCK.lock().await;
    let cfg = residential_chain::read_chains();
    let probe_port = cfg.effective_probe_port();
    let mihomo = Handle::mihomo();

    let snapshot = match mihomo.get_proxies().await {
        Ok(s) => s,
        Err(e) => {
            return Ok(ExitIpInfo {
                error: format!("无法连接 mihomo 内核（请确认核心已启动）：{e}"),
                ..Default::default()
            });
        }
    };

    let (resolved_path, leaf) = resolve_proxy_path(&snapshot.proxies, &name);
    let dialer_map = collect_dialer_map(Config::runtime().await.latest_arc().config.as_ref());
    let dialer_path = leaf
        .as_deref()
        .and_then(|l| dialer_map.get(l))
        .map(|d| resolve_proxy_path(&snapshot.proxies, d).0)
        .unwrap_or_default();

    if !snapshot.proxies.contains_key(&name) {
        return Ok(ExitIpInfo {
            resolved_path,
            dialer_path,
            error: format!("代理 `{name}` 不存在（请确认多重桥接与该节点已启用）"),
            ..Default::default()
        });
    }

    if let Err(e) = mihomo.select_node_for_group(PROBE_GROUP_NAME, &name).await {
        return Ok(ExitIpInfo {
            resolved_path,
            dialer_path,
            error: format!("切换探测通道失败（请先保存一次多重桥接配置以重载探测端口）：{e}"),
            ..Default::default()
        });
    }

    let proxy = match reqwest::Proxy::all(format!("http://127.0.0.1:{probe_port}")) {
        Ok(p) => p,
        Err(e) => {
            return Ok(ExitIpInfo {
                resolved_path,
                dialer_path,
                error: format!("构造本地探测代理失败：{e}"),
                ..Default::default()
            });
        }
    };

    let client = match reqwest::Client::builder()
        .proxy(proxy)
        .timeout(Duration::from_secs(18))
        .user_agent("curl/8.5.0")
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return Ok(ExitIpInfo {
                resolved_path,
                dialer_path,
                error: format!("创建 HTTP 客户端失败：{e}"),
                ..Default::default()
            });
        }
    };

    let mut errs = Vec::new();
    for result_fut in [0, 1, 2] {
        let start = Instant::now();
        let res = match result_fut {
            0 => query_ip_api(&client).await,
            1 => query_ipinfo(&client).await,
            _ => query_ipsb(&client).await,
        };
        match res {
            Ok(mut info) => {
                info.latency_ms = start.elapsed().as_millis().min(u32::MAX as u128) as u32;
                info.resolved_path = resolved_path;
                info.dialer_path = dialer_path;
                return Ok(info);
            }
            Err(err) => errs.push(err),
        }
    }

    Ok(ExitIpInfo {
        resolved_path,
        dialer_path,
        error: errs.join("; "),
        ..Default::default()
    })
}
