<div align="center">

<img src="docs/images/logo.png" alt="AI白板（CogBoard）Logo" width="108" />

# AI白板（CogBoard）

**轻量白板内核 + 可扩展学科工具 + 本地 AI 实时共编教学**

*A local-first extensible whiteboard built on a lightweight canvas core, modular domain tools (currently focused on math & LTspice circuits), and a local MCP channel for real-time human–AI collaborative learning.*

<p>
  <a href="https://github.com/HellsegaMIMIC/CogBoard/releases/latest">
    <img src="https://img.shields.io/github/v/release/HellsegaMIMIC/CogBoard?style=flat-square&color=0f766e&label=Windows%20%E4%BE%BF%E6%90%BA%E7%89%88" alt="Latest Release" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-2563eb?style=flat-square" alt="MIT License" />
  </a>
  <img src="https://img.shields.io/badge/%E6%9E%B6%E6%9E%84-%E7%99%BD%E6%9D%BF%E5%86%85%E6%A0%B8%20%2B%20%E5%8F%AF%E6%89%A9%E5%B1%95%E5%B7%A5%E5%85%B7-1f2937?style=flat-square" alt="Extensible Architecture" />
  <img src="https://img.shields.io/badge/MCP-%E6%9C%AC%E5%9C%B0%20AI%20%E5%85%B1%E7%BC%96%E9%80%9A%E9%81%93-4f46e5?style=flat-square" alt="Local AI MCP" />
  <img src="https://img.shields.io/badge/%E5%86%85%E7%BD%AE%E8%AF%BE%E7%A8%8B-34%20%E8%8A%82%E6%95%B0%E5%AD%A6%E4%B8%8E%E7%94%B5%E8%B7%AF-0891b2?style=flat-square" alt="34 Built-in Courses" />
</p>

<p>
  <a href="#产品理念与架构思路">产品理念与架构</a>
  &nbsp;·&nbsp;
  <a href="#windows-下载开箱即用零安装--一键重启更新">Windows 下载即用</a>
  &nbsp;·&nbsp;
  <a href="#当前核心工具与课程展示">数学与电路工具</a>
  &nbsp;·&nbsp;
  <a href="#ai-实时共编与讲解现状与演进路线">AI 共编与路线图</a>
  &nbsp;·&nbsp;
  <a href="#开发者源码运行与测试">源码运行</a>
</p>

<br />

<img src="docs/images/ai-cocreation-math.png" alt="AI白板（CogBoard）白板内核、数学表达工具与本地 AI 共编界面" width="100%" />

</div>

---

## 产品理念与架构思路

### 核心设计理念

1. **「白板内核 + 可扩展工具」，而不是臃肿的单一学科软件**
   - 底层是一块足够轻、足够自由的本地无限白板（手写、便签、标注、图形、连线与数据流），空白白板与日常笔记冷启动严格只加载 **28 个核心模块**，零冗余负担。
   - 各学科的专业交互能力以**独立工具包按需挂载**。当前阶段围绕我们最核心的学习场景，重点打磨了**数学表达**与**电路仿真**两套工具；底层注册与端口数据流协议是通用的，物理、信号与系统、自动控制、算法可视化等其他领域工具都可以沿同一套架构持续扩展。
2. **人在主位的互动学习过程**
   - 真正有效的学习发生在你亲手写下猜想、修改矩阵、拖动向量、切换探针波形、并与真实仿真结果核对的过程里。CogBoard 把工具做成可自由拆装、可互相连线的活卡片，而不是只给结论的静态课件。
3. **让本地 AI 智能体走上黑板，像老师一样协同编辑与实时讲解（持续演进）**
   - 与其把 AI 困在侧边聊天框里“纯文字问答”，我们希望让本地 AI 智能体通过受控通道接入同一块黑板：**看懂你在画布上写的推导、公式与实验状态，与你实时共同编辑，并像坐在身旁的老师一样圈画批注、分步讲解**。
   - 目前底层的本机 MCP 共编通道、权限隔离与对象级读写已经打通；更深入的「AI 实时识别黑板 + 互动讲解体验」将作为后续核心方向持续推进。

### 系统架构一览

CogBoard 严格执行**三层边界分离**与**按需动态加载**原则，保证白板内核长期保持简洁、可维护与可扩展：

```mermaid
flowchart TB
    subgraph L1["第一层 · 轻量化白板内核（冷启动严格 28 个核心模块）"]
        Canvas["无限画布 · 缩放 / 图层 / 撤销重做"]
        Basic["基础表达 · 手写笔迹 / 文本 / 便签 / 悬浮气泡 / 画框 / 图形 / 连线"]
        Storage["本地持久化 · IndexedDB / 自动 JSON 备份 / 主页缩略图管理"]
    end

    subgraph L2["第二层 · 可扩展原子工具与类型化数据流（按需动态加载）"]
        MathPack["数学与张量工具包\nKaTeX · math.js · 矩阵/向量 · 函数图 · 张量网络/凸包"]
        CircuitPack["电路与硬件工具包\nLTspice .asc 原理图 · 波形示波器 · Three.js 3D 元件板"]
        FuturePack["更多学科扩展（开放协议）\n物理 / 控制 / 信号处理 / 自定义工具包"]
    end

    subgraph L3["第三层 · 组装层与教学载体（不耦合内核）"]
        Combos["实验组合\n一键插入并连线，落板后即拆为普通独立节点"]
        Courses["整板课程（34 节）\n数学 · 算术张量几何 · 电路基础 · PLC 实战 · 真板读图"]
    end

    subgraph Bridge["外部引擎与本地 AI 桥接（受控本机进程）"]
        LTspice["本机 LTspice 桥接\n单一 .asc 源件 · 离线验证快照 / 显式实时重算"]
        MCP["本地 AI 共编通道（MCP）\n单板显式授权 · 手写默认隔离 · 演进方向：实时识别与老师式讲解"]
    end

    L1 <-->|"统一工具清单与端口数据流"| L2
    L2 -->|"声明式组合"| L3
    CircuitPack <-->|"受控本机进程 / 快照"| LTspice
    L1 <-->|"受控本机 HTTP/MCP 租约"| MCP
```

| 架构层次 | 职责边界 | 设计约束 |
| :--- | :--- | :--- |
| **主页与白板内核** | 白板生命周期管理、自由手写、基础排版、连线与本地存档 | 冷启动零专业包加载；主页与具体白板职责分离 |
| **原子工具库** | 单一职责、可独立运行并通过类型端口连线的领域工具 | 按需动态 `import()`；不同领域工具互相解耦 |
| **实验组合 / 整板课程** | 把多个原子工具按教学意图预先摆位、连线并配导学与自测 | 插入画布后全部是普通可编辑节点，支持移动、断线、替换与一次撤销 |
| **本机桥接（LTspice / MCP）** | 为电路提供真实仿真数据源；为本地 AI 智能体提供受控读写接口 | 严禁前端伪造电路数值；AI 编辑必须显式授权且默认隔离原始手写笔迹 |

---

## Windows 下载开箱即用（零安装 · 一键重启更新）

> [!TIP]
> **无需安装 Node.js、无需 Python、无需 `npm install`** —— 压缩包已内置独立 Node.js 运行时与全部离线前端库（KaTeX / Lucide / math.js），自动调用 Windows 自带 **Microsoft Edge** 或 **Chrome** 以独立桌面窗口运行。

1. 前往 [**GitHub Releases**](https://github.com/HellsegaMIMIC/CogBoard/releases/latest) 下载最新的 **`CogBoard-v1.5.1-win-x64-portable.zip`**。
2. 解压到任意文件夹（如 `D:\Apps\CogBoard`）。
3. 双击 **`启动 AI白板.cmd`**（或 **`静默启动 AI白板.vbs`** 无黑框启动），自动打开独立窗口直达主页。
4. 可选：双击 **`创建桌面快捷方式.cmd`** 创建桌面图标；需要退出后台服务时双击 **`停止 AI白板.cmd`**。
5. **应用内实时更新（Restart to update）**：启动后后台自动检测 GitHub 最新版本；发现新版本时，主页和画布右上角会自动出现 **「更新 vX.Y.Z」** 按钮 → 点击自动下载并校验 SHA-256 → 就绪后变为 **「重启以更新」**，点击即可原地更新并自动保留 `data\` 中的全部白板与备份（也可随时在主页左下角点击「检查更新」）。

---

## 当前核心工具与课程展示

### 1. 数学与张量表达工具

把公式、矩阵、向量与高阶张量从静态文字变成**可直接拖动、实时求值、互相连线的数据流画布**：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/math-linear.png" alt="线性变换与矩阵向量交互" width="100%" />
      <p align="center"><sub><b>矩阵与线性变换实时联动</b>：拖动向量或修改矩阵元素，变换网格与 <code>Av</code> 坐标即时刷新</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/ai-cocreation-math.png" alt="算术张量几何与高阶数学表达" width="100%" />
      <p align="center"><sub><b>算术张量几何互动板书</b>：矩阵经数据线接入张量网络收缩与索引约束生成器，实时验证推论</sub></p>
    </td>
  </tr>
</table>

- **通用数学表达**：LaTeX 公式排版（KaTeX）、实时求值表达式（math.js）、矩阵编辑与行列式计算、二维向量与线性变换网格、函数曲线与采样对照。
- **端口数据流与快照对照**：上游矩阵、参数或仿真输出通过绿色数据端口驱动下游视图，支持一键「冻结快照」做同屏对比。
- **高阶张量几何工具**：内置张量网络收缩、索引约束生成器、张量查看器、点集与独立凸包测量、共享组加权成本卡片，并随附 Apache-2.0 原版预印本与全文导览图（`paper/`）。

---

### 2. 原生 LTspice 电路仿真与 3D 元件板

所有电路拓扑、器件模型与波形结果均以审定的 **LTspice `.asc` 原理图与原始仿真数据** 为唯一依据，不以简化解析公式冒充真实电路仿真：

<p align="center">
  <img src="docs/images/circuit-ltspice.png" alt="原生 LTspice 电路仿真与 3D 元件板联动" width="100%" />
</p>

- **零安装离线可交互**：每节电路课均内置经 Windows LTspice 实测验证的离线快照与可交互 `.asc` 矢量原理图——点击电阻/电容/电感即可零等待切换探针波形，没装 LTspice 也能完整学习。
- **自动对接本机 LTspice**：本机装有 LTspice 时便携启动器自动识别，支持白名单改参实时重算，以及「在 LTspice 中打开编辑 → 保存自动刷新拓扑图 → 显式点击重新仿真」。
- **多视图同屏对照**：将原理图、双通道波形示波器、Three.js 3D 元件板、KaTeX 公式推导与防剧透悬浮解答气泡组合在同一张画布上。

---

### 3. 清爽主页与 34 节内置课程

启动直达主页，所有个人白板与 **34 节内置课程** 统一以柔和低饱和的实时 SVG 缩略图展示，支持网格/列表视图、搜索（`/`）、星标、行内重命名、复制、导出 JSON 与带确认删除；在画布中点击左上角 Logo（或 `Alt + H`）一键回主页：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/hero-home.png" alt="清爽主页与实时矢量缩略图" width="100%" />
      <p align="center"><sub><b>主页工作台</b>：柔和低饱和实时 SVG 缩略图、星标搜索、统一「课程」标识与一键检查更新</sub></p>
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

---

## AI 实时共编与讲解：现状与演进路线

> [!NOTE]
> 我们把「人机协同学习」拆成两步走：先打牢可控、安全、可撤销的**本机共编基础设施**，再持续推进更自然的**黑板识别与实时老师式讲解**。

- **当前已就绪（v1.5.1）**
  - 本机受控 **MCP 通道**（`app/mcp.mjs`），可接入 Codex、Claude、Antigravity 等本地 AI 智能体；
  - 单白板显式授权（「授权当前选区编辑」/「授权本板编辑」）、随时暂停、操作凭证记录与 `Ctrl + Z` 整步撤销；
  - 原始手写笔迹默认**不对外暴露**，仅在用户套索框选并预览确认后分享选区；详见 [`app/AI-TOOLS.md`](app/AI-TOOLS.md)。
- **后续重点演进（Roadmap）**
  - **实时看懂黑板**：增强本地 AI 对画布上自由手写推导、公式草稿、电路节点状态与波形变化的持续识别能力；
  - **老师式实时讲解与共同编辑**：让 AI 在你编辑白板的过程中，能够直接在画布上分步圈画提示、补充反例卡片、引导纠错与互动追问，把学习过程从“单向提问”升级为“同板共学”；
  - **更多学科工具扩展**：沿着现有的工具清单与端口数据流协议，逐步扩展物理、控制、信号处理等领域的独立工具包。

---

## 开发者源码运行与测试

环境要求：**Node.js >= 22.12.0**（运行时服务端纯 Node 标准库，零第三方服务端依赖）。

```bash
# 1. 克隆仓库
git clone https://github.com/HellsegaMIMIC/CogBoard.git
cd CogBoard

# 2. 安装前端库（KaTeX / Lucide / math.js）与 Playwright 测试依赖
cd app && npm ci
cd ..

# 3. 启动应用（自动打开主页）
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
│   ├── mcp.mjs            # 本机 AI 共编 MCP 服务入口
│   └── public/            # 白板内核、主页、数学/张量/电路工具包与 34 节课程资源
├── circuits/              # 受控本机 .asc 电路实验工作区
├── examples/              # 独立示例白板 JSON
├── launcher/              # Windows 便携一键启动脚本与跨平台 portable-launch.mjs
├── paper/                 # 算术张量几何预印本原件（Apache-2.0）与结构导览
├── scripts/               # Windows 便携发布包构建脚本
├── docs/                  # 架构设计、工具拆分评审文档与主页展示截图
├── tests/ & testsATG/     # 依赖、单元与 Playwright 浏览器回归测试套件
└── LICENSE                # MIT License & 第三方许可说明
```

---

## 开源许可

本项目代码基于 [MIT License](LICENSE) 开源。第三方随附资源（`paper/` 预印本 Apache-2.0、`app/public/vendor/` 前端库及 Windows 便携包内嵌 Node.js 运行时）各自保留其原许可证，详见 [LICENSE](LICENSE)。
