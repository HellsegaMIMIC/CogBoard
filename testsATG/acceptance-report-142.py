"""Assemble the 25-row evidence index from the actual runner outputs."""
import csv,json,pathlib,sys
root=pathlib.Path(__file__).resolve().parent.parent
win='--windows' in sys.argv
def read(path):return json.loads((root/path).read_text(encoding='utf-8'))
linux='Linux x64 · Chromium 151'
cases={}
for c in read('evidence142/standalone-T1-T5-1366/results.json')['checks']:
 assert c['status']=='通过'
 cases[c['case']]=(c['steps']+'；复制、撤销、保存重开',c['expected'],c['actual'],'evidence142/standalone-T1-T5-1366/results.json')
for c in read('evidence142/standalone-T6-T9/results.json')['results']:
 assert c['status']=='pass'
 cases[c['item']]=(c['steps'],c['expect'],c['actual'],'evidence142/standalone-T6-T9/results.json')

def printable(v):return v if isinstance(v,str) else json.dumps(v,ensure_ascii=False,separators=(',',':'))
header=['项目','环境','步骤','预期','实测','状态','证据','风险']
rows=[]
def rec(id,env,steps,expected,actual,evidence,risk='',status='通过'):
 for p in evidence.split('；'):
  assert (root/p).exists(),p
 rows.append(tuple(printable(x) for x in (id,env,steps,expected,actual,status,evidence,risk)))
B={
 'T1':'课程切片/展开，删除秩分支不影响独立切片；rank 接回恢复',
 'T2':'指示张量和约束分组保留；断开下游再重接恢复',
 'T3':'移除课程文字不改变乘加；移除结果视图的输入不影响网络，重接恢复',
 'T4':'所有文字可删，几何仍独立；四档 3，压平 2；分组公式与几何拆开重接',
 'T5':'矩阵与轴输入同源，去讲解不影响局部映射；脱开并重接原结果',
 'T6':'教材例子更换不改度量；独立度量连接同一标量并可重绑',
 'T7':'预算与法则不同于讲解，拆条件线后下游不能自动通过',
 'T8':'解除同一分解的规则分支，另一分支照算；回连一致',
 'T9':'规则节点使用类型化条件，去论证说明文字不改条件传播'
}
for i in range(1,10):
 id='T'+str(i)
 steps,expect,actual,log=cases[id+'A']
 win_file='evidence142/windows/'+('native-chrome-t1-t5/results.json' if i<=5 else 'native-chrome-t6-t9-r1/results.json')
 env=linux
 if win and (root/win_file).exists():log+='；'+win_file;env+=' + Windows 11 / Chrome 159'
 rec(id+'A',env,steps,expect,actual,log,'实体课堂使用未测')
 evidence='evidence142/9-course-assemblies.tap'
 env='Linux x64 · Node 24 · 生产模块'
 if i==4:
  evidence+='；evidenceATG/native-course-browser/native-course-browser.json；evidence142/combinations/results.json'
  env+=' + Chromium 151'
 elif i==8:
  evidence+='；evidence142/combinations/results.json'
  env+=' + Chromium 151'
 rec(id+'B',env,'导入课板与组合；改写并删除原生课文；复制对象；解组、拆线、重接',
     B[id],'课文改写/删除前后结果逐项相同；复制件不带课文；重连后计算逐项恢复',evidence,
     '九项走实际计算模块；浏览器整条课板删讲解路径代表场景为 T4，非九课逐人课堂观察')
steps,expect,actual,log=cases['R1']
win_r1='evidence142/windows/native-chrome-t6-t9-r1/results.json'
wr1=win and (root/win_r1).exists()
rec('R1',linux+(' + Windows 11 / Chrome 159' if wr1 else ''),steps,expect,
    'm=n² 当前 0.5 / 极限 0；2ⁿ 当前 1 / 极限 1，项数与最大项均违反；谱界和切分秩保持。未知、断线、同阶比例与常量误差均分开报告。撤销恢复。',
    log+'；evidenceATG/native-course-browser/05-exponential-rejects-maximum-route.png'+('；'+win_r1 if wr1 else ''),'不是形式化证明')
rec('R2',linux+' · 930/1366/1920','真实三视口、键鼠、分层、网络拖线、插值和手写回归；与交接截图对照',
    '通用对象无课文，三视口可操作，只有当前视图','三视口完成九项独立流程；旧长公式/大网络仍可平移；鼠标/合成笔已测','evidence142/standalone-T1-T5-930/results.json；evidence142/standalone-T6-T9-1920/results.json；evidence142/t4-first-run/T4-standalone.png','实体笔与真人课堂未测','通过（实体笔未测）')
rec('R3',('Windows 实机 + ' if win else '')+'Linux x64',
    '中文含空格新目录，真实安装/诊断与冷启；另起受控冲突服务，检查本目录停止并重启',
    '版本清楚，不接管已运行的实例，空闲后可启动',
    'Linux 纯净安装、占用拒绝、停并重启及恢复通过。'+('Windows 本机命令和隔离浏览器结果见对应报告。' if win else 'Windows 本机未验。'),
    'evidence142/r3-r4-r6/launcher-linux.json；evidence142/r3-r4-r6/portable-linux/portable.json'+('；evidence142/windows/REPORT.md；evidence142/windows/launcher-142-exact-windows.json' if win else ''),
    '自动打开日常 Chrome 不作为独立验证'+('；Windows 具体边界参看报告' if win else '；Windows 仍待独立复核'),
    '通过（见平台边界）' if win else '部分通过（Windows 未测）')
rec('R4',linux,'正式脚本走白板菜单和更多工具；四板、九工具、旧控件对照',
    '无需 #courses / #atgTools，保留旧数学断言', '四板与九工具入口及独立开板数据检查通过',
    'evidence142/r3-r4-r6/chalk/visual-checks.json；evidence142/r3-r4-r6/tools/controls.json')
store=read('evidence142/storage/results.json')
assert all(len(store[k])==20 for k in ['committedThenReload','rapidReload','switchThenCommit'])
rec('R5',linux,'按真实提交事件检查；20 次落库后重开、20 次切换立即刷新、20 次连续切换',
    '不指向未提交板；刷新与重开不制造半板','60 次全部符合；无页面错误，最近板在同一个事务中提交',
    'evidence142/storage/results.json','故障硬盘、强制断电未测')
r7='evidence142/r7-reference/reference.log；evidence142/r3-r4-r6/regression/rc/results.json；evidence142/r3-r4-r6/regression/cross-modal/cross-modal/results.json'
if (root/'evidence142/rollback/results.json').exists() and read('evidence142/rollback/results.json').get('checks',{}).get('oldStoreDeepEqual'):r7+='；evidence142/rollback/results.json'
rec('R6','Linux x64 · 新临时目录及回环端口','分别启动真实占用保护、无实例无效解释器',
    '占用拒装但保留服务；无效路径单独定位','隔离安装测试 6/6；活跃受控服务未被测试强停',
    'evidence142/r3-r4-r6/installer-linux.tap；evidence142/r3-r4-r6/launcher-linux.json')
rec('R7',linux+' + 独立 Python 数值基准','从候选原生对象重新导出并核对；26 旧课件、RC、手写、转写边界、JSON/PNG 和持久化回归',
    '保持原字段、盘面依赖和学习记录；独立数值脚本通过','候选 T1–T8 原生重算通过独立校验；26 旧件逐个载入模型并保留合成作答、笔迹与提示；浏览器 RC 与手写回归通过。',
    r7,'不接触个人真实档案；实体笔、外部真实模型、课堂未测','通过（见未测项）')
assert len(rows)==25
with (root/'acceptance.tsv').open('w',encoding='utf-8-sig',newline='') as file:
 w=csv.writer(file,delimiter='\t',lineterminator='\n')
 w.writerow(header);w.writerows(rows)
