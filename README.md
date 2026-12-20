# AI白板（CogBoard）

> 本地优先的 **AI 共创、数学表达与电路仿真** 交互式白板 —— 让 AI 与你在同一张无限画布上实时协同推导，内置可计算数学/张量表达工具、原生 LTspice 电路实验与 34 节开箱即用数学/电路课程，支持 Windows 零安装下载即用与应用内一键在线更新。
>
> *A local-first interactive whiteboard for **AI co-creation (MCP)**, executable mathematical & tensor expression tools, and native LTspice circuit simulation — with 34 built-in courses, zero-install Windows portable releases, and built-in one-click "Restart to update".*

---

## Windows 下载开箱即用（零安装 · 支持在线更新）

无需安装 Node.js、无需 Python、无需 `npm install`（系统自带 Microsoft Edge 或 Chrome 即可直接以独立桌面窗口运行）：

1. 前往 [**Releases 页面**](https://github.com/HellsegaMIMIC/CogBoard/releases/latest) 下载最新的 `CogBoard-v1.5.1-win-x64-portable.zip`。
2. 解压到任意目录（例如 `D:\Apps\CogBoard`）。
3. 双击 **`启动 AI白板.cmd`**（或 **`静默启动 AI白板.vbs`** 无黑框启动），自动打开独立窗口直达主页。
4. 可选：双击 **`创建桌面快捷方式.cmd`** 生成桌面图标；需要退出后台服务时双击 **`停止 AI白板.cmd`**。
5. **实时检测更新**：启动后后台自动检测 GitHub 最新版本；发现新版本时，右上角出现 **「更新 vX.Y.Z」** 按钮，点击即可自动下载并校验 SHA-256，完成后变为 **「重启以更新」**，一键原地升级并自动保留全部白板数据与备份（也可随时在主页左下角点击「检查更新」）。

> **数据完全保存在本地**：白板内容与自动 JSON 备份存放在解压目录的 `data\` 文件夹中，不上传云端、断网也能使用。

---

## 核心亮点

### 1. AI 共创：与本地 AI 在同一张白板上实时协同（MCP）
- **受控本机共编通道**（`app/mcp.mjs`）：通过标准 MCP 协议接入 Codex、Claude、Antigravity 等本地 AI 助手，经你显式授权后，AI 可直接读取当前白板结构，与你共同创建公式、矩阵、图示、推导卡片、电路实验与数据连线。
- **可控的隐私与协作边界**：
  - 授权严格限定在当前打开的单个白板，AI 的每次批量改动均记录可审计凭证并支持 `Ctrl + Z` 一键撤销；
  - 你的原始手写笔迹默认**不对 AI 暴露**，仅在你用套索选中并预览确认后才分享选区，同时保留手稿、计算对象与 AI 批注分层互不覆盖。
- 接入方式详见 [app/AI-TOOLS.md](app/AI-TOOLS.md)。

### 2. 数学工具与交互式表达式系统
- **可计算数学表达与数据流连线**：
  - 支持 LaTeX 公式排版（KaTeX）、实时求值表达式（math.js）、矩阵运算、二维向量与线性变换投影、函数曲线绘图与采样曲线对照；
  - 对象之间支持**带类型的端口数据连线**：修改上游矩阵、参数或仿真输出，下游向量图与公式读数自动联动刷新，也支持一键冻结快照做同屏对照。
- **算术张量几何与高阶数学表达工具**：
  - 内置张量网络收缩、索引约束生成器、张量查看器、点集与独立凸包测量、共享组加权成本等交互式表达卡片，支持在画布上实时拨动开关、验证推论与反例；
  - 配套 4 张完整互动板书与随附预印本原件、全文结构导览图（`paper/`）。

### 3. 原生 LTspice 电路仿真与 34 节数学/电路课程
- **单一源件、零前端伪造**：所有电路拓扑、器件参数与波形严格来自审定的 LTspice `.asc` 原理图与原始仿真数据，不以简化解析公式冒充真实电路仿真。
- **离线即看 + 本机实时重算**：
  - 内置经过 Windows LTspice 实测验证的离线快照与可交互 `.asc` 矢量原理图（点击电阻/电容/电感即可零等待切换探针波形），**没装 LTspice 也能完整学习与交互**；
  - 若本机已安装 LTspice，便携启动器自动识别，支持白名单改参实时重算，以及「在 LTspice 中打开编辑 → 保存自动刷新矢量拓扑图 → 显式点击重新仿真」。
- **34 节内置课程**（全部集成在主页「内置课程」视图中，自带矢量缩略图，点开即建独立课板并自动记忆学习进度）：
  - **数学与线性代数（4 节）**：线性变换向量实验、`01A–01C` 双电容状态与矩阵对照；
  - **算术张量几何（4 张互动板书）**：含原文定位与防剧透交互自测；
  - **电路基础（F01–F08，8 节）**：电位回流、电源内阻、分压负载效应、KCL/KVL、戴维南等效、输入输出阻抗、储能元件、一阶暂态；
  - **数字与模拟器件、滤波与时钟（13 节）**：上拉/下拉、按键消抖、推挽/开漏、三极管与 MOSFET 开关、RC 滤波、复位电路、比较器与施密特触发器、555 振荡器、LDO 稳压、交流相位等；
  - **工业控制硬件实战（3 节）**：PLC 感性负载续流保护（DO）、光耦隔离输入（DI）、电源浪涌保护（TVS），配 Three.js 3D 元件板联动展示；
  - **真板原理图研读（2 节）**：内置高清原理图原图，支持直接手写圈画追线与气泡自测。

### 4. 清爽主页、自由手写与基础白板工具
- **主页文件管理**：启动即见全部白板与 34 节内置课程的柔和低饱和 SVG 缩略图，支持搜索（`/`）、星标、网格/列表视图、行内重命名、复制、导出 JSON 与带确认的删除；点击画布左上角 Logo（或 `Alt + H`）一键回主页。
- **完整基础表达工具**：自由手写（普通笔 / 荧光笔 / 整笔橡皮 / 套索转写）、文本、便签、悬浮展开气泡备注、分区画框、矩形/椭圆/菱形、分割线、连线与参考图片。
- **冷启动零加载红线**：纯手写与笔记模式下只加载 28 个核心模块，数学引擎、电路仿真与 3D 渲染全部按需动态加载。

---

## 开发者源码运行与测试

环境要求：**Node.js >= 22.12.0**（运行时服务端零第三方 npm 依赖，前端静态资源支持 `node_modules` 或便携内嵌模式）。

```bash
# 1. 克隆仓库
git clone https://github.com/HellsegaMIMIC/CogBoard.git
cd CogBoard

# 2. 安装前端库（KaTeX / Lucide / math.js）与测试依赖
cd app && npm ci
cd ..

# 3. 直接启动应用（自动打开主页）
node launcher/portable-launch.mjs
```

运行核心回归测试：

```bash
# 静态依赖核对（严格保持 28 个静态核心模块）
node tests/dependencies.mjs .

# 数学与核心逻辑校验
node tests/verify.mjs
node --test tests/catalog.test.mjs

# 浏览器端到端回归（自动检测本机 Edge 或 Chrome）
node tests/home-browser.mjs
node tests/basic-tools-browser.mjs
node tests/updater-browser.mjs
```

自行构建 Windows 便携开箱即用包：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows-portable.ps1 -Version v1.5.1
```

---

## 目录结构

```text
CogBoard/
├── app/                   # 核心服务端（纯 Node 标准库）与前端白板应用
│   ├── server.mjs         # 本机 HTTP/SSE 服务、自动备份、在线更新与 LTspice 桥接
│   ├── updater.mjs        # GitHub Releases 版本检测、SHA-256 校验与原地重启更新
│   ├── mcp.mjs            # 本机 AI 共创 MCP 服务入口
│   └── public/            # 前端界面、主页、数学/张量/电路工具与 34 节课程资源
├── circuits/              # 受控本机 .asc 电路实验工作区
├── examples/              # 独立示例白板 JSON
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
