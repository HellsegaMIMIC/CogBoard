# 独立候选 1.5.0-rc.1 · 安装、启动、停止与回退复查

用独立的候选目录，不改日用版。独立默认服务为 127.0.0.1:4386；禁止日用版使用过的 4317–4320。候选启动器不给 Chrome 使用日用资料：未配置时使用候选目录内的 `.dot-test-profile`，也可指定候选目录内另一个全新绝对路径。Windows 独立浏览器配置中没有旧稿是正常的；要试读旧稿请导出 JSON，再导入**新副本**。用同一个来源和同一个隔离配置进行的回读/回退测试另列，不要求用户复用日用配置。

## 用户入口

| 操作 | Windows（在解压的新目录） | Linux/macOS 命令行 |
|---|---|---|
| 完整安装 | `Install-1.5.0-rc.1.cmd` | `node ATG-Launch.mjs --install` |
| 只安装浏览器数学 | `Install-1.5.0-rc.1.cmd --browser-only` | `node ATG-Launch.mjs --install --browser-only` |
| 完整诊断 | `Diagnose-1.5.0-rc.1.cmd` | `node ATG-Launch.mjs --diagnose` |
| 无 Python 的静态资产诊断 | `Diagnose-1.5.0-rc.1.cmd --browser-only` | `node ATG-Launch.mjs --diagnose-browser` |
| 仅查端口 | `Diagnose-1.5.0-rc.1.cmd --status` | `node ATG-Launch.mjs --status` |
| 启动 | `Start-1.5.0-rc.1.cmd` | `node ATG-Launch.mjs` |
| 启动但不自动打开浏览器 | `Start-1.5.0-rc.1.cmd --check` | `node ATG-Launch.mjs --check` |
| 停止候选服务 | `Stop-1.5.0-rc.1.cmd` | `node ATG-Launch.mjs --stop` |

如果 4386 被别的程序占用，先诊断；不要为了试用而终止日用进程。设置 `MB_TRIAL_PORT` 为未保留的空闲端口再启动；地址改变，浏览器会视为独立资料库。该项目的配置目录不要指向外部、旧版或应用源码。候选同目录不会同时托管两个不同端口。停止只是结束该目录的回环服务，不删除资料或原稿。退出前按需导出 JSON；窗口中看到「已保存」再关闭。回退直接打开未修改的日用版本，不将新工具文档倒灌为旧稿。

## 复跑方法

- `node testsArch/launcher.mjs <evidence>/v10-isolated-launcher.json`。隔离中文空格路径、随机回环端口，实际伪装成同版本的普通 HTTP 进程不被接管、不会被候选停止；随后启动、复查、停止、冷重启、再次停止。Windows 才实际跑 `cmd.exe`；Linux 使用同源 Node 入口，不替代 Windows 实机验收。
- 从无 `node_modules`、无 `.venv` 的新目录按上表安装、诊断，安装可用固定 npm 缓存或发行源；Python 3.12/3.13 x64 锁定 wheel 可预先准备。离线验证时请设置 `npm_config_offline=true`、`PIP_NO_INDEX=1` 及各自缓存/离线 wheel 路径。保留完整命令输出。
- `node testsArch/offline-installed.mjs <刚刚全新安装的候选目录> <evidence-dir>`。只使用一次性候选浏览器配置，实际使用候选入口打开、保存鼠标笔迹、停止服务、验证已下线、冷启动、在拦截外网的 Chromium 读取同一存档。设置 `CHROMIUM_PATH` 指向 Chrome/Chromium；若默认 4386 非空闲，明确用 `MB_TEST_PORT` 切换，不停止其他进程。
- `node testsArch/rollback.mjs <隔离的原始 1.4.2 根目录> <交接包 samples 目录> <evidence-dir>`。使用自动迭代的临时回环端口，旧版与候选互斥运行，使用同一匿名配置实际保存合成课板、重读旧库、写入候选、重启、回退；另外读取原始 01A/01B/三灯/01C 样例。这里的旧版不指使用者的实际安装。
- `node --test tests/install-env.test.mjs`（在 app 内）检查候选依赖版本、Python 3.12/3.13 Windows x64 选择规则、带空格路径、缺解释器和实际托管进程的安装互斥。Linux 上的 Windows 选择规则测试是参数行为，不代表在 Windows 运行安装。
- 禁用共编或 Python 的试验独立记录，不代表实际模型、实体笔或可选 PyTorch 已测。候选不调用仪器、LTspice 或外部模型。

旧文档中的 1.4.x 启动名仅作沿革说明；判定版本以根目录候选入口、实际网页版本标志与 app 锁文件为准。
