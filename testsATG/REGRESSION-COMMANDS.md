# 在干净配置中复跑

测试不操作个人资料，测试项目不要绑定生产档案。所有命令从发布根目录开始，除特别说明外均使用本包源码。

- `node verify.mjs`：旧 RC 真值和联合投影的内存回归。
- `node smoke-ink.mjs .`：鼠标写两笔、撤销、重做、等保存并重载。
- `node tests13/browser.mjs --science`：真实浏览器编辑 RC 候选、运行停止、动力曲线与异步科学答复。
- `node tests13/mcp.mjs`：本机 stdio MCP，真实 Chrome 操作授权和断开。
- `node testsInk/ai.mjs`：选择范围、草稿、人工确认与共享权限。测试客户端不是外部模型。
- `node testsInk/portable.mjs`：在中文及空格目录验证启动链，Windows 分支需 Windows 宿主。Linux 上脚本会实测共用 Node/虚拟环境和端口保护，但不跑 cmd.exe。
- `node testsATG/browser.mjs`：普通鼠标键盘操作 ATG 课程、实验室、关闭后重开。
- `node testsATG/ai-default.mjs`：真实 stdio + localhost + 隔离 Chromium，检查默认复用、当前板文字/批注/作答、后台切换与票据、原迹隔离、跨来源或无签名请求、暂停重启。
- `node testsATG/board-storage.mjs`：隔离 Chromium 窗口逐板保存四份不同作答，移动第三段标题并停在第二段，核对冷启动、菜单来回切换、另一份浏览器配置四份 JSON 导入，以及正式课程仍独立。每个对象的原生公式、题干实际显示尺寸也随结果记录。
- `node testsATG/build-boards.mjs --check`：从 12 课种子和 boardlessons.js 生成内存副本，与四张正式板书逐字节核对。编辑发行种子后用 `--write` 主动重建四份 JSON，不处理浏览器中的个人资料。在 app 目录运行 `node --test tests/atg-wide-boards.test.mjs` 检查原生公式、跨段共享、独立对照、复制、证据链接与答案保护。
- `node testsATG/world-storage.mjs`：隔离浏览器内移动世界课签、撤销重做、缩放、冷启动、导出导入、旧课恢复、坏位置拒绝；在 app 目录执行 `node --test tests/atg-world-storage.test.mjs` 额外检查原版 3 板的 SHA-256、22 课板无布局旧格式、边界及普通共编隔离。
- `node testsATG/export-actual.mjs actual.json && python testsATG/reference.py actual.json`：由原生白板对象/连线计算导出的结果，再用 Python 独立核对。
- app 目录执行 `npm test`。首次请先按主说明安装。自动化可通过 `MB_PYTHON` 指向独立、有项目依赖的受支持 Python；默认使用包外新建的项目虚拟环境。真实 Chromium 路径可传 `CHROMIUM_PATH`。
- `node testsATG/isolation.mjs "单独解压的 1.3.1/MathBoard-1.2.1-Source-and-Evidence/MathBoard-1.2.1/app"`：参数是原版 app 路径（已安装锁定依赖）。同一隔离浏览器配置、同一个临时本地地址，实跑原稿开关、升级、回退、重启、两次副本导入、并发写入冲突、坏文件拒绝与授权 MCP。省略路径只测新版本，不验证迁移。见 `docs-atg/INTEGRATION.md`。
- `node testsATG/cross-modal.mjs`：1920 × 1080，真实浏览器用鼠标在课板写问号，套索附着、另建独立候选、复制联动子图、只改副本、导出选区 PNG 及整板 JSON，并在另一个全新浏览器配置导入后重开，对照原答、笔迹、依赖和对象值。

- `node testsATG/canvas-review.mjs`：旧导学转入可拖、可缩的无限白板，复验旧课切换、联动、作答与位置恢复。
- `node testsATG/wide-board-review.mjs`：新版四张主题板书；分段在同一文档、直接拖空白，实验结果与作答重启恢复，原十二课记录隔离。
- `node testsATG/shell-review.mjs`：合并白板菜单、内置示例保存、底栏工具与手写，实际下载 JSON 与 PNG；设置 `MB_TEST_WIDTH=930` 可复验窄窗口。

## 1.4.2 增补

- 启动与并存：见 [1.4.2 Windows 试用版：启动、并存与回退](../TRIAL-LAUNCH-1.4.2.md)。`node testsATG/launcher-142.mjs <日志.json>` 通过临时端口和中文含空格的临时布置验证冲突拒绝、同目录复用和冷启停止。Windows 使用真正 .cmd，Linux 只运行 Node 等效入口。
- 正式浏览器控制测试（在 app 目录）：`npm run test:atg -- <证据目录>` 通过「白板菜单 → 新建白板」「更多工具」逐个从空板新增九个工具、确认保存后单板重开；旧教学参数作为独立 JSON 文件导入，继续运行强断言，而不是把例题塞回工具出厂配置。`npm run test:chalk -- <证据目录>` 走「白板菜单 → 内置示例」逐板实际打开 B1 至 B4，复验 B1 数据联动和平移。自动化只从只读状态接口取结果，写入走真实页面操作。
- 安装器隔离（在 app 目录）：`node --test tests/install-env.test.mjs`。无效解释器检查在新建独立目录进行，测试监听器采用独立临时回环端口；分别验证有正在运行的本目录实例时不得替换依赖，以及服务停止后无效路径应被明确拒绝。不会启动、读取或停止实际 4319 用户进程。
