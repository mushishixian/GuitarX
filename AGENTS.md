# GuitarX 项目规则

## 开发/启动环境（必须）

- 本项目运行目标是 Windows，麦克风通过 Windows 浏览器 `getUserMedia` 或 Windows Tauri 访问。
- 在 WSL 里开发时，**必须在 Windows 侧启动 dev**，不要在 WSL 里启动 `npm run dev` 作为可用环境：
  - WSL 的 Vite 默认只监听 WSL 内 `127.0.0.1:1420`，Windows `localhost` 访问不到（本项目 WSL 为 mirrored 网络模式）。
  - 用 WSL IP 访问是普通 HTTP，不是安全上下文，浏览器会禁用 `getUserMedia`，麦克风不可用。
  - 启动示例（在 WSL 中调用 Windows）：
    `powershell.exe -NoProfile -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c npm run dev > %TEMP%\guitarx-dev-win.log 2>&1' -WorkingDirectory 'D:\Project\GuitarX' -WindowStyle Hidden"`
- `node_modules` 由 Windows 侧 pnpm 安装，包含 win32 原生绑定；不要在 WSL 里手工补 Linux 绑定或 `pnpm install` 改写它。
- 验证必须从 Windows 侧做：`powershell.exe -NoProfile -Command "Invoke-WebRequest -Uri 'http://localhost:1420/' -UseBasicParsing -TimeoutSec 5"` 返回 200 才算可用；只在 WSL 内 `curl` 返回 200 不算。
- 麦克风权限由 Windows 浏览器首次使用时弹窗授权，无法由命令行代替验证。

## 报错反馈（必须）

- 一出现报错，先说明：报错关键原文、原因、接下来准备做什么，再继续动手。
