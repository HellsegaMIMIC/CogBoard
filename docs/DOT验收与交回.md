# DOT 自测与 Codex 独立复验清单

基线 1.5.0-rc.2。DOT 逐行交证据，Codex 收到候选后在另一份工作副本复跑。下表均为待验目标。状态仅用通过、失败、未测、阻塞。未测或缺证据不能写成通过。

| 编号 | 操作 | 通过标准与证据 |
|---|---|---|
| V01 | 空板、纯手写、图文板，打开四包、搜索、切布局 | 记录每阶段请求，专业实现、实验目录、Three.js 零提前加载。布局不改板、选择或撤销栈。首次真正使用才加载所需依赖 |
| V02 | 遍历对照表 33 个旧入口，另测 4 个新模式、手写子模式及快照 | 给出 ID、类型、模式、角色、实际节点和边增量表。命令切换时零新增。单项完成创建后 1 卡 0 自动线，文件选择取消零新增。快照只由冻结产生 |
| V03 | 查看四主卡、circuit 和 circuitLab 分区，跨包搜索旧名、ID、RC、矩阵、T4 | 四主卡，两个分区的创建项顺序严格为 rc/waveform 和 circuitBench/circuit3d。搜索矩阵只出现一个 matrix 创建入口。工具库无组合插入动作 |
| V04 | 同一画布放六角色、静态公式和笔迹。改多张实例名为 A，再试长中文与特殊字符 | 提交 1366×768 和 1920×1080 全屏截图，含 100%、约 60%、约 30% 三档，可认类型，文字不溢出，无脚本执行。窄卡、引擎标记、锁定与错误状态可读。测拖拽、详情、键盘焦点、端口、游标、3D 旋转和手写 |
| V05 | 逐一从张量包创建 13 项，固定新模式、重启、再创建。载入旧 ATG 模板 | 附实际 tool/config.mode、端口和输出。T4 的三种模式、T7/T8 各两种职责互异，旧入口唯一。T1 绑定前后正确。缺输入不会报告已通过。T8 两规则在 bounds 中仍独立 |
| V06 | 枚举 25 个具名实验，通过真实界面逐个插入含已有卡的板、撤销、重做 | 按模板列出节点类型、端口、边数。保持原 docId 和原有节点。一次撤销完整恢复，重做无重复。geometry 9/9，bounds 5/12。普通电路 3/2。断一条线、更换一张卡仍可工作 |
| V07 | 从工具库只加来源，再从实验目录加来源与示波器，再做双源和合成温度 | 分别 1/0、2/1、3/2、2/1。检查手动启停、A/B、冻结、断线、刷新不自启。合成温度不能标实测 |
| V08 | PLC DO 普通版和 LTspice 版；DI、浪涌切换；断开续流并复跑 | Windows 实机有可用 LTspice 时验证 4/3、三维联动、波形差异和游标。验证 12 有配置、3 无配置。缺后端另测降级，不能替代实机结果 |
| V09 | 模型无示波器、有空 B、B 已接无关源、已有匹配源、冻结、准备中切板、运行中撤销、后端失败 | 记录操作前后板快照及运行状态。无覆盖、重复、串板、残留进程和迟到回写。新建 4 卡一次全撤。补卡只撤新增部分 |
| V10 | 同一组合插两次，改名、断线、复制单卡和整套、保存重开、撤销重做 | 选中只定位同批次，来源与当前连线分列。复制不串组。旧板无来源不臆测。导出再导入不丢信息。无新增强制分组 |
| V11 | 加载基线 01A/B/C 与旧张量板，切换工作区，检查内置示例、AI 权限、冷启动、释放 3D | 静态公式、旧名、数据图、课程副本、作用域、冻结保持。关闭 AI 仍可用。删除、切板或刷新后有 dispose 证据，无意外外网请求 |
| V12 | 从交回压缩包解压到新路径，含空格和中文，按说明安装和复跑 | 校验 SHA256、列出新增修改删除文件。提供命令、环境、退出码、浏览器错误、失败和未测项。禁止带入真实资料和运行缓存 |

## 复跑命令

在候选项目根执行。Node 版本按 app/package.json，依赖按锁文件在隔离副本 app 下 npm ci，使用可用的本地 Chrome。先检查每个脚本的端口和输出路径。只在项目外临时目录与独立测试配置中运行，PORT=0 优先。workspaces-browser 自行建立固定测试 URL，MB_TEST_PORT 使用已确认空闲的隔离端口如 4387。严禁读写 Trial142-010、访问或停止日用 4320。禁止自动部署。示例 PowerShell 逐条执行，保留退出码和日志。

~~~powershell
$e = Join-Path ([IO.Path]::GetTempPath()) ("CogBoard-QA-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $e
$env:MB_ARCH_EVIDENCE = Join-Path $e 'audit'
$env:MB_EVIDENCE = Join-Path $e 'workspace'
$env:EVIDENCE_DIR = Join-Path $e 'cold'
$env:MB_TEST_PORT = '4387'
$env:MATHBOARD_PROFILE = 'cogboard-review-' + $PID
node tests/dependencies.mjs .
node tests/verify.mjs
node tests/catalog.test.mjs
node tests/vector-diagnostics.test.mjs
node tests/circuit-lab-browser.mjs "$e/circuit"
node tests/audit-browser.mjs
node tests/external-live-browser.mjs "$e/external"
node tests/launcher.mjs "$e/launcher.json"
node testsATG/combination-browser-142.mjs "$e/atg"
Push-Location app
try {
  npm test
  node tests/compute-cold-browser.mjs
  node tests/workspaces-browser.mjs
} finally { Pop-Location }
~~~

另交覆盖 V01–V11 新行为的可复跑自动化及执行命令。app 两个浏览器脚本依赖 app 工作目录。外部测试若需 CHROMIUM_PATH 请填写实际路径。Windows LTspice 26.1.1 不可用时写清阻塞和已验证范围，留待本机复验。

**旧测试入口冲突**　tests/external-live-browser.mjs 的 externalPack() 原先在工具包内等 data-external-case，移至实验目录后应走真实新路径，并补测单源。testsATG/combination-browser-142.mjs 可沿用 showCombinations 跳统一筛选。若修改旧选择器，单列前后差异，保持原数值、冷启动、权限、冻结、断线、撤销断言。不可用隐藏旧按钮、减断言、跳过或模拟成功。保留原测试副本供复核。

## 交回目录约定

- candidate/ 放完整候选源码、锁文件、测试及可复跑说明，不带 node_modules、环境、令牌、资料库、日志或私有板。
- changes.md 列 R1–R6 对应文件和选择器变更，注明新增持久字段、旧版回退与已知限制。附按基线 SHA256 对照的新增、修改、删除清单。
- evidence/ 放 V01–V12 结果表、命令和原始日志、截图、请求清单、板快照与必要波形。只使用隔离样本。结果表每行含环境、步骤、预期、实际、状态、证据相对路径。
- 在交回包根提供文件校验清单。请勿向日用版同步。Codex 将先比对文件、审查测试改动，再自行复跑关键链路并逐项给出验收结果。
