# R09 · 外部采样与本地适配器契约

## 采样对象，不是表达式或实时仿真

同一张白板上可以放下三种可以独立检查的东西：双节点 RC **实时模型**、手写或函数图中的**预测**，以及从本地导入的**冻结采样快照**。改变 RC 初值不得改写快照；换横轴 s / ms / µs 只换显示，不改变原始数据或端口单位。不存在时标配准精度检验或自动拟合，本轮不承诺实物仪器或 LTspice 联调。

从工具库中选择「采样曲线」，选择 CSV。根目录交接的 trace.csv 或 tests/fixtures/synthetic-rc-trace.csv 是合成样例，应用用 SHA-256 识别精确字节，不因文件名相同而判作合成或实测。采样表头示例：

~~~csv
time_s,B_V
0,0
0.00025,0.1532171151651951
~~~

- 只导入 UTF-8 两列 CSV，一个通道；支持 BOM、LF/CRLF、普通引号，且不允许字段跨行。时间头用 time、t 或 时间 加单位（time_s、"t [ms]"）。第二列是通道名加单位（B_V、"CH1 (mV)"）。无单位不会猜补，非法行不会截断或部分导入。
- 时间单位为 s、ms、us（µs 拼法可接受）。值单位支持 V、mV、uV、A、mA、uA、W、mW、Hz、kHz、K、°C、1。通道名最多 40 字符；来源显示名最多 120 字符。采样数 1–4096 点，输入上限 512 KiB，坐标须为绝对值不超过 1e12 的有限数值；支持负预触发时间，时间必须严格递增，拒绝重复时间。支持 IEEE 754 双精度；下溢为零时拒绝输入，不擅自缩放。
- 节点的 snapshot 保存 channel、timeUnit、valueUnit、samples:[ [t,y], … ]、source:{kind,name,runId,importedAt,sha256?}，数据端口 series 为只读，精确匹配单位，不向下游隐式换算。未提供验证 provenance 时 UI 标为「导入 CSV（未经实测核验）」。用户标注或可修改白板的来源字段，不提供对真实仪器、作者或所得数据的密码学认证。白板只含结构化数据，不含脚本、原始路径、任意命令或执行权限。
- 样例是双节点理想 RC 的 B(t)=(exp(−t)−exp(−3t))/2，t 在公式中用毫秒。第 3 点真实存储 (0.0005493061443340549 s, 0.19245008972987523 V)，毫秒视图 0.549306 ms，而不是 0.000549306 ms。可将 RC 模型停在该时刻独立核对，再把 A 初态从 1 改为 0.5：模型 B 随之减半，采样表不变。

## 单独的本机执行约定（仅模拟验证）

app/external-service.mjs 不被白板、MCP、HTTP 路由或启动器引用；没有自动运行的模拟、空按钮、外部进程、网络、命令拼接或实际仿真程序。后续本机接入应由受信的发行代码注册固定适配器，并约束服务启动和授权，不能由文档提交可执行路径、URL、任意脚本或启动参数。

- 受信代码新建 createExternalService({adapters,timeoutMs,maxRunning})。适配器版本为 1，id 唯一，提供 validateInput、validateResult、run(request,{signal,timeoutMs})；输入输出仅有通过两道校验的结构化 JSON。应用传递的是固定适配器 ID，不传任意路径。样例输入有 gain、note，实际适配器要定义自己的领域类型与范围。
- activateDocument({docId,revision}) 绑定当前唯一文档和版本，每次真正变化都令旧任务失效，包括 A→B→A（ID 和版本都相同也不能复活）。submit({adapterId,docId,revision,targetId,input}) 生成不可变 requestId、排序规范化后的输入 SHA-256、协议和文档标记，返回 {request,result}，后者是结果 Promise。
- 响应必须原样包含 protocolVersion、adapterId、requestId、docId、revision、targetId、inputDigest，另加 ok 与 result 或 error:{code}。服务独立核对字段、范围、有效任务、输入摘要和结果类型。可以用 makeAdapterReply 或 makeAdapterFailure 构造，不提供任何进程调用 API。
- 同一目标的新请求取代旧请求；旧工作先回或晚回，都不能覆盖当前值。取消、超时、失败、切板不覆盖上次的 frozen 快照，并返回明确状态。state({docId,targetId}) 将 pending、error、lastSnapshot、matchesCurrentRevision 分开，禁止把 retained 快照当作当前动态结果。dispose() 停止所有待处理请求。
- 默认并发 2、超时 12 秒；可由受信代码缩放但不得超过 8 并发或 60 秒。输入 16 KiB / 4096 项，输出 256 KiB / 16384 项，递归深度 16，最近目标至多 64 个。取消只是撤销使用结果的许可，并非宣称任意不遵守 AbortSignal 的宿主进程已退出。不合作的任务直到真正结束仍占一个并发名额。未来接进程时还需独立杀进程树、隔离外设、文件夹白名单与临时副本、内存/CPU 资源限额，以及真实 Windows 离线验收。

## 复跑

进入 app 运行：

~~~sh
node --test tests/waveform-arch.test.mjs
CHROMIUM_PATH=/path/to/chromium node tests/waveform-browser-arch.mjs /path/to/evidence
~~~

前者核对原始样例 SHA-256、源单位、峰值、非有限值、缺单位、逆序、超限、冻结不变，以及使用可控模拟的乱序、版本、取消、超时和拒收；后者从真实浏览器入口操作。均不连接 LTspice 或实物设备。
