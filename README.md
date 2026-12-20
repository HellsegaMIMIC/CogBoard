<div align="center">

<img src="docs/images/logo.png" alt="AI白板（CogBoard）Logo" width="108" />

# AI白板（CogBoard）

**本地优先的 AI 共创、可计算数学表达与原生 LTspice 电路仿真白板**

*A local-first interactive whiteboard for AI co-creation (MCP), executable mathematical & tensor expression tools, and native LTspice circuit simulation.*

<p>
  <a href="https://github.com/HellsegaMIMIC/CogBoard/releases/latest">
    <img src="https://img.shields.io/github/v/release/HellsegaMIMIC/CogBoard?style=flat-square&color=0f766e&label=Windows%20%E4%BE%BF%E6%90%BA%E7%89%88" alt="Latest Release" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-2563eb?style=flat-square" alt="MIT License" />
  </a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20%E5%BC%80%E7%AE%B1%E5%8D%B3%E7%94%A8-1f2937?style=flat-square" alt="Windows Portable" />
  <img src="https://img.shields.io/badge/MCP-AI%20%E5%85%B1%E5%88%9B%E6%94%AF%E6%8C%81-4f46e5?style=flat-square" alt="MCP Ready" />
  <img src="https://img.shields.io/badge/%E5%86%85%E7%BD%AE%E8%AF%BE%E7%A8%8B-34%20%E8%8A%82%E6%95%B0%E5%AD%A6%E4%B8%8E%E7%94%B5%E8%B7%AF-0891b2?style=flat-square" alt="34 Built-in Courses" />
</p>

<p>
  <a href="#windows-下载开箱即用零安装--一键重启更新">Windows 下载即用</a>
  &nbsp;·&nbsp;
  <a href="#1-ai-共创本地-mcp-实时协同">AI 共创</a>
  &nbsp;·&nbsp;
  <a href="#2-数学工具与交互式表达">数学表达工具</a>
  &nbsp;·&nbsp;
  <a href="#3-原生-ltspice-电路仿真与-3d-联动">LTspice 电路仿真</a>
  &nbsp;·&nbsp;
  <a href="#4-主页管理与-34-节内置课程">34 节内置课程</a>
  &nbsp;·&nbsp;
  <a href="#开发者源码运行与测试">源码运行</a>
</p>

<br />

<img src="docs/images/ai-cocreation-math.png" alt="AI白板（CogBoard）AI 共创与数学张量表达界面" width="100%" />

</div>

---

## Windows 下载开箱即用（零安装 · 一键重启更新）

> [!TIP]
> **无需安装 Node.js、无需 Python、无需 `npm install`** —— 压缩包已内置独立 Node.js 运行时与全部离线前端库（KaTeX / Lucide / math.js），直接调用 Windows 自带 **Microsoft Edge** 或 **Chrome** 以独立桌面窗口运行。

1. 前往 [**GitHub Releases**](https://github.com/HellsegaMIMIC/CogBoard/releases/latest) 下载最新的 **`CogBoard-v1.5.1-win-x64-portable.zip`**。
2. 解压到任意文件夹（如 `D:\Apps\CogBoard`）。
3. 双击 **`启动 AI白板.cmd`**（或 **`静默启动 AI白板.vbs`** 无黑框启动），自动打开独立窗口直达主页。
4. 可选：双击 **`创建桌面快捷方式.cmd`** 创建桌面图标；需要退出后台服务时双击 **`停止 AI白板.cmd`**。
5. **实时在线更新（Restart to update）**：启动后自动在后台检测 GitHub 最新版本；发现新版本时，主页和画布右上角会自动出现 **「更新 vX.Y.Z」** 按钮 → 点击自动下载并校验 SHA-256 → 完成后切换为 **「重启以更新」**，一键原地升级并自动保留 `data\` 中的全部白板与备份（也可随时在主页左下角点击「检查更新」）。

---

## 核心亮点展示

### 1. AI 共创：本地 MCP 实时协同

通过标准本机 **MCP 通道**（`app/mcp.mjs`）接入 Codex、Claude、Antigravity 等本地 AI 助手，与你在同一张无限画布上实时协同推导公式、构建矩阵、搭建电路与添加批注：

- **显式单板授权**：AI 默认仅可读当前白板的结构化文字与数学对象；编辑需你点击「授权当前选区编辑」或「授权本板编辑」，并可随时暂停。
- **手写隐私隔离**：原始手写笔迹默认**不向 AI 暴露**，仅在你用套索圈选并预览确认后才分享选区，同时将手稿、计算对象与 AI 批注分层保留。
- **可审计、可一键撤销**：AI 的每一次批量修改均有完整凭证记录，支持 `Ctrl + Z` 整步撤销，不会破坏原有布局。

接入指南详见 [`app/AI-TOOLS.md`](app/AI-TOOLS.md)。

---

### 2. 数学工具与交互式表达

把公式、矩阵、向量与高阶张量从静态文字变成**可直接拖动、实时求值、互相连线的数据流画布**：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/math-linear.png" alt="线性变换与矩阵向量交互" width="100%" />
      <p align="center"><sub><b>矩阵与线性变换实时联动</b>：拖动向量或双击修改矩阵元素，变换网格与 <code>Av</code> 坐标即时刷新</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/ai-cocreation-math.png" alt="算术张量几何与高阶数学表达" width="100%" />
      <p align="center"><sub><b>算术张量几何互动板书</b>：矩阵经数据线接入张量网络收缩与索引约束生成器，实时验证推论</sub></p>
    </td>
  </tr>
</table>

- **基础与通用数学工具**：LaTeX 公式排版（KaTeX）、实时求值表达式（math.js）、矩阵编辑与行列式计算、二维向量与线性变换网格、函数与采样曲线绘制。
- **端口数据流与对照冻结**：上游矩阵、表达式或仿真结果可通过绿色数据端口直接驱动下游向量图与公式读数；支持一键「冻结快照」做同屏多组对照。
- **算术张量几何专业表达**：内置张量网络收缩、索引约束生成器、张量查看器、点集与独立凸包测量、共享组加权成本等交互卡片，并随附 Apache-2.0 原版预印本与全文导览图（`paper/`）。

---

### 3. 原生 LTspice 电路仿真与 3D 联动

所有电路拓扑、器件模型与波形结果均以审定的 **LTspice `.asc` 原理图与原始仿真数据** 为唯一依据，拒绝前端简化解析伪造：

<p align="center">
  <img src="docs/images/circuit-ltspice.png" alt="原生 LTspice 电路仿真与 3D 元件板联动" width="100%" />
</p>

- **零安装离线可交互**：每节电路课均内置经 Windows LTspice 26.1.1 实测验证的离线快照与可交互 `.asc` 矢量原理图——点击电阻/电容/电感即可零等待切换探针波形，没装 LTspice 也能完整学习。
- **自动对接本机 LTspice**：若本机安装了 LTspice，便携启动器会自动识别，支持白名单改参实时重算，以及「在 LTspice 中打开编辑 → 保存自动刷新矢量拓扑图 → 显式点击重新仿真」。
- **3D 元件板 + 波形 + 公式同屏联动**：硬件实战课配 Three.js 3D 元件板与双通道示波器、KaTeX 公式推导和防剧透悬浮解答气泡。

---

### 4. 主页管理与 34 节内置课程

启动软件直达清爽主页，全部个人白板与 **34 节内置课程** 统一以柔和低饱和的实时 SVG 缩略图呈现，支持网格/列表视图、实时搜索（`/`）、星标收藏、行内重命名、复制、导出 JSON 与带确认的删除：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/hero-home.png" alt="清爽主页与实时矢量缩略图" width="100%" />
      <p align="center"><sub><b>主页工作台</b>：实时 SVG 缩略图、星标与搜索、统一「课程」标识、左下角一键检查更新</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/courses-catalog.png" alt="34 节内置数学与电路课程库" width="100%" />
      <p align="center"><sub><b>内置课程库（34 节）</b>：按分类筛选、全量缩略图预览，点击即开独立课板并记忆学习进度</sub></p>
    </td>
  </tr>
</table>

| 课程分类 | 节数 | 内容覆盖 |
| :--- | :---: | :--- |
| **数学与线性代数** | 4 节 | 线性变换向量实验、`01A–01C` 双电容初态、节点电压与候选矩阵对照 |
| **算术张量几何** | 4 板 | 四张分层互动板书（张量网络收缩、索引约束、凸包测量、共享组成本）+ 原版预印本 |
| **电路基础（F01–F08）** | 8 节 | 电位回流、电源内阻、分压与负载效应、KCL/KVL、戴维南等效、输入输出阻抗、储能与一阶暂态 |
| **数字 / 模拟 / 时钟器件** | 13 节 | 上下拉电阻、按键消抖、推挽与开漏、三极管与 MOSFET 开关、RC 滤波、复位、施密特触发器、555、LDO、交流相位 |
| **工业控制硬件实战** | 3 节 | PLC 感性负载续流保护（DO）、光耦隔离输入（DI）、电源浪涌保护（TVS），含 3D 元件板 |
| **真板原理图研读** | 2 节 | 高清真板原理图原图，支持直接手写圈画追线与气泡自测 |

同时提供完整的基础白板表达工具：自由手写（普通笔 / 荧光笔 / 整笔橡皮 / 套索转写）、文本、便签、悬浮展开气泡备注、分区画框、矩形/椭圆/菱形、章节分割线、连线与参考图片；冷启动严格仅加载 **28 个核心模块**，专业计算与 3D 引擎按需动态加载。

---

## 开发者源码运行与测试

环境要求：**Node.js >= 22.12.0**（服务端零第三方 npm 依赖，前端静态库按需从 `node_modules` 或便携内嵌目录加载）。

```bash
# 1. 克隆仓库
git clone https://github.com/HellsegaMIMIC/CogBoard.git
cd CogBoard

# 2. 安装前端库（KaTeX / Lucide / math.js）与 Playwright 测试依赖
cd app && npm ci
cd ..

# 3. 直接启动应用（自动打开主页）
node launcher/portable-launch.mjs
```

运行核心测试与架构核对：

```bash
# 静态依赖与冷启动核对（严格保持 28 个静态核心模块）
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
├── docs/                  # 架构设计、安全边界、评审文档与主页展示截图
├── tests/ & testsATG/     # 依赖、单元与 Playwright 浏览器回归测试套件
└── LICENSE                # MIT License & 第三方许可说明
```

---

## 开源许可

本项目代码基于 [MIT License](LICENSE) 开源。第三方随附资源（`paper/` 预印本 Apache-2.0、`app/public/vendor/` 前端库及 Windows 便携包内嵌 Node.js 运行时）各自保留其原许可证，详见 [LICENSE](LICENSE)。
