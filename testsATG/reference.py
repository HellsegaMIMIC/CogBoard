"""Independent numerical fixtures. With a path, check exported JSON."""
import json, math, sys
from itertools import product
from fractions import Fraction as F

triples = list(product(range(2), repeat=3))
M = [[1,2],[3,4]]
N = [[0,1],[1,0]]
eps = 0.25/math.sqrt(2)
t = math.log2(1+3*eps)+2/10
assert t < 1 < math.log2(1+6*eps)+2/10
def price(h,d):
    return (1+2*math.hypot(.5,h))/2*math.log2(d)
expected = dict(
    T1=[[int(i==j==k) for j,k in product(range(2),repeat=2)] for i in range(2)],
    T2=[''.join(map(str,r)) for r in triples if r[0]==r[2]],
    T3=[[sum(a*b for a,b in zip(row,col)) for col in zip(*N)] for row in M],
    T4=[price(math.sqrt(3)/2,d) for d in [2,4]]+[price(0,4)],
    T5=[''.join(map(str,r)) for r in triples if 1-r[0]==r[1]==r[2]],
    T6=[math.log2(F(v).numerator)-math.log2(F(v).denominator) for v in [8,F(1,8)]],
    T7=[math.log2(16**2)/16,math.log2(2**16)/16],
    T8=dict(z00=float(1-256-F(1,4)),epsilon=eps,lower=1-(2*t+math.log2(3))/(1-t)))
def check(a,b,path):
    if isinstance(a,dict):
        if type(b)!=dict or a.keys()!=b.keys(): raise ValueError(path)
        for k in a: check(a[k],b[k],path+'.'+k)
    elif isinstance(a,list):
        if type(b)!=list or len(a)!=len(b): raise ValueError(path)
        for i,v in enumerate(a): check(v,b[i],path+str(i))
    elif isinstance(a,str):
        if a!=b: raise ValueError(path)
    elif type(b) not in (int,float) or not math.isclose(a,b,abs_tol=1e-9,rel_tol=1e-9):
        raise ValueError((path,a,b))
if len(sys.argv)==1:
    print(json.dumps(expected,indent=2))
else:
    with open(sys.argv[1],encoding='utf-8-sig') as f: check(expected,json.load(f),'root')
    print('Numerical subset passed')
