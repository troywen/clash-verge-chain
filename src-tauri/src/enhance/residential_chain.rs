//! Multi-hop residential IP landing node (多重桥接 / 落地节点) injection.
//!
//! Landing nodes are stored independently in `<app_home_dir>/chains.json`, so
//! subscription updates and profile switches never overwrite them.
//!
//! Every time the runtime config is rendered, `apply` injects:
//! - Each enabled landing node as a `socks5` or `http` proxy with `dialer-proxy`
//! - An auto front group (`🔗 前置节点`) covering subscription nodes (when needed)
//! - A landing selector group (`🏠 住宅IP落地`), optionally pinned into select groups
//! - A hidden localhost-only HTTP probe listener (`127.0.0.1:<probe_port>`) +
//!   hidden selector (`__chain_probe__`) so the UI can perform real exit-IP checks
//!   through any landing node, landing group, or front node/group.

use crate::utils::dirs;
use serde::{Deserialize, Serialize};
use serde_yaml_ng::{Mapping, Value};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

pub const DIALER_AUTO: &str = "@auto";
pub const DIALER_DIRECT: &str = "DIRECT";

pub const DEFAULT_GROUP_NAME: &str = "🏠 住宅IP落地";
pub const DEFAULT_FRONT_GROUP_NAME: &str = "🔗 前置节点";
pub const DEFAULT_FRONT_TEST_URL: &str = "https://www.gstatic.com/generate_204";
pub const DEFAULT_PROBE_PORT: u16 = 17899;
pub const PROBE_GROUP_NAME: &str = "__chain_probe__";
pub const PROBE_LISTENER_NAME: &str = "__chain_probe_http__";

const FRONT_INFO_KEYWORDS: &[&str] = &[
    "剩余", "到期", "流量", "官网", "套餐", "重置", "expire", "traffic", "reset",
];
const FRONT_INFO_FILTER_REGEX: &str = "(?i)剩余|到期|流量|官网|套餐|重置|expire|traffic|reset";

fn default_true() -> bool {
    true
}
fn default_type() -> String {
    "socks5".to_string()
}
fn default_dialer() -> String {
    DIALER_AUTO.to_string()
}
fn default_group_name() -> String {
    DEFAULT_GROUP_NAME.to_string()
}
fn default_front_group_name() -> String {
    DEFAULT_FRONT_GROUP_NAME.to_string()
}
fn default_front_group_type() -> String {
    "select".to_string()
}
fn default_probe_port() -> u16 {
    DEFAULT_PROBE_PORT
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChainNode {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(rename = "type", default = "default_type")]
    pub proxy_type: String, // "socks5" | "http"
    #[serde(default)]
    pub server: String,
    #[serde(default)]
    pub port: u16,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub tls: bool,
    #[serde(default)]
    pub skip_cert_verify: bool,
    #[serde(default = "default_true")]
    pub udp: bool,
    #[serde(default = "default_dialer")]
    pub dialer: String,
}

impl Default for ChainNode {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            enabled: true,
            proxy_type: default_type(),
            server: String::new(),
            port: 0,
            username: String::new(),
            password: String::new(),
            tls: false,
            skip_cert_verify: false,
            udp: true,
            dialer: default_dialer(),
        }
    }
}

impl ChainNode {
    pub fn runtime_name(&self) -> String {
        let cleaned = sanitize_name(&self.name);
        if cleaned.is_empty() {
            format!("{}:{}", self.server.trim(), self.port)
        } else {
            cleaned
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChainConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub expose: bool,
    #[serde(default = "default_true")]
    pub pin_to_top: bool,
    #[serde(default = "default_group_name")]
    pub group_name: String,
    #[serde(default = "default_front_group_name")]
    pub front_group_name: String,
    #[serde(default = "default_front_group_type")]
    pub front_group_type: String, // "select" | "url-test" | "fallback"
    #[serde(default = "default_probe_port")]
    pub probe_port: u16,
    #[serde(default)]
    pub nodes: Vec<ChainNode>,
}

impl Default for ChainConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            expose: true,
            pin_to_top: true,
            group_name: default_group_name(),
            front_group_name: default_front_group_name(),
            front_group_type: default_front_group_type(),
            probe_port: default_probe_port(),
            nodes: Vec::new(),
        }
    }
}

impl ChainConfig {
    pub fn effective_group_name(&self) -> String {
        let name = sanitize_name(&self.group_name);
        if name.is_empty() {
            DEFAULT_GROUP_NAME.to_string()
        } else {
            name
        }
    }

    pub fn effective_front_name(&self) -> String {
        let name = sanitize_name(&self.front_group_name);
        if name.is_empty() {
            DEFAULT_FRONT_GROUP_NAME.to_string()
        } else {
            name
        }
    }

    pub fn effective_probe_port(&self) -> u16 {
        if self.probe_port == 0 {
            DEFAULT_PROBE_PORT
        } else {
            self.probe_port
        }
    }
}

pub fn chains_path() -> anyhow::Result<PathBuf> {
    Ok(dirs::app_home_dir()?.join("chains.json"))
}

pub fn read_chains() -> ChainConfig {
    let Ok(path) = chains_path() else {
        return ChainConfig::default();
    };
    let Ok(text) = std::fs::read_to_string(path) else {
        return ChainConfig::default();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

pub fn write_chains(cfg: &ChainConfig) -> anyhow::Result<()> {
    let path = chains_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    let content = serde_json::to_string_pretty(cfg)?;
    std::fs::write(&tmp, content)?;
    std::fs::rename(&tmp, &path)?;
    Ok(())
}

pub fn sanitize_name(name: &str) -> String {
    name.replace('`', "").trim().to_string()
}

fn is_info_node(name: &str) -> bool {
    let lower = name.to_lowercase();
    FRONT_INFO_KEYWORDS.iter().any(|kw| lower.contains(kw))
}

fn regex_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for ch in s.chars() {
        if matches!(
            ch,
            '\\' | '.' | '+' | '*' | '?' | '^' | '$' | '(' | ')' | '[' | ']' | '{' | '}' | '|'
        ) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

fn seq_strings(val: Option<&Value>) -> Vec<String> {
    val.and_then(Value::as_sequence)
        .map(|seq| {
            seq.iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

fn is_true(map: &Mapping, key: &str) -> bool {
    map.get(key).and_then(Value::as_bool) == Some(true)
}

fn append_exclude_filter(group: &mut Mapping, pattern: &str) {
    let existing = group
        .get("exclude-filter")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let next = if existing.is_empty() {
        pattern.to_string()
    } else {
        format!("{existing}`{pattern}")
    };
    group.insert("exclude-filter".into(), Value::String(next));
}

fn unique_name(base: &str, used: &mut HashSet<String>) -> String {
    if !used.contains(base) {
        used.insert(base.to_string());
        return base.to_string();
    }
    let mut i = 2u32;
    loop {
        let candidate = format!("{base} ({i})");
        if !used.contains(&candidate) {
            used.insert(candidate.clone());
            return candidate;
        }
        i += 1;
    }
}

/// Entry point called by `enhance::render_runtime_config`.
pub(super) fn apply(config: &mut Mapping) {
    let chains = read_chains();
    if !chains.enabled {
        return;
    }
    apply_chains(config, &chains);
}

/// Pure config transformation (unit-tested without filesystem/Tauri state).
pub fn apply_chains(config: &mut Mapping, chains: &ChainConfig) {
    if !chains.enabled {
        return;
    }

    let mut proxies = config
        .get("proxies")
        .and_then(Value::as_sequence)
        .cloned()
        .unwrap_or_default();
    let mut groups = config
        .get("proxy-groups")
        .and_then(Value::as_sequence)
        .cloned()
        .unwrap_or_default();

    let has_providers = config
        .get("proxy-providers")
        .and_then(Value::as_mapping)
        .is_some_and(|m| !m.is_empty());

    let mut used: HashSet<String> = [
        "DIRECT",
        "REJECT",
        "REJECT-DROP",
        "PASS",
        "PASS-RULE",
        "COMPATIBLE",
        "GLOBAL",
        PROBE_GROUP_NAME,
    ]
    .into_iter()
    .map(str::to_string)
    .collect();

    let mut proxy_names: HashSet<String> = HashSet::new();
    let mut has_non_info_proxy = false;
    for p in &proxies {
        if let Some(n) = p.get("name").and_then(Value::as_str) {
            used.insert(n.to_string());
            proxy_names.insert(n.to_string());
            if !is_info_node(n) {
                has_non_info_proxy = true;
            }
        }
    }
    if let Some(providers) = config.get("proxy-providers").and_then(Value::as_mapping) {
        for (k, _) in providers {
            if let Some(n) = k.as_str() {
                used.insert(n.to_string());
            }
        }
    }

    let mut group_names: HashSet<String> = HashSet::new();
    let mut group_members: HashMap<String, Vec<String>> = HashMap::new();
    for g in &groups {
        if let Some(m) = g.as_mapping()
            && let Some(n) = m.get("name").and_then(Value::as_str)
        {
            used.insert(n.to_string());
            group_names.insert(n.to_string());
            group_members.insert(n.to_string(), seq_strings(m.get("proxies")));
        }
    }

    let has_subscription_nodes = !proxy_names.is_empty() || has_providers;

    let group_name = unique_name(&chains.effective_group_name(), &mut used);
    let front_name = unique_name(&chains.effective_front_name(), &mut used);

    let mut landing_names: Vec<String> = Vec::new();
    let mut dialers: HashSet<String> = HashSet::new();

    for node in &chains.nodes {
        if !node.enabled {
            continue;
        }
        let server = node.server.trim();
        if server.is_empty() || node.port == 0 {
            continue;
        }

        let proxy_type = if node.proxy_type.trim().eq_ignore_ascii_case("http") {
            "http"
        } else {
            "socks5"
        };

        let raw_dialer = node.dialer.trim();
        let resolved_dialer = match raw_dialer {
            "" | DIALER_AUTO => {
                if !has_subscription_nodes {
                    continue;
                }
                Some(front_name.clone())
            }
            DIALER_DIRECT => None,
            "GLOBAL" => {
                if !has_subscription_nodes {
                    continue;
                }
                Some(front_name.clone())
            }
            other => {
                if proxy_names.contains(other) || group_names.contains(other) {
                    Some(other.to_string())
                } else if has_subscription_nodes {
                    log::warn!(
                        "[Chain] front proxy/group `{other}` not found in current profile, fallback to `{front_name}`"
                    );
                    Some(front_name.clone())
                } else {
                    continue;
                }
            }
        };

        let name = unique_name(&node.runtime_name(), &mut used);

        let mut mapping = Mapping::new();
        mapping.insert("name".into(), Value::String(name.clone()));
        mapping.insert("type".into(), Value::String(proxy_type.to_string()));
        mapping.insert("server".into(), Value::String(server.to_string()));
        mapping.insert("port".into(), Value::Number(node.port.into()));
        if !node.username.is_empty() {
            mapping.insert("username".into(), Value::String(node.username.clone()));
        }
        if !node.password.is_empty() {
            mapping.insert("password".into(), Value::String(node.password.clone()));
        }
        if node.tls {
            mapping.insert("tls".into(), Value::Bool(true));
            mapping.insert("skip-cert-verify".into(), Value::Bool(node.skip_cert_verify));
        }
        if proxy_type == "socks5" {
            mapping.insert("udp".into(), Value::Bool(node.udp));
        }
        if let Some(ref d) = resolved_dialer {
            mapping.insert("dialer-proxy".into(), Value::String(d.clone()));
            dialers.insert(d.clone());
        }

        proxies.push(Value::Mapping(mapping));
        landing_names.push(name);
    }

    if landing_names.is_empty() {
        return;
    }

    // Exclude ONLY individual landing proxies from include-all groups (never group_name).
    let landing_exclude = landing_names
        .iter()
        .map(|n| format!("^{}$", regex_escape(n)))
        .collect::<Vec<_>>()
        .join("|");

    // Auto front group containing all subscription nodes except landing nodes & info nodes.
    let need_front = dialers.contains(&front_name);
    if need_front {
        let front_type = match chains.front_group_type.as_str() {
            "url-test" | "fallback" | "select" => chains.front_group_type.as_str(),
            _ => "select",
        };
        let mut front = Mapping::new();
        front.insert("name".into(), Value::String(front_name.clone()));
        front.insert("type".into(), Value::String(front_type.to_string()));
        front.insert("include-all".into(), Value::Bool(true));
        if front_type != "select" {
            front.insert("url".into(), Value::String(DEFAULT_FRONT_TEST_URL.to_string()));
            front.insert("interval".into(), Value::Number(300u64.into()));
            front.insert("lazy".into(), Value::Bool(true));
        }
        let mut exclude = landing_exclude.clone();
        if has_non_info_proxy || has_providers {
            exclude.push('`');
            exclude.push_str(FRONT_INFO_FILTER_REGEX);
        }
        front.insert("exclude-filter".into(), Value::String(exclude));
        group_names.insert(front_name.clone());
        group_members.insert(front_name.clone(), Vec::new());
        groups.push(Value::Mapping(front));
    }

    // Loop protection: groups reachable from any dialer must never contain the landing group.
    let mut forbidden: HashSet<String> = HashSet::new();
    let mut stack: Vec<String> = dialers.iter().cloned().collect();
    while let Some(cur) = stack.pop() {
        if !group_names.contains(&cur) || !forbidden.insert(cur.clone()) {
            continue;
        }
        if let Some(members) = group_members.get(&cur) {
            for m in members {
                if !forbidden.contains(m) {
                    stack.push(m.clone());
                }
            }
        }
    }

    // Prevent existing include-all groups from picking up individual landing proxies.
    for g in &mut groups {
        let Some(m) = g.as_mapping_mut() else {
            continue;
        };
        let name = m.get("name").and_then(Value::as_str).unwrap_or_default();
        if name == front_name {
            continue;
        }
        if is_true(m, "include-all") || is_true(m, "include-all-proxies") {
            append_exclude_filter(m, &landing_exclude);
        }
    }

    // Expose landing group into eligible select groups (and optionally pin to top).
    if chains.expose {
        for g in &mut groups {
            let Some(m) = g.as_mapping_mut() else {
                continue;
            };
            let name = m.get("name").and_then(Value::as_str).unwrap_or_default();
            if forbidden.contains(name) || name == front_name {
                continue;
            }
            if m.get("type").and_then(Value::as_str) != Some("select") {
                continue;
            }
            let mut members = seq_strings(m.get("proxies"));
            if members.is_empty() {
                let has_dynamic = is_true(m, "include-all")
                    || is_true(m, "include-all-proxies")
                    || is_true(m, "include-all-providers")
                    || !seq_strings(m.get("use")).is_empty();
                let filter = m.get("filter").and_then(Value::as_str).unwrap_or_default().trim();
                if has_dynamic && filter.is_empty() {
                    m.insert("proxies".into(), Value::Sequence(vec![Value::String(group_name.clone())]));
                }
                continue;
            }
            let first_upper = members[0].to_uppercase();
            let pinnable =
                chains.pin_to_top && first_upper != "DIRECT" && !first_upper.starts_with("REJECT");
            if pinnable {
                members.insert(0, group_name.clone());
            } else {
                members.push(group_name.clone());
            }
            m.insert(
                "proxies".into(),
                Value::Sequence(members.into_iter().map(Value::String).collect()),
            );
        }
    }

    // Landing selector group placed at the very top of proxy-groups.
    let mut landing_group = Mapping::new();
    landing_group.insert("name".into(), Value::String(group_name.clone()));
    landing_group.insert("type".into(), Value::String("select".to_string()));
    landing_group.insert(
        "proxies".into(),
        Value::Sequence(landing_names.iter().cloned().map(Value::String).collect()),
    );
    groups.insert(0, Value::Mapping(landing_group));

    // Hidden probe group & localhost-only HTTP listener for real exit-IP checks.
    let mut probe_members: Vec<String> = Vec::new();
    let mut seen_probe: HashSet<String> = HashSet::new();
    let mut push_probe = |n: &str| {
        if !n.is_empty() && n != PROBE_GROUP_NAME && n != "GLOBAL" && seen_probe.insert(n.to_string()) {
            probe_members.push(n.to_string());
        }
    };
    push_probe(&group_name);
    for n in &landing_names {
        push_probe(n);
    }
    if need_front {
        push_probe(&front_name);
    }
    for d in &dialers {
        push_probe(d);
    }
    for n in &group_names {
        push_probe(n);
    }
    for n in &proxy_names {
        push_probe(n);
    }

    let mut probe_group = Mapping::new();
    probe_group.insert("name".into(), Value::String(PROBE_GROUP_NAME.to_string()));
    probe_group.insert("type".into(), Value::String("select".to_string()));
    probe_group.insert("hidden".into(), Value::Bool(true));
    probe_group.insert(
        "proxies".into(),
        Value::Sequence(probe_members.into_iter().map(Value::String).collect()),
    );
    groups.push(Value::Mapping(probe_group));

    let mut listeners = config
        .get("listeners")
        .and_then(Value::as_sequence)
        .cloned()
        .unwrap_or_default();
    listeners.retain(|l| l.get("name").and_then(Value::as_str) != Some(PROBE_LISTENER_NAME));
    let mut probe_listener = Mapping::new();
    probe_listener.insert("name".into(), Value::String(PROBE_LISTENER_NAME.to_string()));
    probe_listener.insert("type".into(), Value::String("http".to_string()));
    probe_listener.insert("port".into(), Value::Number(chains.effective_probe_port().into()));
    probe_listener.insert("listen".into(), Value::String("127.0.0.1".to_string()));
    probe_listener.insert("proxy".into(), Value::String(PROBE_GROUP_NAME.to_string()));
    listeners.push(Value::Mapping(probe_listener));

    config.insert("proxies".into(), Value::Sequence(proxies));
    config.insert("proxy-groups".into(), Value::Sequence(groups));
    config.insert("listeners".into(), Value::Sequence(listeners));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_yaml(s: &str) -> Mapping {
        serde_yaml_ng::from_str(s).expect("valid yaml")
    }

    #[test]
    fn auto_front_and_expose_pin_to_top() {
        let mut cfg = parse_yaml(
            r#"
proxies:
  - name: "香港 01"
    type: ss
    server: 1.1.1.1
    port: 443
  - name: "剩余流量：100GB"
    type: ss
    server: 3.3.3.3
    port: 443
proxy-groups:
  - name: "节点选择"
    type: select
    proxies: ["自动选择", "香港 01"]
  - name: "自动选择"
    type: url-test
    include-all: true
  - name: "直连策略"
    type: select
    proxies: ["DIRECT", "节点选择"]
  - name: "动态选择"
    type: select
    include-all: true
"#,
        );

        let chains = ChainConfig {
            enabled: true,
            expose: true,
            pin_to_top: true,
            nodes: vec![ChainNode {
                id: "1".into(),
                name: "美国家宽".into(),
                enabled: true,
                proxy_type: "socks5".into(),
                server: "198.51.100.10".into(),
                port: 1080,
                username: "u".into(),
                password: "p".into(),
                udp: true,
                dialer: DIALER_AUTO.into(),
                ..Default::default()
            }],
            ..Default::default()
        };

        apply_chains(&mut cfg, &chains);

        let proxies = cfg["proxies"].as_sequence().unwrap();
        let landing = proxies
            .iter()
            .find(|p| p.get("name").and_then(Value::as_str) == Some("美国家宽"))
            .expect("landing proxy injected");
        assert_eq!(
            landing.get("dialer-proxy").and_then(Value::as_str),
            Some(DEFAULT_FRONT_GROUP_NAME)
        );

        let groups = cfg["proxy-groups"].as_sequence().unwrap();
        assert_eq!(
            groups[0].get("name").and_then(Value::as_str),
            Some(DEFAULT_GROUP_NAME)
        );

        let main_grp = groups
            .iter()
            .find(|g| g.get("name").and_then(Value::as_str) == Some("节点选择"))
            .unwrap();
        assert_eq!(
            main_grp["proxies"].as_sequence().unwrap()[0].as_str(),
            Some(DEFAULT_GROUP_NAME)
        );

        let direct_grp = groups
            .iter()
            .find(|g| g.get("name").and_then(Value::as_str) == Some("直连策略"))
            .unwrap();
        let direct_members = direct_grp["proxies"].as_sequence().unwrap();
        assert_eq!(direct_members[0].as_str(), Some("DIRECT"));
        assert_eq!(direct_members.last().unwrap().as_str(), Some(DEFAULT_GROUP_NAME));

        let auto_grp = groups
            .iter()
            .find(|g| g.get("name").and_then(Value::as_str) == Some("自动选择"))
            .unwrap();
        let auto_excl = auto_grp["exclude-filter"].as_str().unwrap();
        assert!(auto_excl.contains("^美国家宽$"));
        assert!(!auto_excl.contains(DEFAULT_GROUP_NAME));

        let front_grp = groups
            .iter()
            .find(|g| g.get("name").and_then(Value::as_str) == Some(DEFAULT_FRONT_GROUP_NAME))
            .unwrap();
        assert!(front_grp["exclude-filter"].as_str().unwrap().contains("剩余"));

        let listeners = cfg["listeners"].as_sequence().unwrap();
        assert!(listeners.iter().any(|l| l.get("name").and_then(Value::as_str) == Some(PROBE_LISTENER_NAME)));
    }

    #[test]
    fn loop_protection_and_missing_dialer_fallback() {
        let mut cfg = parse_yaml(
            r#"
proxies:
  - name: "香港 01"
    type: ss
    server: 1.1.1.1
    port: 443
proxy-groups:
  - name: "总选择"
    type: select
    proxies: ["香港组"]
  - name: "香港组"
    type: select
    proxies: ["香港 01"]
"#,
        );

        let chains = ChainConfig {
            enabled: true,
            expose: true,
            pin_to_top: true,
            nodes: vec![
                ChainNode {
                    id: "1".into(),
                    name: "通过香港组".into(),
                    enabled: true,
                    proxy_type: "http".into(),
                    server: "203.0.113.5".into(),
                    port: 8080,
                    dialer: "香港组".into(),
                    ..Default::default()
                },
                ChainNode {
                    id: "2".into(),
                    name: "订阅改名后节点".into(),
                    enabled: true,
                    proxy_type: "socks5".into(),
                    server: "203.0.113.6".into(),
                    port: 1080,
                    dialer: "已被删除的旧节点".into(),
                    ..Default::default()
                },
            ],
            ..Default::default()
        };

        apply_chains(&mut cfg, &chains);

        let groups = cfg["proxy-groups"].as_sequence().unwrap();
        let hk_grp = groups
            .iter()
            .find(|g| g.get("name").and_then(Value::as_str) == Some("香港组"))
            .unwrap();
        assert!(
            !hk_grp["proxies"]
                .as_sequence()
                .unwrap()
                .iter()
                .any(|v| v.as_str() == Some(DEFAULT_GROUP_NAME))
        );

        let proxies = cfg["proxies"].as_sequence().unwrap();
        let fb = proxies
            .iter()
            .find(|p| p.get("name").and_then(Value::as_str) == Some("订阅改名后节点"))
            .unwrap();
        assert_eq!(
            fb.get("dialer-proxy").and_then(Value::as_str),
            Some(DEFAULT_FRONT_GROUP_NAME)
        );
    }
}
