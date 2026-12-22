# 2026-12-22 LTspice 案例核对表

Windows LTspice 26.1.1 实跑 27 份默认原理图，读取 119102 个 RAW 采样点，98 个登记通道均通过名称与物理单位校验。24 个登记测量名均在 LOG 中唯一匹配。LOG 通常不打印单位，表内测量单位来自目录，已与生成网表的 FIND、MAX 或 TRIG/TARG 指令核对。工作区自定义测量没有这份登记，日志未给单位时保留空串。

源件位于 [canonical](../app/external-assets/canonical/)，由 [模板登记](../app/external-assets/ltspice-templates.mjs) 读取 [目录](../app/public/circuit-catalog.json) 的三组条目。每个参数各抽一个非默认值，调用 LTspice `-netlist`，忽略注释后比较实际改变的器件行或指令。72 项都有差异。箭头前为白名单输入，后为变化行，未穷举组合。05 的 a、b 以 manual 为基线，r 以接入上拉为基线。固定表示无可调参数。

默认点数来自 `-b -ascii` 产生的 RAW 头及全量样点校验。12 使用 Hz 与复电流，其余为瞬态秒轴。回退列依据共用提供方代码和下述抽测，未逐例注入引擎故障。

| 案例 | 唯一 ASC | 换参后的网表差异 | RAW 点数 | RAW 测点及单位 | LOG 名称及登记单位 | 自动自算回退 |
|---|---|---|---:|---|---|---|
| 01 | 01.asc | press=1→C1/Vctrl/Vref/.tran，r=1000→R1/C1/Vctrl/Vref/.tran，c=1e-9→C1/Vctrl/Vref/.tran | 832 | v(sense) V，v(ref) V，I(R1) A，I(C1) A | 无 | 无 |
| 02 | 02.asc | press=1→C1/Vctrl/.tran，r=1000→R1/C1/Vctrl/.tran，c=1e-9→C1/Vctrl/.tran | 832 | v(sense) V，v(ref) V，I(R1) A，I(C1) A | 无 | 无 |
| 03 | 03.asc | bounce=0.0005→Vkey/.meas，r=1000→R1，c=1e-9→C1 | 50114 | v(key) V，v(raw) V，v(sense) V，v(logic) V，I(R1) A | close1 V，open1 V | 无 |
| 04 | 04.asc | r=330→R7/Rsource | 10018 | v(pin) V，v(sd) V，v(ld) V，I(R7) A，I(Rsource) A | sink_drop V，source_drop V | 无 |
| 05 | 05.asc | mode=manual→VA/VB，a=1→VA，b=1→VB，pull=0→Rup，r=1000→Rup，c=5e-11→Cbus | 828 | v(bus) V，v(ga) V，v(gb) V，I(Cbus) A | 无 | 无 |
| 06 | 06.asc | wave=pulse→Vin，f=10→Vin/.tran，r=1000→R1，c=1e-9→C1 | 960 | v(in) V，v(out) V，I(R1) A，I(C1) A | 无 | 无 |
| 07 | 07.asc | vin=0→Vdrive，rb=1000→RB/Bcollector，rc=100→RC/Bcollector，beta=10→Bcollector | 840 | v(in) V，v(c) V，I(RB) A，I(RC) A | 无 | 无 |
| 08 | 08.asc | r=10→RG，c=1e-11→CG，vg=1→Vdrive | 825 | v(drv) V，v(g) V，v(d) V，I(RG) A，I(RL) A | 无 | 无 |
| 09 | 09.asc | r=100→Rin/Bphoto，ctr=0.05→Bphoto，rl=330→RL/Bphoto，delay=0.000001→Tdelay | 922 | v(inputa) V，v(out) V，I(Rin) A，I(RL) A | 无 | 无 |
| 10 | 10.asc | noise=0→Bvin，lo=0.3→.model，hi=3→.model | 1352 | v(noisy) V，v(hyst) V | 无 | 无 |
| 11 | 11.asc | damping=1→R1，l=0.0001→R1/L1/.tran，c=1e-9→C1/R1/.tran | 1018 | v(c) V，I(L1) A | 无 | 无 |
| 12 | 12.asc | 固定 | 4001 | i(vtest) A | 无 | 无 |
| plc-do | plc-do.asc | r=100→L1/R1，l=0.01→L1，flyback=0→Bfly | 846 | v(vd) V，v(drv) V，I(L1) A | 无 | 无 |
| plc-di | plc-di.asc | vin=0→Vin，rin=1000→Rin/Bphoto，ctr=0.1→Bphoto | 612 | v(vmcu) V，v(vin10) V，I(Rin) A | 无 | 无 |
| plc-surge | plc-surge.asc | vpeak=24→Vsrc，rsrc=1→Rsrc，tvs=0→Btvs | 871 | v(vbus) V，v(vsrc) V，I(Rsrc) A | 无 | 无 |
| 06-asc | 06-asc.asc | 固定 | 40028 | v(shortin) V，v(fast) V，v(longin) V，v(slow) V | shortpeak V，longpeak V，delay50 s | 无 |
| f01 | f01.asc | e=1.8→V1，iload=0→Iload，rret=0.05→Rret | 269 | v(x) V，v(gnd_loc) V，v(vin_local) V，I(R1) A | v_gnd V，v_local V | 无 |
| f02 | f02.asc | e=5→V1，ri=1→Ri，rl=100→RL | 271 | v(out) V，v(src) V，I(RL) A | v_open V，v_load V，i_load A | 无 |
| f03 | f03.asc | e=1.8→V1，r1=100000→R1，r2=100000→R2，rl=100000→RL | 271 | v(x) V，I(R1) A，I(R2) A，I(RL) A | v_open V，v_load V | 无 |
| f04 | f04.asc | e=5→V1，r=4700→R1/R2/R3，ileak=0→Ileak | 268 | v(a) V，v(b) V，I(R1) A，I(R2) A，I(Ileak) A | va_leak V，vb_leak V | 无 |
| f05 | f05.asc | rl=500→RL1/RL2/RL3 | 271 | v(v_orig) V，v(v_th) V，v(v_nor) V，I(RL1) A，I(Rn) A | v_port V，i_load A | 无 |
| f06 | f06.asc | rp=4700→Rp，ileak=0→Ileak，cbus=1e-10→Cbus | 332 | v(x) V，I(Rp) A，I(Cbus) A | v_5us V，i_hold A | 无 |
| f07 | f07.asc | c2=5e-8→C2，r=100→R1，l=0.05→L1 | 333 | v(c1) V，v(c2) V，v(ul) V，I(R1) A，I(L1) A | v_final V，il_1tau A | 无 |
| f08 | f08.asc | u0=0→C1，uinf=0→Vinf/.meas，r=4700→R1/.tran/.meas，c=8e-8→C1/.tran/.meas | 518 | v(u) V，v(src) V，I(C1) A | u_1tau V，t_th s | 无 |
| ltspice-rc | ltspice-rc.asc | 固定 | 326 | v(in) V，v(out) V，I(R1) A | 无 | 无 |
| ltspice-rlc-step | ltspice-rlc-step.asc | 固定 | 326 | v(in) V，v(out) V，I(L1) A | 无 | 无 |
| ltspice-dual-rc | ltspice-dual-rc.asc | a=-1→Cleft，b=-1→Cright | 1018 | v(a) V，v(b) V，I(Rlink) A | 无 | 无 |

## 已确认的缺陷与复测

F08 默认值生成两条测量。当 u0 为 0.8 V、uinf 为 0 V 时，生成网表只有 u_1tau，原来仍要求 t_th 导致完整结果被拒收。修正后以该组参数经内置提供方复跑，收到 518 点，LOG 的 u_1tau 为 0.294304280245 V，没有生成虚构的过门限时刻。

## 历史路径及边界

- [研习台](../app/public/circuit-bench-tool.js) 在 LTspice 标记分支先返回 [结果状态](../app/public/lt-circuit-state.js)。未标记的旧板仍可经 [历史模型](../app/public/circuit-model.js) 读取 01–12 和三种 PLC 旧定义。旧 12 的振荡或分频教学目标待补，当前 12.asc 只覆盖石英晶体交流扫频。
- [双节点 RC](../app/public/rc-tool.js) 仅在旧板未标记时调用 rcState。带标记但没有匹配记录时拒绝读数。06、11 无记录时实测状态为 missing，电压和序列均为空。
- [外部提供方](../app/external-providers.mjs) 不登记 rc-live、rlc-live。[历史来源显示](../app/public/external-ui.js) 标记其为历史数值源。实测禁用 LTspice 时三种 RC/RLC 来源均返回 LTSPICE_NOT_AVAILABLE，破坏 ASC 哈希时均返回 LTSPICE_TEMPLATE，均无样点输出。
- 证据在项目外 `D:\Projects\outputs\.tmp-mb\gpt1222`。各案例子目录中 default.net、default.raw、default.log 为本轮默认输出，change_*.net 为换参网表。除单列复测和浏览器用例外，换参只比对网表，未逐组仿真。
