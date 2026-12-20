# 电路运行：只经 LTspice

- 运行白板之前，请从本候选 `app/` 起独立测试服务，设置 `PORT=0`、一个新的 `MATHBOARD_PROFILE`，用隔离浏览器访问控制台输出的 127.0.0.1。不要占用 4320，不要使用日用浏览器配置。
- 无本机 LTspice、未启用或离线时，目录显示原因。可打开交接包核验过的快照，但不会运行本地解析电路作为回退。
- Windows 机器已装 LTspice 时，显式设置 `MB_EXTERNAL_LTSPICE_ENABLE=1` 和管理员控制的绝对 `MB_EXTERNAL_LTSPICE_EXE` 路径，重启这个隔离服务。候选不安装或携带该程序。节点、板文件、HTTP 或 MCP 入参均无可执行文件、路径、网表或命令入口；仅登记源 ID 与白名单参数。MCP 仍须现有选区授权和白板确认，也不能运行冻结档案卡。
- 原理图项目只写入审定 `.asc` 副本，调用 LTspice 的 `-netlist` 获得 `.net`。网表项目用审定模板。两者由 `-b -ascii` 求解，没有第二个电路引擎。仅使用回环 HTTP，临时工作目录用后删除，并按原交接保持 AppData/UserProfile，让 LTspice 26 的库可用。收集上限包括单 RAW 8 MiB、日志 1 MiB、进程标准输出 64 KiB、单阶段 18 秒；超限、取消、失败、关闭和过期均不发布部分统计。
- 批处理先验证 RAW 的登记测点及单位、分析类型、采样序号、首尾、单调性、整文件和日志测量。原始样本统计先于传输抽取；瞬态最多传输 1200 点并保留区间波峰波谷，样点用于展示与插值。交流样例保留整组 4001 个频点的实、虚部，`values` 同时提供线性幅值，轴为 Hz。`sourceCount` 与 `pointCount` 区分 RAW 及传输，不等同于具体像素/绘图点数。
- 轮询页最多 256 个带索引的样点。即使引擎先返回 completed，客户端仍显示「接收中」；全部分页及完整性检查通过才发布样点/结果，冻结和比较再持久化条件与出处。冻结数据保留版本、参数、时间/频率轴、测点及单位、网表/样本哈希、引擎、原样本极值和 LOG 测量。下载包的参考证据不是本候选重新启动的 Windows 进程。
- 旧电路 RK4 `rc-live/rlc-live` 的启动路径已移除。旧板不改名、不改标；保存下来的旧曲线可看。旧方案独立温度源继续明确标为合成数据，不是实体设备或电路回退。

参考 [ADI LTspice 26 官方速查表：命令行旗标](https://www.analog.com/media/en/news-marketing-collateral/solutions-bulletins-brochures/ltspice-keyboard-shortcuts.pdf#page=2)；`.asc` 及批处理参数顺序按随包 26.1.1 Windows 原始制课脚本取用。

## 测试证据怎样区分

```bash
cd app
MB_ORIGINAL_LTSPICE_REFERENCE=../evidence-ltspice-20261219/native-8TXYqh node --test tests/ltspice-new-runtime.test.mjs tests/ltspice-client.test.mjs tests/external-live-http.test.mjs
```

测试使用历史原生 RAW/LOG 的哈希验证、当前真实 localhost HTTP 及故障次序模拟三种证据。无原始参考目录时，历史 RAW 复核用例会明确跳过，不自动生成仿真。要证明本候选的新运行能力，仍需由有原生 LTspice 的 Windows 环境执行候选验收，保留新网表/RAW/LOG/参数、程序版本及界面截图。概不以模拟或随包快照替代。
