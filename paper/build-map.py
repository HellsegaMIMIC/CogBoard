"""Build both file:// and loopback versions of the supplementary article map."""
from pathlib import Path
from html import escape
import re

HERE = Path(__file__).resolve().parent
APP = HERE.parent / 'app/public/courses/atg'
NOTES = (HERE.parent / 'PAPER-SOURCES.md').read_text(encoding='utf-8')
PAGES = [1,6,7,9,12,18,22,26,34,38,50,53,57,65,69,75,85,92,97]
SECTIONS = [
    '共享一份选择究竟要花多少？',
    '一刀看秩，容许两种误差', '谱点与距离', '共享指标的几何价格',
    '模比较与存在性目标', '高精度下界', '用边界通量恢复信息', '从高精度回到双误差',
    '维数归纳与加速', '压缩复制网络的内部线', '归约到精确置换', '局部距离检测',
    '用短调用处理置换', '在原轨道上迭代压缩', '恢复恒等，导出矛盾',
    '不同位置间的近似限制', '矩阵乘积的证书',
    '阿贝尔码的高斯切分', '带评分的外幂'
]
EXTRA = {
    1: '定义共享指标和成本，给出定理 1.1、推论 1.2。这里提出主问题，第 74 页才把证明的几股线收拢。',
    18:'特例：高斯切分可以求出阿贝尔码张量的谱值。这里的公式不是对任意张量或任意相加方式都成立。',
    19:'扩展：如何把分配给外幂基的评分转换成谱值？这里给出期望公式和有限长度误差。'
}
COLS = [
    ('I','先定一把尺','区分切分秩与平面成本。',range(2,5)),
    ('II','在条件下估计','先假设存在 k 维模谱平坦空间。',range(5,9)),
    ('III','补上存在性','若缺下一维，已有的下界会被推翻。',range(9,16)),
    ('IV','把下界用到数域','此处是应用，不是定理 1.1 的前提。',range(16,18))
]
def a(page, text, cls=''):
    return f'<a class="{cls}" href="paper.pdf#page={page}" target="_blank" rel="noopener" title="在新窗口打开原文第 {page} 页">{text}</a>'


def entry(i):
    label = '§'+str(i) if i<=17 else '附'+('A' if i==18 else 'B')
    detail = EXTRA[i] if i in EXTRA else re.search(r'^- §'+str(i)+r'（第 \d+ 页，L\d+）。(.+)$',NOTES,re.M)[1]
    p = PAGES[i-1]
    return f'<div class="entry"><details><summary><b>{label}</b><span>{SECTIONS[i-1]}</span></summary><p>{escape(detail)}</p></details>{a(p,"p."+str(p),"pg")}</div>'


def column(n):
    roman,title,sub,nums=COLS[n]
    middle = ''.join(entry(i) for i in nums)
    end = ('<aside><strong>另一路</strong> '+a(6,'2.1 切分秩')+' → '+a(81,'16.5')+
           '<br>只量一刀并不能推出平面估计。</aside>',
           '<aside><strong>读到 §8 再分流</strong><br>'+a(33,'§8.4')+' 供 1.1 和后面的取迹使用。<br>'+
           a(33,'推论 8.5')+' 供 §15 反证时使用。</aside>',
           '', '<h3>附录 · 拓展阅读</h3>'+entry(18)+entry(19))[n]
    return f'<section><h2><b>{roman}</b>{title}</h2><small>{sub}</small>{middle}{end}</section>'


def build():
    css = (HERE / 'map.css').read_text(encoding='utf-8')
    return f'''<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>第 74 页为何重要？ · 算术张量几何原文路标</title>
<style>{css}</style></head>
<body><main>
<header><div class="eyebrow">MathBoard &nbsp; / &nbsp; 原文路标 &nbsp; · &nbsp; Arithmetic tensor geometry &nbsp; / &nbsp; 预印本</div>
<nav>{a(1,'§1 · 引言')}{a(5,'目录 · 5')}{a(103,'文献 · 103')}</nav></header>
<h1>共享同一份选择，能靠便宜的两两连线近似吗？</h1>
<p class="intro">沿箭头读：先问“近似目标至少要多少成本”，再问“这些项合起来最多能提供多少”。用两条不等式夹住同一个量，就知道为什么结论是“至少一项”。</p>
<div class="diagram" aria-label="主要推理路径，点击各块可定位相应原文">
 <div class="stack">
 <div class="pair">{a(8,'<b>3.1</b>扩张')}{a(10,'<b>4.2</b>计价')}</div>
 {a(16,'<b>5.8</b>存在模谱平面')}
 {a(33,'<b>§8.4</b>取迹用的估计')}
 </div>
 <div class="join" aria-hidden="true"></div>
 <div class="hub">{a(2,'<b>定理 1.1</b>平面谱下界','main')}
 {a(74,'三路汇合 · 证明 p.74','proof')}</div>
 <div class="line" aria-hidden="true"></div>
 <div class="stack wide">
 {a(3,'<b>张量幂，除以 n</b><br>误差比例趋零 ⇒ 每份谱值的下极限 ≥ w(Y)')}
 {a(3,'<b>另用直和与局部映射</b><br>谱值 ≤ 最大单项成本 + Δ(S) log₂ mₙ')}
 </div>
 <div class="join" aria-hidden="true"></div>
 {a(3,'<b>推论 1.2</b>项数为次指数时<br>至少有一项成本<br><span>≥ n w(Y) − o(n)</span>','conclusion')}
</div>
<p class="why">固定平面点集和共享指标乘积 Y。谱值指 𝒫(Zₙ)；假定逐格分解与两道格点条件成立，bₙ/qₙ 和相对误差都趋零。最后还要 mₙ 个合法线乘积限制项满足 log₂ mₙ=o(n)。<strong>没有这条，只剩上方两界，不能把项数代价抹去。</strong></p>
<div class="where"><strong>按原文查找</strong><span>下面按章序排列，不是证明顺序。选标题看问题与去向，选页码打开原文。</span></div>
<div class="parts">{''.join(column(n) for n in range(4))}</div>
<details class="deeper"><summary><b>为什么没有循环论证？</b> 5.8 在前面提出，到最后才证明。</summary>
<p>§5 的命题 5.7 给一维。假定已经有 k 维，§6–8 给出这一维的双误差界及推论 8.5。若没有下一维，§9–15 就能把成本降到与这一维的 8.5 冲突：上界 2E−δE/2，下界 2E−O(log h)，其中 δ&gt;0、E=2^(h+o(h))。所以不能缺下一维。最后取 k=2，才把存在性用于平面定理。{a(74,'看反证收尾 · p.74')}</p>
<p>以上省略了中间引理，未独立认证外部文献。要在白板上试着拿掉条件，回到第 10 课的证明依赖图，暂移除“求和项数次指数”，检查谁失去了依据。</p></details>
<footer><span>OpenAI · 2026-12-11 版 · 文稿署期 12 月 9 日 · 教学解读，不是论文复证</span><span>若浏览器只下载 PDF，请按标注的页码打开。关闭本页返回白板。</span></footer>
</main></body></html>
'''


if __name__ == '__main__':
    for out in (HERE/'map.html',APP/'paper-map.html'):
        out.write_bytes(build().encode('utf-8'))

