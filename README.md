<div align="center">

<img src="docs/images/logo.png" alt="AI白板（CogBoard）Logo" width="108" />

# AI白板（CogBoard）

**轻量白板内核 + 可扩展学科工具 + AI 直接编辑画板**

*A local-first extensible whiteboard built on a lightweight canvas core, modular domain tools (math & native LTspice circuits), and a local MCP channel where AI works as another native user on the same board.*

<p>
  <a href="https://github.com/HellsegaMIMIC/CogBoard/releases/latest">
    <img src="https://img.shields.io/github/v/release/HellsegaMIMIC/CogBoard?style=flat-square&color=0f766e&label=Windows%20%E4%BE%BF%E6%90%BA%E7%89%88" alt="Latest Release" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-2563eb?style=flat-square" alt="MIT License" />
  </a>
  <img src="https://img.shields.io/badge/%E6%9E%B6%E6%9E%84-%E7%99%BD%E6%9D%BF%E5%86%85%E6%A0%B8%20%2B%20%E5%8F%AF%E6%89%A9%E5%B1%95%E5%B7%A5%E5%85%B7-1f2937?style=flat-square" alt="Extensible Architecture" />
  <img src="https://img.shields.io/badge/AI%20%E7%BC%96%E8%BE%91-MCP%20%E6%9C%AC%E6%9C%BA%E9%80%9A%E9%81%93-4f46e5?style=flat-square" alt="Local AI Editing via MCP" />
  <img src="https://img.shields.io/badge/%E5%86%85%E7%BD%AE%E8%AF%BE%E7%A8%8B-52%20%E8%8A%82%E6%95%B0%E5%AD%A6%2FLLM%2F%E7%94%B5%E8%B7%AF-0891b2?style=flat-square" alt="52 Built-in Courses" />
</p>

<p>
  <a href="#ai-编辑画板让-ai-成为白板上的另一个使用者">AI 编辑画板</a>
  &nbsp;·&nbsp;
  <a href="#产品理念与架构思路">产品理念与架构</a>
  &nbsp;·&nbsp;
  <a href="#windows-下载开箱即用零安装--一键重启更新">Windows 下载即用</a>
  &nbsp;·&nbsp;
  <a href="#当前核心工具与课程展示">数学与电路工具</a>
  &nbsp;·&nbsp;
  <a href="#开发者源码运行与测试">源码运行</a>
</p>

<br />

<img src="docs/images/ai-edit-hero.png" alt="AI白板（CogBoard）AI 直接使用原生数学工具编辑画板与时间线轨" width="100%" />

</div>

---

## AI 编辑画板：让 AI 成为白板上的另一个使用者

与其把 AI 困在侧边聊天框里“只吐文字或塞便签”，CogBoard 把本机 AI 智能体（Codex、Claude、Antigravity 等任意 MCP 客户端）接入同一块画布：**AI 和人面对同一个空间、使用同一套原生工具、围绕同一组可计算对象持续协作**。

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/ai-edit-hero.png" alt="AI 编辑常态视觉：3 级渐隐光晕描边、星标微标与右侧竖向时间线轨" width="100%" />
      <p align="center"><sub><b>常态克制融入画布</b>：最近 3 次改动由鲜到淡呈现青蓝紫渐变外框与光晕（最新带 <code>✦</code> 微标），更早内容自然还原为普通白板对象；右侧竖向时间线轨清晰表达推进次序</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/ai-edit-spotlight.png" alt="悬停时间线触发画布聚光灯与贴边避障发光关联弧线" width="100%" />
      <p align="center"><sub><b>悬停聚光灯与因果溯源</b>：鼠标扫过或点选右侧时间线，画布无关内容柔和压暗，贴边避障发光曲线精准连接「你写的原文 / 便签 → AI 的改动」，支持一键定位与撤回</sub></p>
    </td>
  </tr>
</table>

- **全原生工具直接操作**：AI 通过统一事务接口 `apply_ops` 直接创建、修改、移动、连线白板原生工具（矩阵、向量、线性代数运算、向量变换图、函数图、KaTeX 公式、便签、备注气泡、分区画框、流程图等），落盘后全部是可自由拖拽、拆线、编辑的普通对象。
- **空间与全板变更感知（`get_context`）**：一次读取即可获取当前视口世界坐标（`viewport`）、授权状态（`editScope`）、全板可见对象布局轮廓（`boardOutline`）与避碰放置建议（`suggestedAnchor`），并自动捕捉全板的新增、移除与字段级变化——**即使你在画布上随手新建了一张未选中的便签或修改了某个矩阵元素，AI 也能立刻读到并接着回应**。
- **竖向时间线轨与按需溯源**：右侧「AI 编辑」面板以竖向时间轴 + 渐隐节点圆点 + 单行图标短语呈现操作次序，按分钟分组降噪；悬停时间线或画布卡片即可看到对应的回应来源与关联弧线，不打扰常态思考。
- **本地可控的安全边界**：不内置云端模型、不主动外传资料；默认仅只读当前活跃白板，写入需用户显式点击「授权选区」或「授权本板」，切板/暂停/刷新自动清除授权；原始手写笔迹默认隔离，仅在套索预览确认后分享；所有改动支持 `Ctrl + Z` 整步撤销。详见 [`app/AI-TOOLS.md`](app/AI-TOOLS.md)。

---

## 产品理念与架构思路

### 核心设计理念

1. **「白板内核 + 可扩展工具」，而不是臃肿的单一学科软件**
   - 底层是一块足够轻、足够自由的本地无限白板（手写、便签、气泡标注、图形、分区画框、连线与数据流），空白白板与日常笔记冷启动严格只加载 **28 个静态核心模块**，AI 编辑时间线、数学引擎、电路仿真、主页视图全部按需动态加载。
   - 各学科的专业交互能力以**独立工具包按需挂载**。当前重点打磨了**数学与张量表达**、**原生 LTspice 电路仿真**两套工具；底层注册与端口数据流协议通用，物理、信号与系统、自动控制等更多领域工具都可沿同一架构持续扩展。
2. **人在主位的互动学习过程**
   - 真正有效的理解发生在你亲手写下猜想、改写矩阵、拖动向量、切换探针波形并与真实仿真核对的过程里。AI 负责帮忙组织信息、搭建实验、补充推导与提供反例，而人始终保有随时接管、修改、拆线与重排的主导权。
3. **自适应活卡片，不牺牲阅读与排版体验**
   - 所有数学、矩阵、函数图、向量图、公式与电路卡片均采用真实容器宽高响应式排版——自由拉伸卡片大小时，文字和表头清晰不失真，内部表格与 SVG 坐标图自适应延展。

### 系统架构一览

CogBoard 严格执行**三层边界分离**与**按需动态加载**原则，保证白板内核长期简洁、可维护与可扩展：

<p align="center">
  <img src="docs/images/architecture-v2.png" alt="AI白板（CogBoard）三层系统架构与本地 AI / LTspice 桥接图" width="100%" />
</p>

| 架构层次 | 职责边界 | 设计约束 |
| :--- | :--- | :--- |
| **主页与白板内核** | 白板生命周期管理、自由手写、基础排版、连线与本地存档 | 冷启动零专业包加载（严格 28 静态模块）；主页与具体白板职责分离 |
| **原子工具库** | 单一职责、可独立运行并通过类型端口连线的领域工具 | 按需动态 `import()`；不同领域工具互相解耦 |
| **实验组合 / 整板课程** | 把多个原子工具按教学意图预先摆位、连线并配导学与自测 | 插入画布后全部是普通可编辑节点，支持移动、断线、替换与一次撤销 |
| **本机桥接（LTspice / MCP）** | 为电路提供真实仿真数据源；为本地 AI 智能体提供受控读写接口 | 严禁前端伪造电路数值；AI 编辑必须显式授权且默认隔离原始手写笔迹 |

---

## Windows 下载开箱即用（零安装 · 一键重启更新）

> [!TIP]
> **无需安装 Node.js、无需 Python、无需 `npm install`** —— 压缩包已内置独立 Node.js 运行时与全部离线前端库（KaTeX / Lucide / math.js），自动调用 Windows 自带 **Microsoft Edge** 或 **Chrome** 以独立桌面窗口运行。

1. 前往 [**GitHub Releases**](https://github.com/HellsegaMIMIC/CogBoard/releases/latest) 下载最新的 Windows 便携包（`CogBoard-v*-win-x64-portable.zip`）。
2. 解压到任意文件夹（如 `D:\Apps\CogBoard`）。
3. 双击 **`启动 AI白板.cmd`**（或 **`静默启动 AI白板.vbs`** 无黑框启动），自动打开独立窗口直达主页。
4. 可选：双击 **`创建桌面快捷方式.cmd`** 创建桌面图标；需要退出后台服务时双击 **`停止 AI白板.cmd`**。
5. **应用内实时更新（Restart to update）**：启动后后台自动检测 GitHub 最新版本；发现新版本时，主页和画布右上角会自动出现 **「更新 vX.Y.Z」** 按钮 → 点击自动下载并校验 SHA-256 → 就绪后变为 **「重启以更新」**，点击即可原地更新并自动保留 `data\` 中的全部白板与备份（也可随时在主页左下角点击「检查更新」）。

---

## 当前核心工具与课程展示

### 1. 数学与张量表达工具

把公式、矩阵、向量与高阶张量从静态文字变成**可直接拖动、实时求值、互相连线、自由缩放不变形的数据流画布**：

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

- **通用数学表达**：LaTeX 公式排版（KaTeX）、实时求值表达式（math.js）、矩阵编辑与行列式计算、二维向量与线性变换网格、函数曲线与采样对照，全部支持真实容器自适应缩放。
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

### 3. 清爽主页与 52 节内置课程

启动直达主页，所有个人白板与 **52 节内置课程** 统一以柔和低饱和的实时 SVG 缩略图展示，支持网格/列表视图、搜索（`/`）、星标、行内重命名、复制、导出 JSON 与带确认删除；在画布中点击左上角 Logo（或 `Alt + H`）一键回主页：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/hero-home.png" alt="清爽主页与实时矢量缩略图" width="100%" />
      <p align="center"><sub><b>主页工作台</b>：柔和低饱和实时 SVG 缩略图、星标搜索、统一「课程」标识与一键检查更新</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/courses-catalog.png" alt="52 节内置数学、LLM 与电路课程库" width="100%" />
      <p align="center"><sub><b>内置课程库（52 节）</b>：按分类筛选、全量缩略图预览，点击即开独立课板并记忆学习进度</sub></p>
    </td>
  </tr>
</table>

| 课程分类 | 节数 | 内容覆盖 |
| :--- | :---: | :--- |
| **数学与线性代数** | 4 节 | 线性变换向量实验、`01A–01C` 双电容初态、节点电压与候选矩阵对照 |
| **算术张量几何** | 4 板 | 四张分层互动板书（张量网络收缩、索引约束、凸包测量、共享组成本）+ 原版预印本 |
| **大语言模型 · 卡帕西从零搭建 GPT（张量图解版）** | 18 节 | AK-00–AK-17 全套原生张量联动图解（从微梯度、分词、注意力到 nanochat 与前沿进阶），支持课程 `edition` 独立存档 |
| **电路基础（F01–F08）** | 8 节 | 电位回流、电源内阻、分压与负载效应、KCL/KVL、戴维南等效、输入输出阻抗、储能与一阶暂态 |
| **数字 / 模拟 / 时钟器件** | 13 节 | 上下拉电阻、按键消抖、推挽与开漏、三极管与 MOSFET 开关、RC 滤波、复位、施密特触发器、555、LDO、交流相位 |
| **工业控制硬件实战** | 3 节 | PLC 感性负载续流保护（DO）、光耦隔离输入（DI）、电源浪涌保护（TVS），含 3D 元件板 |
| **真板原理图研读** | 2 节 | 高清真板原理图原图，支持直接手写圈画追线与气泡自测 |

> 另内置 **神经网络交互实验（4 套）**（`nn-holdout`、`nn-xor`、`nn-attention`、`nn-convolution`，含 5 个神经网络原子工具与 PyTorch CPU 可选训练）以及 **链接 / 代码基础卡片**，均可从「工具库 / 实验组合」按需插入画布。

---

## 演进路线（Roadmap）

- **已实现**：轻量 28 模块冷启动内核、52 节数学/LLM/原生 LTspice 课程、神经网络交互学习工具与链接/代码卡、Studio-Light 视觉统一与 LTspice 原理图防重叠重构、Windows 开箱即用与一键重启更新、Windows 高 DPI 任务栏图标守护、DSH 隔离嵌入插件、全原生工具 AI 编辑事务（`apply_ops` + `sources`）、空间与全板变更感知（`get_context`）、画布渐隐光晕描边与 `✦` 微标、右侧竖向时间线轨、悬停聚光灯与贴边避障关联弧线、数学卡片自适应重排。
- **后续重点**：
  - **持续观察与启发式陪伴**：支持可选的变化事件流与分步追问模式，让 AI 在你探索推导的过程中适时给出提示、反例或对照实验；
  - **手写理解闭环深化**：进一步打通套索手稿识别与原生公式/矩阵/电路对象之间的双向联动；
  - **更多学科工具扩展**：沿着统一的工具清单与端口数据流协议，持续扩展物理、控制、信号处理等独立工具包。

---

## 在 DeepSeek Harness（DSH）中作为隔离插件使用

仓库内置本地 DSH bundle [`plugins/dsh-cogboard`](plugins/dsh-cogboard/README.md)（`@local/cogboard-dsh`）。安装并启用后，对话页顶部出现 **白板 / Whiteboard** 视图，与 **对话 / Chat** 视图共用原来的输入框、发送与权限/模型控条：切到「白板」后，中间的文字回复区换成 CogBoard 画布，输入框仍留在底部；文字回复完整保留在「对话」视图，可随时点回查看。DSH 侧栏的 **CogBoard 白板** 入口仍作为独立整页白板保留。

- **独立运行区**：插件托管的白板服务只监听 `http://127.0.0.1:4391/`，自动备份与电路工程分别写入 `%LOCALAPPDATA%\CogBoardDSH\Backups` 与 `%LOCALAPPDATA%\CogBoardDSH\Circuits`；浏览器白板数据按端口来源隔离在 DSH 的本地存储中。它不会读取或写入桌面日用版服务及其独立资料库，也不会自动导入日用版白板（需要时请从日用版导出 JSON 再导入）。
- **默认白板视图与悬浮输入框**：插件首次加载会把已保存会话的 View 偏好设置为「白板」一次（不强制刷新页面），并为新建会话预写同一偏好；之后尊重你在各会话点选「对话」或其他视图的选择。当前已打开且仍停在「对话」的会话，只需点一次上方「白板」标签。白板激活时画布铺满到页底，仅输入框卡片和状态行浮在底部工具条上方；工具条保持贴底可见，不遮挡工具，也不分割白色底栏。
- **生命周期与恢复**：Host 入口随 DSH 插件启停独立子服务；端口被占用时不会被认领，面板会显示失败原因，“重试”会调用 Host 重启服务，服务在就绪后退出也会被检测到。关闭插件或退出 DSH 后不保留本插件的监听进程。
- **嵌入边界**：只有设置 `MB_DSH_EMBED=1` 的隔离服务才允许被 DSH 桌面端 `dsh-app://app` 与当前 DSH Web 来源嵌入（精确 `frame-ancestors` 与握手目标）；普通启动仍保持 `X-Frame-Options: DENY` 和 `frame-ancestors 'none'`。
- **安装与限制**：可在 DSH 的 **插件 → 添加插件** 选择本目录安装。它不修改模型/权限/会话预设、不增加模型工具，也不启用自动更新；旧课件与工具资料没有整体暗色主题。详细行为见 [插件说明](plugins/dsh-cogboard/README.md)。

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

# 浏览器端到端回归（含 AI 编辑 V08/V09/V10 全工具高亮与 MCP 权限）
node tests/audit-browser.mjs
node testsATG/ai-default.mjs
node tests/home-browser.mjs
node tests/basic-tools-browser.mjs
node tests/updater-browser.mjs
```

自行构建 Windows 便携开箱即用包：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows-portable.ps1 -Version v1.6.0
```

---

## 目录结构

```text
CogBoard/
├── app/                   # 核心服务端（纯 Node 标准库）与前端白板应用
│   ├── server.mjs         # 本机 HTTP/SSE 服务、自动备份、在线更新与 LTspice 桥接
│   ├── updater.mjs        # GitHub Releases 版本检测、SHA-256 校验与原地重启更新
│   ├── mcp.mjs            # 本机 AI 编辑 MCP 服务入口（get_context / get_state / apply_ops）
│   └── public/            # 白板内核、按需 AI 时间线（coauthor.js）、主页、数学/张量/神经网络/电路工具包与 52 节课程
├── plugins/               # DeepSeek Harness（DSH）独立隔离白板插件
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
