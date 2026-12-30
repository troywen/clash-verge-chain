#![cfg(target_os = "windows")]

use crate::{config::Config, process::AsyncHandler};
use anyhow::{Context as _, Result, anyhow};
use clash_verge_logging::{Type, logging};
use clash_verge_task::scheduled_task::{self, CoalescingJob};
use quick_xml::escape::escape;
use std::{
    ffi::c_void,
    path::Path,
    process::ExitCode,
    ptr,
    sync::{
        LazyLock,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    time::Duration,
};
use windows::{
    Win32::{
        Foundation::{E_ACCESSDENIED, ERROR_FILE_NOT_FOUND},
        System::{
            Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize},
            TaskScheduler::{
                ITaskFolder, ITaskService, TASK_CREATE_OR_UPDATE, TASK_LOGON_SERVICE_ACCOUNT, TaskScheduler,
            },
            Variant::VARIANT,
        },
    },
    core::{BSTR, Error as WindowsError},
};
use windows_sys::Win32::{
    Foundation::{HANDLE, NO_ERROR},
    NetworkManagement::{
        IpHelper::{
            CancelMibChangeNotify2, FreeMibTable, GetIfEntry2, GetIpInterfaceTable, IF_TYPE_PROP_VIRTUAL,
            IF_TYPE_SOFTWARE_LOOPBACK, IF_TYPE_TUNNEL, MIB_IF_ROW2, MIB_IPINTERFACE_ROW, MIB_IPINTERFACE_TABLE,
            MIB_NOTIFICATION_TYPE, NotifyIpInterfaceChange, SetIpInterfaceEntry,
        },
        Ndis::{NdisPhysicalMedium802_3, NdisPhysicalMediumNative802_11},
    },
    Networking::WinSock::AF_INET,
};

const GUARD_TASK_NAME: &str = "ClashTUN-DisableIPForwarding";
const SYSTEM_USER_SID: &str = "S-1-5-18";
const DEFAULT_TUN_DEVICE: &str = "Mihomo";

const CLI_FIX_FLAG: &str = "--fix-tun-forwarding";
const CLI_INSTALL_FLAG: &str = "--install-tun-guard";
const CLI_REMOVE_FLAG: &str = "--remove-tun-guard";

const EXCLUDED_DESCRIPTION_SUBSTRINGS: &[&str] = &[
    "hyper-v",
    "wsl",
    "kernel debug",
    "wintun",
    "meta tunnel",
    "tap-windows",
    "wireguard",
    "tailscale",
    "zerotier",
];

static PROMPTED_INSTALL_THIS_SESSION: AtomicBool = AtomicBool::new(false);
static NOTIFY_HANDLE: AtomicUsize = AtomicUsize::new(0);

static RECHECK_JOB: LazyLock<CoalescingJob> = LazyLock::new(|| {
    AsyncHandler::start_driver(scheduled_task::coalescing(recheck_after_interface_change, || {
        logging!(error, Type::Core, "Windows TUN forwarding guard panicked");
    }))
});

#[derive(Debug, Clone, Copy)]
struct InterfaceInfo<'a> {
    if_type: u32,
    physical_medium: i32,
    alias: &'a str,
    description: &'a str,
}

fn should_disable_ipv4_forwarding(info: &InterfaceInfo<'_>, tun_device: &str) -> bool {
    if matches!(
        info.if_type,
        IF_TYPE_SOFTWARE_LOOPBACK | IF_TYPE_PROP_VIRTUAL | IF_TYPE_TUNNEL
    ) {
        return false;
    }
    if info.physical_medium != NdisPhysicalMedium802_3 && info.physical_medium != NdisPhysicalMediumNative802_11 {
        return false;
    }
    if !tun_device.is_empty() && info.alias.eq_ignore_ascii_case(tun_device) {
        return false;
    }
    if info
        .alias
        .get(..9)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case("vethernet"))
    {
        return false;
    }
    let desc_lower = info.description.to_ascii_lowercase();
    !EXCLUDED_DESCRIPTION_SUBSTRINGS
        .iter()
        .any(|needle| desc_lower.contains(needle))
}

fn utf16_array_to_string(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

struct MibTableGuard(*mut MIB_IPINTERFACE_TABLE);

impl Drop for MibTableGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                FreeMibTable(self.0.cast::<c_void>());
            }
        }
    }
}

fn query_if_row(row: &MIB_IPINTERFACE_ROW) -> Option<MIB_IF_ROW2> {
    let mut if_row: MIB_IF_ROW2 = unsafe { std::mem::zeroed() };
    if_row.InterfaceLuid = row.InterfaceLuid;
    let status = unsafe { GetIfEntry2(&mut if_row) };
    (status == NO_ERROR).then_some(if_row)
}

fn inspect_or_fix_ipv4_forwarding(tun_device: &str, apply_fix: bool) -> Result<Vec<String>> {
    let mut table_ptr: *mut MIB_IPINTERFACE_TABLE = ptr::null_mut();
    let status = unsafe { GetIpInterfaceTable(AF_INET, &mut table_ptr) };
    if status != NO_ERROR {
        return Err(anyhow!("GetIpInterfaceTable(AF_INET) failed with error {status}"));
    }
    let _table_guard = MibTableGuard(table_ptr);
    if table_ptr.is_null() {
        return Ok(Vec::new());
    }

    let table = unsafe { &*table_ptr };
    let rows = unsafe { std::slice::from_raw_parts(table.Table.as_ptr(), table.NumEntries as usize) };

    let mut matched = Vec::new();
    let mut first_error = None;

    for row in rows {
        if row.ForwardingEnabled == 0 {
            continue;
        }
        let Some(if_row) = query_if_row(row) else {
            continue;
        };
        let alias = utf16_array_to_string(&if_row.Alias);
        let description = utf16_array_to_string(&if_row.Description);
        let info = InterfaceInfo {
            if_type: if_row.Type,
            physical_medium: if_row.PhysicalMediumType,
            alias: &alias,
            description: &description,
        };
        if !should_disable_ipv4_forwarding(&info, tun_device) {
            continue;
        }
        if apply_fix {
            let mut updated = *row;
            updated.ForwardingEnabled = 0;
            // Per Microsoft Docs, SitePrefixLength must be 0 for IPv4 calls to SetIpInterfaceEntry.
            updated.SitePrefixLength = 0;
            let set_status = unsafe { SetIpInterfaceEntry(&mut updated) };
            if set_status == NO_ERROR {
                matched.push(format!("{alias} (ifIndex {})", row.InterfaceIndex));
            } else if first_error.is_none() {
                first_error = Some(anyhow!(
                    "SetIpInterfaceEntry failed for {alias} (ifIndex {}): error {set_status}",
                    row.InterfaceIndex
                ));
            }
        } else {
            matched.push(format!("{alias} (ifIndex {})", row.InterfaceIndex));
        }
    }

    if let Some(err) = first_error
        && matched.is_empty()
    {
        return Err(err);
    }
    Ok(matched)
}

pub(crate) fn build_guard_task_xml(exe: &Path) -> String {
    let exe_path = escape(exe.to_string_lossy());
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Disable IPv4 forwarding on physical and Wi-Fi Direct NICs so Clash Verge Chain TUN does not loop its own traffic when companion apps (such as OPPO Connect) enable forwarding.</Description>
  </RegistrationInfo>
  <Triggers>
    <BootTrigger>
      <Enabled>true</Enabled>
      <Delay>PT30S</Delay>
    </BootTrigger>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <Delay>PT15S</Delay>
    </LogonTrigger>
    <EventTrigger>
      <Enabled>true</Enabled>
      <Delay>PT45S</Delay>
      <Subscription>&lt;QueryList&gt;&lt;Query Id="0" Path="System"&gt;&lt;Select Path="System"&gt;*[System[Provider[@Name='Microsoft-Windows-Power-Troubleshooter'] and EventID=1]]&lt;/Select&gt;&lt;/Query&gt;&lt;/QueryList&gt;</Subscription>
    </EventTrigger>
    <EventTrigger>
      <Enabled>true</Enabled>
      <Delay>PT5S</Delay>
      <Subscription>&lt;QueryList&gt;&lt;Query Id="0" Path="System"&gt;&lt;Select Path="System"&gt;*[System[Provider[@Name='Microsoft-Windows-Configuration-Change-Monitor'] and EventID=1]]&lt;/Select&gt;&lt;/Query&gt;&lt;/QueryList&gt;</Subscription>
    </EventTrigger>
    <TimeTrigger>
      <Repetition>
        <Interval>PT1M</Interval>
        <StopAtDurationEnd>false</StopAtDurationEnd>
      </Repetition>
      <StartBoundary>2025-01-01T00:00:00</StartBoundary>
      <Enabled>true</Enabled>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>{SYSTEM_USER_SID}</UserId>
      <RunLevel>HighestAvailable</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT2M</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{exe_path}</Command>
      <Arguments>{CLI_FIX_FLAG}</Arguments>
    </Exec>
  </Actions>
</Task>
"#
    )
}

struct ComApartment;

impl ComApartment {
    fn initialize() -> Result<Self> {
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok() }.context("failed to initialize COM")?;
        Ok(Self)
    }
}

impl Drop for ComApartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

struct TaskRoot {
    folder: ITaskFolder,
    // Drop the COM interface before uninitializing the apartment.
    _com: ComApartment,
}

impl TaskRoot {
    fn connect() -> Result<Self> {
        let com = ComApartment::initialize()?;
        let service: ITaskService = unsafe { CoCreateInstance(&TaskScheduler, None, CLSCTX_INPROC_SERVER) }
            .context("failed to open Task Scheduler")?;
        let empty = VARIANT::default();
        unsafe { service.Connect(&empty, &empty, &empty, &empty) }.context("failed to connect to Task Scheduler")?;
        let folder =
            unsafe { service.GetFolder(&BSTR::from(r"\")) }.context("failed to open Task Scheduler root folder")?;
        Ok(Self { folder, _com: com })
    }
}

fn is_task_missing(error: &WindowsError) -> bool {
    error.code() == ERROR_FILE_NOT_FOUND.to_hresult()
}

fn is_guard_task_installed() -> bool {
    let Ok(root) = TaskRoot::connect() else {
        return false;
    };
    match unsafe { root.folder.GetTask(&BSTR::from(GUARD_TASK_NAME)) } {
        Ok(_) => true,
        // A SYSTEM-owned task denies read access to standard users, confirming it exists.
        Err(error) if error.code() == E_ACCESSDENIED => true,
        Err(error) if is_task_missing(&error) => false,
        Err(_) => false,
    }
}

fn install_guard_task(exe: &Path) -> Result<()> {
    let root = TaskRoot::connect()?;
    let xml = BSTR::from(build_guard_task_xml(exe));
    let empty = VARIANT::default();
    unsafe {
        root.folder.RegisterTask(
            &BSTR::from(GUARD_TASK_NAME),
            &xml,
            TASK_CREATE_OR_UPDATE.0,
            &empty,
            &empty,
            TASK_LOGON_SERVICE_ACCOUNT,
            &empty,
        )
    }
    .context("failed to register ClashTUN-DisableIPForwarding task")?;
    Ok(())
}

fn remove_guard_task() -> Result<()> {
    let root = TaskRoot::connect()?;
    match unsafe { root.folder.DeleteTask(&BSTR::from(GUARD_TASK_NAME), 0) } {
        Ok(()) => Ok(()),
        Err(error) if is_task_missing(&error) => Ok(()),
        Err(error) => Err(error).context("failed to remove ClashTUN-DisableIPForwarding task"),
    }
}

fn is_current_process_elevated() -> bool {
    use deelevate::{PrivilegeLevel, Token};

    Token::with_current_process()
        .and_then(|token| token.privilege_level())
        .is_ok_and(|level| !matches!(level, PrivilegeLevel::NotPrivileged))
}

fn invoke_elevated_install_guard() -> Result<std::process::ExitStatus> {
    use runas::Command as RunasCommand;

    let exe = std::env::current_exe().context("failed to locate current executable")?;
    let exe = dunce::simplified(&exe);
    let mut command = RunasCommand::new(exe);
    command.arg(CLI_INSTALL_FLAG).show(false);
    command.status().context("failed to elevate for TUN guard install")
}

/// Early-exit CLI handler run before Tokio, Tauri, or the singleton lock.
pub fn handle_cli_flag() -> Option<ExitCode> {
    let flag = std::env::args().nth(1)?;
    let result = match flag.as_str() {
        CLI_FIX_FLAG => inspect_or_fix_ipv4_forwarding(DEFAULT_TUN_DEVICE, true).map(|_| ()),
        CLI_INSTALL_FLAG => {
            let fix_res = inspect_or_fix_ipv4_forwarding(DEFAULT_TUN_DEVICE, true);
            let task_res = std::env::current_exe()
                .context("failed to locate current executable")
                .and_then(|exe| install_guard_task(dunce::simplified(&exe)));
            task_res.and_then(|()| fix_res.map(|_| ()))
        }
        CLI_REMOVE_FLAG => remove_guard_task(),
        _ => return None,
    };
    Some(match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("[clash-verge] {flag} failed: {err:#}");
            ExitCode::FAILURE
        }
    })
}

async fn configured_tun_device() -> String {
    Config::runtime()
        .await
        .latest_arc()
        .config
        .as_ref()
        .and_then(|cfg| cfg.get("tun"))
        .and_then(|tun| tun.as_mapping())
        .and_then(|tun| tun.get("device"))
        .and_then(|device| device.as_str())
        .map_or_else(|| DEFAULT_TUN_DEVICE.to_owned(), str::to_owned)
}

pub async fn ensure_tun_forwarding_clean() {
    let tun_device = configured_tun_device().await;
    let check_device = tun_device.clone();
    let offending =
        match AsyncHandler::spawn_blocking(move || inspect_or_fix_ipv4_forwarding(&check_device, false)).await {
            Ok(Ok(list)) => list,
            Ok(Err(err)) => {
                logging!(warn, Type::Core, "TUN forwarding check failed: {err:#}");
                return;
            }
            Err(err) => {
                logging!(warn, Type::Core, "TUN forwarding check task failed: {err:#}");
                return;
            }
        };

    if offending.is_empty() {
        return;
    }

    logging!(
        warn,
        Type::Core,
        "Detected IPv4 forwarding enabled on physical/Wi-Fi Direct adapter(s): {}",
        offending.join(", ")
    );

    if is_current_process_elevated() {
        let fix_device = tun_device;
        match AsyncHandler::spawn_blocking(move || inspect_or_fix_ipv4_forwarding(&fix_device, true)).await {
            Ok(Ok(fixed)) if !fixed.is_empty() => {
                logging!(
                    info,
                    Type::Core,
                    "Disabled IPv4 forwarding to protect TUN routing: {}",
                    fixed.join(", ")
                );
            }
            Ok(Ok(_)) => {}
            Ok(Err(err)) => {
                logging!(warn, Type::Core, "Failed to disable IPv4 forwarding: {err:#}");
            }
            Err(err) => {
                logging!(warn, Type::Core, "TUN forwarding fix task failed: {err:#}");
            }
        }
        return;
    }

    let task_exists = AsyncHandler::spawn_blocking(is_guard_task_installed)
        .await
        .unwrap_or(false);
    if task_exists {
        logging!(
            info,
            Type::Core,
            "Background guard task '{GUARD_TASK_NAME}' is installed and will clear IPv4 forwarding automatically"
        );
        return;
    }

    if PROMPTED_INSTALL_THIS_SESSION.swap(true, Ordering::AcqRel) {
        return;
    }

    logging!(
        info,
        Type::Core,
        "Requesting one-time elevation to install '{GUARD_TASK_NAME}' and clear IPv4 forwarding"
    );
    match AsyncHandler::spawn_blocking(invoke_elevated_install_guard).await {
        Ok(Ok(status)) if status.success() => {
            logging!(info, Type::Core, "Installed TUN forwarding guard task successfully");
        }
        Ok(Ok(status)) => {
            logging!(
                warn,
                Type::Core,
                "TUN forwarding guard install exited with status {status}"
            );
        }
        Ok(Err(err)) => {
            logging!(warn, Type::Core, "Failed to install TUN forwarding guard: {err:#}");
        }
        Err(err) => {
            logging!(warn, Type::Core, "TUN forwarding guard install task failed: {err:#}");
        }
    }
}

unsafe extern "system" fn on_ip_interface_change(
    _caller_context: *const c_void,
    _row: *const MIB_IPINTERFACE_ROW,
    _notification_type: MIB_NOTIFICATION_TYPE,
) {
    RECHECK_JOB.request();
}

async fn recheck_after_interface_change() {
    // Allow companion apps (e.g., OPPO Connect) to finish toggling all interfaces in one burst.
    tokio::time::sleep(Duration::from_millis(250)).await;
    if !Config::verge().await.data_arc().enable_tun_mode.unwrap_or(false) {
        return;
    }
    ensure_tun_forwarding_clean().await;
}

pub fn start_watcher() {
    if NOTIFY_HANDLE.load(Ordering::Acquire) != 0 {
        return;
    }
    let mut handle: HANDLE = ptr::null_mut();
    let status = unsafe { NotifyIpInterfaceChange(AF_INET, Some(on_ip_interface_change), ptr::null(), 0, &mut handle) };
    if status != NO_ERROR || handle.is_null() {
        logging!(
            warn,
            Type::Core,
            "Failed to register IPv4 interface change watcher (error {status})"
        );
        return;
    }
    let raw = handle as usize;
    if NOTIFY_HANDLE
        .compare_exchange(0, raw, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        unsafe {
            CancelMibChangeNotify2(handle);
        }
        return;
    }
    logging!(debug, Type::Core, "Windows IPv4 forwarding guard watcher armed");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn targets_physical_and_wifi_direct_adapters_only() {
        let cases = [
            (
                InterfaceInfo {
                    if_type: 71,
                    physical_medium: NdisPhysicalMediumNative802_11,
                    alias: "WLAN",
                    description: "Intel(R) Wi-Fi 6 AX200 160MHz",
                },
                true,
            ),
            (
                InterfaceInfo {
                    if_type: 6,
                    physical_medium: NdisPhysicalMedium802_3,
                    alias: "以太网",
                    description: "Realtek PCIe 2.5GbE Family Controller",
                },
                true,
            ),
            (
                InterfaceInfo {
                    if_type: 71,
                    physical_medium: NdisPhysicalMediumNative802_11,
                    alias: "本地连接* 1",
                    description: "Microsoft Wi-Fi Direct Virtual Adapter",
                },
                true,
            ),
            (
                InterfaceInfo {
                    if_type: IF_TYPE_PROP_VIRTUAL,
                    physical_medium: 0,
                    alias: "Mihomo",
                    description: "Meta Tunnel",
                },
                false,
            ),
            (
                InterfaceInfo {
                    if_type: IF_TYPE_PROP_VIRTUAL,
                    physical_medium: 0,
                    alias: "vgate0",
                    description: "Rust Wintun Tunnel Tunnel",
                },
                false,
            ),
            (
                InterfaceInfo {
                    if_type: IF_TYPE_SOFTWARE_LOOPBACK,
                    physical_medium: 0,
                    alias: "Loopback Pseudo-Interface 1",
                    description: "Software Loopback Interface 1",
                },
                false,
            ),
            (
                InterfaceInfo {
                    if_type: 6,
                    physical_medium: NdisPhysicalMedium802_3,
                    alias: "vEthernet (WSL (Hyper-V firewall))",
                    description: "Hyper-V Virtual Ethernet Adapter",
                },
                false,
            ),
            (
                InterfaceInfo {
                    if_type: 6,
                    physical_medium: NdisPhysicalMedium802_3,
                    alias: "CustomTun",
                    description: "Some Ethernet-like Driver",
                },
                false,
            ),
            (
                InterfaceInfo {
                    if_type: 6,
                    physical_medium: NdisPhysicalMedium802_3,
                    alias: "以太网(内核调试器)",
                    description: "Microsoft Kernel Debug Network Adapter",
                },
                false,
            ),
        ];

        for (info, expected) in cases {
            assert_eq!(
                should_disable_ipv4_forwarding(&info, "CustomTun"),
                expected,
                "unexpected classification for {} ({})",
                info.alias,
                info.description
            );
        }
    }

    #[test]
    fn guard_task_xml_contains_required_triggers_and_escapes_path() {
        let xml = build_guard_task_xml(Path::new(r"C:\Program Files\Clash & Verge\clash-verge.exe"));
        assert!(xml.contains(r"C:\Program Files\Clash &amp; Verge\clash-verge.exe"));
        assert!(xml.contains("<Arguments>--fix-tun-forwarding</Arguments>"));
        assert!(xml.contains("<BootTrigger>"));
        assert!(xml.contains("<LogonTrigger>"));
        assert!(xml.contains("Microsoft-Windows-Power-Troubleshooter"));
        assert!(xml.contains("Microsoft-Windows-Configuration-Change-Monitor"));
        assert!(xml.contains("<Interval>PT1M</Interval>"));
        assert!(xml.contains("<UserId>S-1-5-18</UserId>"));
    }

    #[test]
    fn live_read_only_ipv4_interface_probe_succeeds() -> Result<()> {
        let offending = inspect_or_fix_ipv4_forwarding(DEFAULT_TUN_DEVICE, false)?;
        for entry in &offending {
            assert!(!entry.starts_with("Mihomo "), "must never target Mihomo: {entry}");
            assert!(!entry.starts_with("vgate0 "), "must never target vgate0: {entry}");
        }
        Ok(())
    }
}
