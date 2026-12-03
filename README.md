# PaperReader

基于 **Tauri 2 + React 19 + TypeScript + Rust（`crates/paper-core`）** 构建的本地优先（Local-First）跨平台学术文献阅读器。

当前优先交付 **Windows / macOS** 桌面端 MVP，并在存储层（SHA-256 内容寻址去重）、数据层（UUID + 软删除）、坐标层（`[0, 1]` 归一化坐标）与布局壳层为后续的 **PDF 高亮批注、Markdown 反链笔记、AI 伴读** 以及 **iPad / 移动端同步** 预留了平滑演进路径。

## MVP 核心功能

- **托管式文献库**：原始 PDF 按 `storage/pdfs/<hash[0..2]>/<hash>.pdf` 内容寻址托管存储，自动去重、规避 Windows 路径长度与特殊字符问题，支持回收站软删除/恢复、崩溃安全清理及 BibTeX 一键导出。
- **文件夹与标签体系**：支持无限层级嵌套文件夹树（防成环移动、Windows/macOS 拖拽归类）与自定义配色标签。
- **自动后台索引与元数据补全**：导入即刻落盘，后台异步执行 PDF 多页文本提取与 DOI / arXiv ID 识别，支持从 Crossref 与 arXiv 拉取元数据（自动保护用户手动修改字段）。
- **中英文全文检索（`⌘K` / `Ctrl+K`）**：基于 SQLite FTS5 + CJK 分词归一化，提供安全的 `<mark>` 高亮摘要，点击结果可直接打开文献并跳转到对应页码。
- **多标签 PDF 阅读器**：通过自定义 `paper-pdf://` 协议按 HTTP Range 分片流式读取本地 PDF，结合虚拟滚动渲染、HiDPI Canvas、可选文本层、大纲跳转、缩放（适应宽度/适应页面/自定义）、页内高亮与归一化阅读进度记忆。

## 架构概览

```text
PaperReader/
├── crates/paper-core/     # 纯 Rust 核心引擎（零 UI / Tauri 依赖，可独立单测）
├── src-tauri/             # 极薄 Tauri 2 胶水层（25 个 Specta IPC 命令、事件、后台队列、paper-pdf:// 协议）
├── src/
│   ├── bindings.ts        # tauri-specta 强类型前后端契约
│   ├── core/pdf/          # 隔离封装的 PDF.js 适配器与归一化坐标工具
│   ├── layouts/           # 与业务逻辑解耦的响应式桌面壳层（DesktopShell / TabBar）
│   ├── features/          # library / inspector / search / reader 业务模块
│   ├── stores/            # Zustand 工作区与多标签页状态
│   └── lib/ipc.ts         # 统一 IPC 入口（Tauri 原生运行 + 浏览器预览演示回退）
└── .github/workflows/     # CI 质量门禁与 Windows / macOS 自动打包发布
```

各层架构边界与 AI 协作开发约定详见 [AGENTS.md](./AGENTS.md)。

## 快速开始

### 环境要求

- **Node.js 22+**（`npm`）
- **Rust stable**（`rustup` / `cargo`）
- 各平台 Tauri 2 构建依赖：
  - **macOS**：Xcode Command Line Tools
  - **Windows**：Visual Studio C++ Build Tools + WebView2（Windows 10/11 已内置）
  - **Linux**：`libwebkit2gtk-4.1-dev`、`libgtk-3-dev`、`libayatana-appindicator3-dev`、`librsvg2-dev`、`libdbus-1-dev`

### 安装与运行

```bash
# 安装前端依赖
npm install

# 启动原生 Tauri 桌面窗口（Windows / macOS / 已装 WebKitGTK 的 Linux）
npm run tauri dev

# 或直接在浏览器预览完整界面与内置中英文演示论文（无需原生桌面环境）
npm run dev
```

### 测试与打包命令

```bash
# Rust 核心引擎测试与 Clippy 静态检查
cargo test -p paper-core
cargo clippy -p paper-core --all-targets -- -D warnings

# 前端类型检查、单元/集成测试与生产构建
npm run typecheck
npm test
npm run build

# 打包原生桌面安装包（macOS 生成 .dmg，Windows 生成 .msi/.exe）
npm run tauri build
```

## 常用快捷键

| 功能 | macOS | Windows / Linux |
| :--- | :--- | :--- |
| 全局全文检索 | `⌘ K` | `Ctrl + K` |
| 导入 PDF 文献 | `⌘ O` | `Ctrl + O` |
| 切回文献库标签页 | `⌘ 1` | `Ctrl + 1` |
| 关闭当前阅读标签页 | `⌘ W` | `Ctrl + W` |
