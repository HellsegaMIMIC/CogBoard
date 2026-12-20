# 独立验收说明

逐项状态以 `checks/results.tsv` 为准。原始截图、读回 JSON、机器日志见 `evidence-arch/`。浏览器测试使用真实 Chromium、公开界面和本机服务，读取状态作断言；没有向浏览器注入成功值。Windows .cmd 文件已交付；两台授权 Windows 客户端在本轮均离线，**没有把 Linux 启停代替 Windows 原生实测**。

## 复跑

在候选根目录安装锁文件依赖后，设置 `CHROMIUM_PATH` 为本机 Chromium / Chrome 可执行文件，或安装受支持的 Playwright 浏览器。浏览器脚本各自使用测试配置和回环端口；请不要复制日用浏览器档案。进入 app 目录执行：

~~~sh
npm test
node --test tests/architecture-rc-double.test.mjs tests/compute-plugin-graph.test.mjs tests/arch-scope.test.mjs tests/arch-snapshot.test.mjs tests/waveform-arch.test.mjs
node tests/waveform-browser-arch.mjs
node tests/workspaces-browser.mjs
~~~

回到候选包根目录：

~~~sh
node testsArch/catalog.test.mjs
node testsArch/audit-browser.mjs V01 V02 V03 V07 V08
node testsArch/full-journey.mjs
node testsArch/launcher.mjs
node testsArch/dependencies.mjs <交接包中未改的baseline> .
node testsATG/new-t1-t5-browser.mjs
node testsATG/new-t6-t9-browser.mjs
node testsATG/combination-browser-142.mjs
~~~

`testsArch/QA-V10.md` 给出两版本同一隔离浏览器的迁移和回退复跑，以及独立离线安装命令。R09 适配器使用合成测试任务，不允许执行外部程序，请看 app/EXTERNAL-SAMPLES.md。旧课板读取样例在 `samples/`，原 01C 位于 `board/01/01C.json`。V04 专门脚本 `app/tests/architecture-rc-double-browser.mjs` 默认可按源码头部指引指向原交接包目录。

## 基线与脚本映射

先用交接包自身脚本校验 333 文件和 3 课板、5 个 CSV 样点。未改的基线重点 39/39，全量 Node 139/139，`verify.mjs` 30 个 RC 状态与 18 个导数探针通过。基线 `test:bridge`、早期合并 `test:browser`、`test:atg` 及若干历史 Ink 场景已有过时的工具枚举、旧工具栏或旧库选择器，所以**不是本次改动造成的一组全绿基线**，见证据基线状态和日志。

- 旧快捷选择器到目前的真实入口：白板 Logo → 新建/导出、底部工具库搜索 → 插入专业工具，首次异步加载要等待对象真实出现，不能读取上一张空板的结果。
- 旧同板共编自动写路径改成用户显式授权；完整拒绝和回滚已按 V08 实跑。旧工具枚举不再作为权限源；新脚本用真实 stdio 客户端和桥接签名。
- 旧手写脚本的存储断言分别用新版鼠标/合成笔、真实套索附着、移动、橡皮和重开，以及实际旧存档保留字段的两版迁移/回退覆盖。物理笔仍另验。
- 旧数值断言保持：导数定义域、符号引用、线代尺寸、双节点固定解析 RC 和 ATG 条件。存在历史定位未复跑或重跑失败时，见验收表，不能当作候选全部通过。

## 科学计算复跑说明

候选全量第一次同机器并发运行是 156/163；7 个失败集中在科学服务超时或未返回 SymPy 版本。使用本机 Python 并将 BLAS/OMP/MKL 各限制为单线程，串行复跑完整科学和导数两套为 13/13。两份原日志均保留；本次没有延长产品超时，也不把两个分批结果合写成一次 163/163。独立轮没有安装可选 Torch；并发轮的可选 Torch 梯度对照及工作进程控制已实际运行。

## 未测范围

- **未测**：Windows 原生 CMD 完整安装和开窗、实体触控笔/压力、课堂或实际仪器、外部真实模型。Linux 运行真实浏览器和受信本地 stdio 测试客户端；模拟笔不是实物笔。
- **不在本轮**：LTspice 安装与联调、原生窗口嵌入、SPICE 求解、自由布线、仪器控制、在线插件商店和多人协作。没有这些无效按钮。
- 对未知工具的原始负载做结构、资源和允许字段边界检查；缺少对应实现时不会宣称专有语义已核验。装回已知实现后才允许业务校验与重新计算。
