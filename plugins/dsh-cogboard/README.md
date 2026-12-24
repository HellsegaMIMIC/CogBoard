# CogBoard for DeepSeek Harness

把 CogBoard 白板作为 DeepSeek Harness（DSH）的本地插件使用。启用后，原来的对话页顶部会多出 **白板 / Whiteboard** 视图，和 **对话 / Chat** 共用同一个消息输入框：切到白板时，中间的文字回复区换成完整 CogBoard 画布，画布一直铺到页面底部；只有输入框卡片和下方的小状态栏（模型、缓存命中等）悬浮在画布上，不另切白色底栏。文字回复完整留在「对话」视图，随时可以切回。侧栏的 **CogBoard 白板** 入口仍作为独立整页白板保留。

## 隔离范围

| 项目 | CogBoard × DSH 独立区 | 桌面日用版 |
| --- | --- | --- |
| 网页来源 | `http://127.0.0.1:4391/` | `http://127.0.0.1:4320/` |
| 浏览器白板资料 | 按来源隔离在 DSH 的本地存储中 | 日用版自身的浏览器资料库 |
| 自动备份 | `%LOCALAPPDATA%\CogBoardDSH\Backups` | 日用版原备份位置 |
| 电路工程 | `%LOCALAPPDATA%\CogBoardDSH\Circuits` | 日用版原电路位置 |
| 运行归属 | DSH 插件启停时自动启动/停止 | 桌面快捷方式独立启动 |

插件不读取、不写入桌面日用版服务及其独立资料库，也不会把现有日用白板自动导入独立板库。若要保留旧板，请从日用版导出 JSON，再在本插件里导入。

## 使用

1. 在 DSH 的 **插件 / Plugins** 页面确认 **CogBoard 白板** bundle 已启用（通常安装后自动启用）。
2. 回到对话页，点击标题下方的 **白板** 标签（在 **对话** 旁边）。首次进入会看到“正在打开 CogBoard”，随后在对话内容区显示独立板库主页；底部输入框保持可用。
3. 在这里新建或打开白板、课程与技术工具；需要看回文字回复时点 **对话**。服务就绪后，白板上方细栏的“刷新”只重载内置画面，不重启服务；服务未就绪时该按钮禁用。
4. 加载失败时，错误画面的“重试”会调用 Host 重新启动子服务；如果服务已就绪但画布未响应，顶部“刷新”可只重载 iframe。
5. 在 **插件 / Plugins** 中关闭该 bundle，会停止端口 `4391` 上由本插件启动的子服务；重新启用会再次启动。

## 行为与限制

- Host 插件用当前 DSH 进程托管的独立子进程运行 `app/server.mjs`，端口固定为 `4391`。Host 的状态接口（`/api/cogboard-dsh/status`）和重启接口（`/api/cogboard-dsh/restart`）需要 DSH 本机认证；面板显示和重试都以该真实状态为准。
- 对话内白板注册为 `conversation.view` 的 `cogboard` 条目（标签「白板 / Whiteboard」），使用 DSH 的 `data-conversation-composer-overlay` 全高视图契约：视图不预留底部 padding，画布铺满到页面底部。仅在白板激活时，把 DSH 的 `[data-composer-seat]` 背景清为透明，并给 `[data-composer-dock]` 状态行一个半透明模糊圆角底；输入框卡片保持原来的白底圆角样式。点回「对话」后 DSH 原来的底色自动恢复。没有复制或替换 DSH 的输入框、发送逻辑和对话记录。
- 输入框悬浮但不挡白板工具：嵌入的 CogBoard 在 `ready` 消息里附带 `toolbarHeight`，并用 `cogboard-dsh:toolbar-height` 消息报告 `#tools` 的实测高度（`ResizeObserver` 跟踪）。`client.js` 收到后把白板视图下 DSH 的 `[data-composer-seat]` 的 `bottom` 设为 `toolbarHeight + 8px`（CSS 变量 `--cgdsh-composer-lift`，仅在本视图挂载时写入，切回「对话」会移除）。因此「选择 / 平移画布 / 手写 … 布局」整行白板工具仍贴着页面底部并保持可点，输入框卡片与缓存命中状态行浮在工具条正上方，画布也不再被白条切断。
- 默认视图：DSH 0.3.0-rc.4 没有公开的“选择 View”API，所以插件在首次加载时把已保存会话的 View 偏好（`dsh.conversation.<sessionId>` 的 `view` 字段）一次性设为 `cogboard`，并为之后新出现的会话预写该偏好；之后你在某个会话点选「对话」或其他视图，插件会尊重它而不再覆盖。它不强制刷新页面：当前已打开且仍停在「对话」的会话点一次「白板」标签即可，选择会被 DSH 保存。若未来 DSH 改动该私有存储格式，白板标签仍然存在，只是不再自动设为默认。
- 端口已有任何监听者时不会被认领为独立板库：面板会报告占用并等待重试，Host 只在端口空出后才启动自己的子进程。子进程在就绪后意外退出也会显示为失败，重试会重新启动它；若宿主进程异常消失，看门狗会让子进程退出。
- 嵌入模式只允许DSH 桌面端 `dsh-app://app` 与当前 DSH Web 来源（`ctx.webServer.getOrigin()`）作为 iframe 父页面（精确 `frame-ancestors` 和握手目标）；普通启动仍然使用 `X-Frame-Options: DENY` 与 `frame-ancestors 'none'`。
- 内嵌画布保留 CogBoard 自己的浅色外观；外层工具栏、状态、错误焦点与加载提示跟随 DSH 主题。DSH 会把当前明暗值发给画布并收到回执，但目前只记录 `data-dsh-color-scheme` 属性，旧课件与工具资料不会因此变色。
- 加载或错误遮罩显示时，后面的 iframe 会从键盘焦点和辅助技术树中排除；失败时焦点移到错误提示，键盘用户可直接重试。
- 嵌入模式不启用自动更新（`MB_AUTO_UPDATE=0`），避免独立服务在 DSH 内重启自身。LTspice、Python 等能力保持白板原有边界；它不会自动运行仿真。
- 不修改 DSH 的默认模型、权限或会话预设，也没有向模型新增工具。

## 文件

- `index.js` — Host 入口，随插件生命周期启停隔离服务。
- `server-manager.js` — 端口/数据目录校验、子进程管理与就绪探测。
- `client.js` — DSH 客户端槽位：`conversation.view` 对话内白板视图、`main` 独立主面板与 `sidebar.panellist` 侧栏入口，状态轮询、错误处理、主题握手与默认视图偏好。
- `cordis.patch.yml` — 插入 Host 行 `cogboard-dsh`。
- `locale/*.json`、`icon.png` — 插件管理器的中文/英文标题、说明和原 CogBoard 图标。

## 回归入口

```powershell
node --test plugins/dsh-cogboard/tests/*.test.mjs
node tests/dsh-cogboard-browser.mjs
node plugins/dsh-cogboard/tests/client-browser.mjs
```

前两项只依赖仓库现有测试环境；`client-browser.mjs` 是可选的真实 React 状态回归，需通过 `CGDSH_REACT_UMD_DIR` 指向 React 18 的 `node_modules`（缺少时明确跳过），并用 `CHROMIUM_PATH` 指向本机 Chrome/Edge。
