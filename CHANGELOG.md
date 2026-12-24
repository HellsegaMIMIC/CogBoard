# 更新日志（Changelog）

本文件记录 **AI白板（CogBoard）** 各公开发布版本的主要变更。

## v1.6.0 (2026-12-24)

### 新增与升级

- **AI 编辑画板升级**：
  - 全面转向全原生工具直写：AI 通过 `apply_ops` 直接创建、修改、移动与连线白板原生工具，支持用 `sources` 标注回应对象。
  - 新增 `get_context` 空间与全板变更感知，返回视口世界坐标（`viewport`）、授权状态（`editScope`）、全板可见布局轮廓（`boardOutline`）、避碰放置建议（`suggestedAnchor`），并追踪全板新增/移除/字段变化（包含用户新建的未选中对象）。
  - 右侧「AI 编辑」面板重构为竖向时间线轨（渐隐节点圆点、按分钟分组、单行图标短语、按需撤回）。
  - 画布采用 3 级渐隐青蓝紫光晕描边与最新步 `✦` 微标（导出自动忽略）；悬停/点击时间线触发画布聚光灯与贴边避障发光贝塞尔关联弧线。
  - 移除数学与可视化卡片的非等比缩放壳，改为真实容器宽高响应式排版，拉伸不变形文字。
- **神经网络学习工具与链接/代码卡片**：
  - 新增 5 个神经网络原子工具与 4 套互动实验组合（`nn-holdout`、`nn-xor`、`nn-attention`、`nn-convolution`），新增 `link` / `code` 基础卡片。
  - 加固 PyTorch CPU 与 LTspice 后端调用与错误处理。
- **52 节内置课程与卡帕西 00–17 讲「张量图解版（`tensor1`）」**：
  - 新增 `AK-00`–`AK-17` 全套原生张量联动图解课程（从微梯度、分词、注意力到 nanochat 与前沿进阶），内置课程总数由 34 节增至 **52 节**。
  - `course-catalog.js` 新增课程 `edition` 独立存档机制，升级新版课程不覆盖旧笔记与标注存档。
- **Studio-Light 视觉统一与 LTspice 原理图修复**：
  - 统一数学、张量、神经网络与电路工具面板视觉体系（Studio-Light）。
  - 重构 `.asc` → SVG 原理图符号与防重叠布局，重新生成全部电路原理图快照并补充重叠回归测试。
- **CogBoard × DeepSeek Harness（DSH）独立隔离插件**：
  - 新增本地 DSH bundle `plugins/dsh-cogboard`（`@local/cogboard-dsh`），支持对话页内「白板 / Whiteboard」视图与侧栏独立入口，与桌面日用版服务和资料库完全隔离。
  - `app/server.mjs` 仅在 `MB_DSH_EMBED=1` 嵌入模式下注入 `/dsh-embed.js` 并允许精确父来源嵌入，普通启动保持 `X-Frame-Options: DENY` 与 `frame-ancestors 'none'`。
- **Windows 高 DPI 任务栏图标修复**：
  - 纳入 `app/win-taskbar-icon.ps1` 守护脚本，并在 C# 内直接枚举浏览器 PID、改用 `Start-Process` 启动以兼容 PowerShell 5.1。

## v1.5.1 (2026-12-20)

- **在线重启更新（Restart to update）**：新增 `app/updater.mjs` 与 `/api/update/*`，支持 GitHub Releases 检测、SHA-256 校验、保留 `data/` 原地替换与一键重启。
- **离线前端库内嵌**：便携版自动打包 KaTeX、Lucide 与 math.js，无需 `node_modules` 即可完全离线运行。
- **开源主页重写**：突出 AI 编辑、可计算数学/张量工具与原生 LTspice 34 节课程。

## v1.5.0 (2026-12-20)

- **开源首发**：独立 MIT 开源仓库与 Windows x64 开箱即用便携版（内置独立 Node.js 运行时与一键启停脚本）。
- **核心能力**：28 静态模块冷启动白板内核、Figma 风格简洁主页与实时 SVG 缩略图、数学/张量表达工具、原生 LTspice 电路仿真与 34 节内置课程。
