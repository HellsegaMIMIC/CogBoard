// Archived 1.4.1 exercise preset. New empty objects do not instantiate it.
export function teachingGraph() {
  const node=(id,title,kind,quantifier,conditions,conclusion,source,explain,object,status='预印本陈述 · 未独立复证')=>
    ({id,title,kind,quantifier,conditions,conclusion,source,explain,object,status});
  const nodes=[
    node('base','共享指标的成本','definition','每个独立指标各算一次','固定有限非空平面点集 S，Y 是共享指标乘积',
      'w(Y) = Σ Δ(I) log₂ d','main.tex L175–188','单点的半周长为 0，线段取长度。只对共享指标直接计价，不给一般 Z 赋这个值。','ATG-05','定义'),
    node('planar','两种误差的平面估计','theorem','每个满足条件的分解','Y=Z+G+L，2ᵇZ 为整数，G∈2ᑫℤ，b≥0、q≥1 均为整数，t = α+β < 1',
      '(1−t)(𝒫(Y)−𝒫(Z)) ≤ t·diam(S)·log₂D + Δ(S)·log₂3','thm:geometric-cost · L234–268',
      '共享 Y 有 𝒫(Y)=w(Y)。α=log₂(1+3‖L‖/‖Y‖)，β=b/(b+q)。平面结果引用第三部分存在性，不由一刀的秩直接推出。','ATG-09'),
    node('vanish','误差按份消失','assumption','n → ∞','固定 Y 的 n 次幂，满足逐格分解条件',
      'bₙ/qₙ → 0 且 ‖Lₙ‖/‖Y‖ⁿ → 0','cor:no-saving · L279–284',
      '于是 α、β 均趋于 0，充分大时分母为正。不能靠有限表格证明这一点。','ATG-07','待核实的前提'),
    node('spectrum','每份谱下界','corollary','取 n 的下极限','Dₙ=Dⁿ，w(Y⊗ⁿ)=nw(Y)',
      'liminf 𝒫(Zₙ)/n ≥ w(Y)','cor:no-saving · L279–293',
      '将平面估计除以 n。含 t 的项因 t→0 而趋零，常数项被 n 摊薄。此步不需要限制求和项数。','ATG-10'),
    node('sum','分块直和给出上界','lemma','对每个兼容泛函，界与泛函无关','Zₙ 是 mₙ 项线乘积分别在各点做局部线性映射后的和',
      '𝒫(Zₙ) ≤ 最大单项线成本 + Δ(S) log₂mₙ','cor:no-saving · L294–301',
      '先分块，再在各点把各块映到共同输出。限制单调性和取对数前的可加性给出逐泛函上界，统一上界可取上确界；单点情形单独平凡。','ATG-10'),
    node('terms','求和项数次指数','assumption','n → ∞','mₙ 为正整数','log₂mₙ = o(n)','cor:no-saving · L285–287',
      '删除这一条，谱下界仍在，但除以 n 后的项数损失不一定消失。','ATG-07','待核实的前提'),
    node('max','至少有一项不能省','corollary','对每个充分大的 n，至少存在一项；它可以随 n 改变',
      '谱下界、直和上界和次指数项数假设同时有效','最大单项线成本 ≥ n w(Y) − o(n)','cor:no-saving · L279–302',
      '并未说每一项都贵，也没有给出精确有限最优值或可达构造。','ATG-10'),
    node('rank','固定切分的秩估计','theorem','任取一个非平凡切分','逐格分解，实相对误差 ε < 1',
      'R ≥ (1−ε²)r·(q−log₂(1+ε/√(1−ε²)))/(q+b)','thm:robust-cut-rank · L458–473',
      '整除给非零子式下界；实范数给上界。这与平面估计是两条不同的路径。','ATG-11'),
    node('experiment','一个可动的分解','example','一个例子','可自行更换各格','仅用于检查条件，不确认一般命题','白板 T8',
      '试将 256 改成 255；再恢复并把 1/4 改成 1/2。观察两种失败分别发生在哪里。','ATG-09','例证，非证明')
  ];
  const edges=[['base','planar'],['planar','spectrum'],['vanish','spectrum'],['spectrum','max'],
    ['sum','max'],['terms','max'],['base','rank'],['rank','planar','read'],['experiment','planar','example']]
    .map(([from,to,kind='logic'])=>({from,to,kind}));
  return {nodes,edges,removed:[],focus:'max',collapsed:[]};
}
