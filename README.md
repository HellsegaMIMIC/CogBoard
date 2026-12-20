# AI白板（CogBoard）

> 本地优先的交互式学习与工程仿真白板 —— 融合 Figma 式主页管理、自由手写与基础白板工具、交互式数学/张量计算、以及原生 **LTspice** 电路仿真与 34 节开箱即用内置课程。
>
> *A local-first interactive whiteboard for study, math computation, and native LTspice circuit simulation — with a Figma-style Home hub, 34 built-in courses, and zero-install Windows portable releases.*

---

## Windows 开箱即用（推荐 · 零安装）

无需安装 Node.js、无需 Python、无需 `npm install`（系统自带 Microsoft Edge 或 Chrome 即可直接以独立桌面窗口运行）：

1. 前往 [**Releases 页面**](https://github.com/HellsegaMIMIC/CogBoard/releases/latest) 下载 `CogBoard-v1.5.0-win-x64-portable.zip`。
2. 解压到任意目录（例如 `D:\Apps\CogBoard`）。
3. 双击 **`启动 AI白板.cmd`**（或双击 **`静默启动 AI白板.vbs`** 无黑框静默启动），自动打开独立窗口直达主页。
4. 可选：双击 **`创建桌面快捷方式.cmd`** 生成带图标的桌面快捷方式；需要退出后台服务时双击 **`停止 AI白板.cmd`**。

> **数据全本地保存**：你的白板数据与自动 JSON 备份全部保存在解压目录下的 `data\` 文件夹中，不上传云端、不依赖外网，换电脑直接拷走整个文件夹即可。

---

## 核心特性

### 1. Figma 式主页与白板管理
- **启动直达主页**：内置「最近使用 / 已加星标 / 我的白板 / 内置课程」分类、实时搜索（`/` 聚焦）、排序、网格/列表视图切换。
- **实时矢量 SVG 缩略图**：所有个人白板与 34 节内置课程均展示低饱和、柔和清晰的矢量缩略图；右键或 `⋯` 菜单支持行内重命名、创建副本、星标收藏、导出 JSON、以及带二次确认的删除。
- **精简画布顶栏**：画布左上角点击 Logo（或按 `Alt + H`）直接回主页；右侧 `⋯` 菜单专注当前白板的 JSON / PNG 导出与诊断。

### 2. 自由画布、手写与基础白板工具
- **完整基础工具**：选择（`V`）、平移（`H` / 空格）、手写笔/荧光笔/整笔橡皮/套索（`B` / `Shift+H` / `X` / `Q`）、文本（`T`）、便签（`Y`）、**Figma 风格悬浮评论气泡备注**（`W`）、分区画框、矩形（`R`）、椭圆（`O`）、菱形（`D`）、章节分割线、关系/数据连线（`L`）、参考图片。
- **冷启动零加载架构**：空白白板与纯笔记模式下严格只加载 28 个核心模块，数学、电路仿真与 Three.js 3D 渲染全部按需动态加载。

### 3. 原生 LTspice 电路实验与 34 节内置课程
- **单一源件原则**：所有电路拓扑、器件参数与波形结果严格来自审定的 LTspice `.asc` 原理图与原始仿真数据，禁止前端伪造计算。
- **开箱离线可用 + 可选本机实时重算**：全部电路课程均内置经过 Windows LTspice 26.1.1 实测验证的离线快照与可交互 `.asc` 矢量图（点击元件即切换探针曲线，零等待）；若本机已安装 LTspice，便携启动器会自动识别，支持改参实时重算及「在 LTspice 中打开编辑 → 保存自动刷新拓扑图」。
- **34 节内置课程**（主页「内置课程」中按分类卡片浏览，点击直接打开独立白板，重开自动续接学习进度）：
  - **数学与线性代数（4 节）**：线性变换向量实验、`01A–01C` 双电容与矩阵对照。
  - **算术张量几何（4 张互动板书）**：含随附 Apache-2.0 原版预印本与全文结构图（`paper/`）。
  - **电路基础（F01–F08，8 节）**：电位与回流、电源与内阻、分压与负载效应、KCL/KVL、戴维南等效、输入输出阻抗、电容电感储能、一阶暂态。
  - **数字输入输出 & 器件与时钟（13 节）**：上拉/下拉、按键消抖、推挽与开漏输出、三极管/MOSFET 开关、RC 滤波、复位电路、比较器与施密特触发器、555 振荡器、LDO 稳压、交流相位等。
  - **工业控制硬件实战（3 节）**：PLC 感性负载续流保护（DO）、光耦隔离输入（DI）、电源浪涌保护（TVS），配 3D 元件板联动展示。
  - **真板原理图研读（2 节）**：内置高清原理图原图，支持直接手写圈画追线与防剧透自测气泡。

### 4. 本机 AI 共编（MCP）
- 内置受控本机通道（`app/mcp.mjs`），支持通过 MCP 协议让外部 AI 助手在用户显式授权后读取/协同编辑当前白板（手写笔迹默认隔离，仅在用户套索预览确认后分享）。详见 [app/AI-TOOLS.md](app/AI-TOOLS.md)。

---

## 开发者源码运行与测试

环境要求：**Node.js >= 22.12.0**（服务端运行零第三方 npm 依赖，仅浏览器自动化测试需要 Playwright）。

```bash
# 1. 克隆仓库
git clone https://github.com/HellsegaMIMIC/CogBoard.git
cd CogBoard

# 2. 直接启动本机服务（无需 npm install）
node launcher/portable-launch.mjs
# 或仅启动 HTTP 服务：
cd app && node server.mjs
```

运行单元测试与架构核对：

```bash
# 静态依赖与冷启动核对（应保持 28 个静态核心模块）
node tests/dependencies.mjs .

# 基础数学与状态校验
node tests/verify.mjs
node --test tests/catalog.test.mjs

# 安装开发测试依赖并运行浏览器回归（需本机 Edge 或 Chrome）
cd app && npm ci
cd ..
node tests/home-browser.mjs
node tests/basic-tools-browser.mjs
```

自行构建 Windows 便携版 `.zip`：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows-portable.ps1 -Version v1.5.0
```

---

## 目录结构

```text
CogBoard/
├── app/                   # 核心服务端（纯 Node 标准库）与前端白板应用
│   ├── server.mjs         # 本机 HTTP/SSE 服务、自动备份与受控 LTspice 桥接
│   ├── mcp.mjs            # 本机 AI 共编 MCP 服务入口
│   └── public/            # 前端资源、主页（home-ui.js）、34 节课程与离线快照
├── circuits/              # 受控本机 .asc 电路实验工作区（附带起步模板）
├── examples/              # 独立示例白板 JSON（linear.json 等）
├── launcher/              # Windows 便携一键启动脚本与跨平台 portable-launch.mjs
├── paper/                 # 算术张量几何预印本原件（Apache-2.0）与结构导览
├── scripts/               # Windows 便携发布包构建脚本
├── docs/                  # 架构设计、安全边界与评审文档
├── tests/ & testsATG/     # 依赖、单元与 Playwright 浏览器回归测试套件
└── LICENSE                # MIT License & 第三方许可说明
```

---

## 开源许可

本项目代码基于 [MIT License](LICENSE) 开源。第三方随附资源（`paper/` 预印本 Apache-2.0、`app/public/vendor/` 前端库及 Windows 便携包内嵌 Node.js 运行时）各自保留其原许可证，详见 [LICENSE](LICENSE)。
