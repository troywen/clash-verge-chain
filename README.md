# Clash Verge Chain（个人独享版）

基于开源项目 **Clash Verge Rev**（Tauri + Rust + React）定制的个人桌面客户端，内置**多重桥接 / 住宅 IP 落地节点管理**与**真实出口 IP 检测**，已移除原版宣传入口、Telegram 频道及上游自动更新覆盖。

## 核心功能

- **独立管理住宅 IP 落地节点**：配置保存在独立的 `chains.json` 中，更新或切换机场订阅都不会丢失，也不改动原订阅文件。
- **支持粘贴自动解析**：直接粘贴 `IP:端口:用户名:密码`、`用户名:密码@IP:端口`、`socks5://` / `http(s)://` 链接即可自动拆填。
- **自动前置组 + 防回环**：
  - 自动创建 **`🔗 前置节点`**（支持手动选择 / 自动测速 / 故障转移，自动过滤流量/到期信息节点），也支持指定订阅里的任意策略组或单节点作为前置。
  - 自动创建 **`🏠 住宅IP落地`** 策略组，可一键加入订阅各手动策略组并置顶为默认出口。
  - 订阅中指定的前置节点失效或改名时自动回退到前置组，防止配置报错。
- **真实出口 IP 检测**：通过本地回环探测端口（默认 `127.0.0.1:17899`）并排对比 **前置机场 IP** 与 **最终住宅 IP**，显示地区、ISP/ASN 与住宅/机房标识；连接失败时可一键切换 `SOCKS5 ↔ HTTP` 并自动重载重试。
- **干净无打扰**：
  - 已移除原版首页文档链接、设置页 Telegram / 官方文档 / 官方仓库按钮；
  - 已清空上游自动更新地址并默认关闭自动检查更新，防止被原版覆盖；
  - 独立应用名 `Clash Verge Chain` 与独立包标识 `io.github.troywen.clash-verge-chain`。

## 构建方式

### 方式一：GitHub Actions 自动构建（推荐）
推送到 `main` 分支或在 **Actions** 页面手动运行 **Build Windows Chain Edition**，完成后在 Artifacts 下载 `Clash-Verge-Chain-Windows-x64`（Windows NSIS 安装包）。

### 方式二：Windows 本机一键构建
需安装 Node.js 22+、`pnpm`、`rustup` 及 Visual Studio Build Tools 2022（勾选「使用 C++ 的桌面开发」），然后在仓库根目录执行：

```powershell
.\scripts\build-windows-chain.ps1
```

安装包输出目录：

```text
src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis\
```

## License

遵循上游开源协议 [GPL-3.0](LICENSE)。
