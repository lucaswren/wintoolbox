### 更新内容

- 修复部分 Windows 系统读取事件日志时的字符编码问题。系统日志、远程登录和系统健康查询统一使用 UTF-8 传输。
- 账户列表刷新时锁定操作，切换账户时清空密码输入。无法确认远程桌面连接状态时暂停提交配置，减少后台查询对回滚任务的阻塞。
- 改进 Windows 更新状态复查和错误提示，避免检查更新失败后继续显示旧结论。
- 优化小窗口布局、长列表和三语提示。切换页面或收起高级诊断后仍可停止 MTR。

本机已验证管理员密码策略读取和远程登录日志查询。远程桌面保护状态的并发修复已通过模拟回归，尚未在管理员环境中复测。未实测远程断线恢复或跨重启回滚。

### Changes

- Fixed Unicode handling in Windows system events, remote login reports and health checks.
- Recheck account selection before applying changes and clear password fields when switching accounts. Block remote desktop configuration when connection status is unknown and reduce lock contention during idle checks.
- Improved Windows Update verification and cleared stale app update results on failure.
- Improved compact layouts, long lists and localized messages. MTR can still be stopped after switching pages or collapsing advanced diagnostics.

Administrator checks covered password policy and remote login logs. The RDP status concurrency fix passed simulated tests. Elevated retesting, remote disconnect recovery and rollback across reboots remain unverified.

### 下载与校验 / Download and verification

- File: `{{EXE}}`
- SHA256: `{{SHA256}}`

```powershell
Get-FileHash .\{{EXE}} -Algorithm SHA256
```

对照 `{{SHA256_FILE}}` 校验。程序目前未签名，请从本页下载。
Verify the checksum against `{{SHA256_FILE}}`. Download this unsigned executable from this release page.

[English](https://github.com/lucaswren/wintoolbox/blob/{{VERSION}}/docs/README.md) · [繁體中文](https://github.com/lucaswren/wintoolbox/blob/{{VERSION}}/docs/zh-Hant/README.md) · [简体中文](https://github.com/lucaswren/wintoolbox/blob/{{VERSION}}/docs/zh-Hans/README.md)
