"""MathBoard's local, single-request computation worker.

The input language is a fixed mathematical subset, not Python. Its validated
syntax tree is bound only to explicitly selected library operations. There
is no user code execution, file lookup, network access or implicit fallback.
"""
import ast
import importlib.metadata
import json
import keyword
import math
import operator
import re
import sys
import warnings

def configure_limits(cpu_seconds=15, cpu_hard_seconds=16):
    """Per-process address space and stage CPU ceilings where available."""
    try:
        import resource
        soft, hard = resource.getrlimit(resource.RLIMIT_CPU)
        hard_limit = min(cpu_hard_seconds, hard) if hard >= 0 else cpu_hard_seconds
        resource.setrlimit(resource.RLIMIT_CPU, (min(cpu_seconds, hard_limit), hard_limit))
        _, hard = resource.getrlimit(resource.RLIMIT_AS)
        bound = 4 * 1024**3
        resource.setrlimit(resource.RLIMIT_AS, (min(bound, hard) if hard >= 0 else bound, hard))
    except (ImportError, AttributeError, OSError, ValueError):
        pass  # Windows: parent enforces wall clock, payload size, and concurrency.


if __name__ == "__main__":
    configure_limits()


PACKAGES = {"NumPy": "numpy", "SymPy": "sympy", "SciPy": "scipy", "PyTorch": "torch"}
ENGINE = {"exact": "SymPy", "differentiate": "SymPy", "symbolicDet": "SymPy",
          "solve": "NumPy", "leastSquares": "NumPy", "integrate": "SciPy", "gradient": "PyTorch", "nnRun": "PyTorch"}
ALLOWED = {
    "exact": {"source", "variables", "point"},
    "differentiate": {"source", "variable", "variables", "point"},
    "symbolicDet": {"rows", "variables", "point"},
    "solve": {"rows", "rhs"}, "leastSquares": {"rows", "rhs"},
    "integrate": {"source", "variable", "lower", "upper"},
    "gradient": {"source", "variables", "point"},
    "nnRun": {"network", "dataset", "settings", "checkpoint", "steps", "sampleIndex"},
}
NUM = re.compile(r"(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
NAME = re.compile(r"[a-zA-Z][a-zA-Z_0-9]{0,31}")
TOKEN = re.compile(r"\s+|" + NUM.pattern + r"|[a-zA-Z][a-zA-Z0-9_]*|\*\*|[()+*/^\-]")
UNARY = {"sin", "cos", "tan", "asin", "acos", "atan", "sqrt", "ln", "log", "exp", "abs", "sign"}
RESERVED = UNARY | {"pi", "e", "prototype", "constructor", "True", "False", "None"}
TRANSLATION = str.maketrans({"π": " pi ", "−": "-", "×": "*", "·": "*", "÷": "/"})
OPS = (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow)
MAX_IN = 65536


class Fault(Exception):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


def check(ok, code="INVALID_INPUT", message="输入格式不正确。"):
    if not ok:
        raise Fault(code, message)


def package_version(name):
    try:
        return importlib.metadata.version(name)
    except importlib.metadata.PackageNotFoundError:
        return None


def status():
    versions = {eng: package_version(package) for eng, package in PACKAGES.items()}
    missing = [e for e, v in versions.items() if not v and e != "PyTorch"]
    result = {"ok": not missing, "python": sys.version.split()[0], "engines": versions}
    if missing:
        result["error"] = {"code": "MISSING_DEPENDENCY", "message": "缺少核心依赖：" + "、".join(missing)}
    return result


def valid_name(name):
    check(isinstance(name, str) and NAME.fullmatch(name) and name not in RESERVED
          and not keyword.iskeyword(name), "SYMBOL", "变量名须以英文字母开头，不能使用函数名、常量或保留字。")
    return name


def number(value):
    check(type(value) in (int, float) and math.isfinite(value), "NON_FINITE", "请输入有限的实数。")
    return float(value)


def typed(inputs, key, *types, default=None):
    if key not in inputs and default is not None:
        return default
    box = inputs.get(key)
    check(isinstance(box, dict) and "value" in box and box.get("type") in types,
          "TYPE", f"输入 {key} 需要标注类型：{' / '.join(types)}。")
    return box["value"]


def vector(inputs, key, *, names=False):
    values = typed(inputs, key, "vector")
    check(isinstance(values, list) and 1 <= len(values) <= 20, "DIMENSION", "向量需要 1 到 20 个分量。")
    if key == "rhs":
        check(inputs[key].get("orientation", "column") == "column", "DIMENSION", "方程组右端需要列向量，请先转置。")
    if names:
        names = [valid_name(name) for name in values]
        check(len(set(names)) == len(names), "SYMBOL", "变量名不能重复。")
        return names
    return [number(v) for v in values]


def matrix(inputs, limit=20, square=False):
    rows = typed(inputs, "rows", "matrix")
    check(isinstance(rows, list) and 1 <= len(rows) <= limit and isinstance(rows[0], list)
          and 1 <= len(rows[0]) <= limit and all(isinstance(row, list) and len(row) == len(rows[0]) for row in rows),
          "DIMENSION", f"矩阵各行须等长，行列数须在 1 到 {limit} 之间。")
    if square:
        check(len(rows) == len(rows[0]), "DIMENSION", "此操作要求方阵。")
    return rows


def expression(source, max_chars=512):
    """Lexical allowlist before parsing; no Python strings, attributes, arrays, statements or dispatch."""
    check(isinstance(source, str) and 1 <= len(source) <= max_chars, "INPUT_LIMIT",
          f"表达式须为 1 到 {max_chars} 个字符的文本。")
    text = source.translate(TRANSLATION)
    pieces, pos, prev = [], 0, ""
    while pos < len(text):
        token = TOKEN.match(text, pos)
        check(token, "SYNTAX", "只接受数学符号、变量、括号与支持的实函数。")
        pos = token.end()
        word = token.group()
        if word.isspace():
            continue
        if NUM.fullmatch(word):
            kind = "number"
            mantissa, _, exp = word.lower().partition("e")
            check(len(mantissa) <= 80 and len(exp) <= 5 and abs(int(exp or "0")) <= 300,
                  "INPUT_LIMIT", "数值位数过多或科学记数法指数超出限制。")
        elif word[0].isalpha():
            kind = "name"
            if word not in UNARY | {"pi", "e"}:
                valid_name(word)
        else:
            kind = word
        if prev in {"number", ")", "name"} and kind in {"number", "name", "("}:
            if prev == "name" and kind == "(" and pieces[-1] not in {"pi", "e"}:
                check(pieces[-1] in UNARY, "FUNCTION", "未知函数。变量乘括号请显式写 *。")
            else:
                check(not (prev == "number" and kind == "number"), "SYNTAX", "两个数字之间需要运算符。")
                pieces.append("*")
        pieces.append("**" if word == "^" else word)
        prev = kind
    # Spaces keep adjacent operator tokens from being merged by the Python parser.
    normal = " ".join(pieces)
    check(0 < len(pieces) <= 256, "INPUT_LIMIT", "表达式为空或符号过多。")
    try:
        root = ast.parse(normal, mode="eval").body
    except (SyntaxError, ValueError, RecursionError) as exc:
        raise Fault("SYNTAX", "表达式格式错误，请检查括号和运算符。") from exc
    check(sum(1 for _ in ast.walk(root)) <= 224, "INPUT_LIMIT", "表达式过于复杂。")

    def validate(node, depth=0):
        check(depth < 36, "INPUT_LIMIT", "表达式嵌套过深。")
        if isinstance(node, ast.Constant):
            lexeme = ast.get_source_segment(normal, node)
            check(type(node.value) in (int, float) and lexeme and NUM.fullmatch(lexeme),
                  "SYNTAX", "只允许十进制数字。")
            node.decimal = lexeme  # keep decimal digits, never derive exact constants from binary floats
        elif isinstance(node, ast.Name):
            if node.id not in {"pi", "e"}:
                valid_name(node.id)
        elif isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            validate(node.operand, depth + 1)
        elif isinstance(node, ast.BinOp) and isinstance(node.op, OPS):
            validate(node.left, depth + 1)
            validate(node.right, depth + 1)
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in UNARY:
            check(len(node.args) == 1 and not node.keywords, "FUNCTION", "此函数需要一个实数参数。")
            validate(node.args[0], depth + 1)
        else:
            raise Fault("SYNTAX", "表达式包含不允许的结构。")
    validate(root)
    return root


def bind(node, *, literal, symbol, unary, binary, guard=None):
    """Translate only the validated grammar to library primitives, not to executable source."""
    def visit(n):
        if isinstance(n, ast.Constant):
            value = literal(n.decimal)
        elif isinstance(n, ast.Name):
            value = symbol(n.id)
        elif isinstance(n, ast.UnaryOp):
            value = unary["-" if isinstance(n.op, ast.USub) else "+"](visit(n.operand))
        elif isinstance(n, ast.Call):
            value = unary[n.func.id](visit(n.args[0]))
        else:
            value = binary[type(n.op)](visit(n.left), visit(n.right))
        if guard is not None:
            guard(value)
        return value
    return visit(node)


def real_guard(expr, sp):
    check(expr.is_finite is not False and expr.is_real is not False and not expr.has(sp.zoo, sp.nan, sp.oo, -sp.oo),
          "DOMAIN", "结果不在有限实数域内，请检查除数、根号和函数定义域。")
    if expr.is_Rational:
        check(max(abs(int(expr.p)).bit_length(), int(expr.q).bit_length()) <= 8192,
              "OUTPUT_LIMIT", "精确分数过长，请减小数值或指数。")


def sympy_binding(sp, tree, at=None, plan=None):
    """Bind the original tree while recording constraints *before* evaluation.

    A simplified SymPy expression may no longer encode the input's real domain.
    The plan records the arguments of each partial or nonsmooth primitive, not
    the atoms of the finished expression or a fixed list of exceptional points.
    """
    def record(kind, *args):
        if plan is not None:
            plan.append((kind, args))

    def power(x, y):
        if y.is_number:
            check(y.is_finite is True and y.is_real is True and (abs(y) <= 1024) is not sp.false,
                  "INPUT_LIMIT", "常数幂指数绝对值不能超过 1024。")
            if x.is_Rational and y.is_Integer:
                check(max(abs(int(x.p)).bit_length(), int(x.q).bit_length()) * abs(int(y)) <= 16384,
                      "OUTPUT_LIMIT", "精确幂结果过大。")
        record("power", x, y)
        return sp.Pow(x, y)

    def name(k):
        if k == "pi": return sp.pi
        if k == "e": return sp.E
        return at[k] if at and k in at else sp.Symbol(k, real=True)

    def guarded(fn, kind, *args):
        record(kind, *args)
        return fn(*args)

    unary = {
        "+": operator.pos, "-": operator.neg,
        "abs": lambda t: guarded(sp.Abs, "abs", t),
        "sign": lambda t: guarded(sp.sign, "sign", t),
        "sqrt": lambda t: power(t, sp.S.Half),
        "ln": lambda t: guarded(sp.log, "positive", t),
        "log": lambda t: guarded(lambda x: sp.log(x, 10), "positive", t),
        "exp": sp.exp, "sin": sp.sin, "cos": sp.cos, "atan": sp.atan,
        "tan": lambda t: guarded(lambda _: sp.tan(t), "nonzero", sp.cos(t)),
        "asin": lambda t: guarded(sp.asin, "unit", t),
        "acos": lambda t: guarded(sp.acos, "unit", t),
    }
    binary = {ast.Add: sp.Add, ast.Sub: operator.sub, ast.Mult: sp.Mul,
              ast.Div: lambda x, y: guarded(lambda _: x/y, "nonzero", y), ast.Pow: power}
    return bind(tree, literal=sp.Rational, symbol=name, unary=unary, binary=binary,
                guard=lambda v: real_guard(v, sp))


def tri_or(*options):
    if any(o is True for o in options):
        return True
    return False if all(o is False for o in options) else None


def tri_and(*options):
    if any(o is False for o in options):
        return False
    return True if all(o is True for o in options) else None


def is_sign(expr, allowed, sp, side=None):
    """True/False/None; optional eventual sign at a *punctured* one-sided neighborhood."""
    props = {(-1,): "is_negative", (0,): "is_zero", (1,): "is_positive",
             (-1, 0): "is_nonpositive", (-1, 1): "is_nonzero", (0, 1): "is_nonnegative"}
    answer = getattr(expr, props[allowed])
    if answer is not None or side is None:
        return answer
    if expr.free_symbols - {side}:
        return None
    try:
        fate = sp.limit(sp.sign(expr), side, 0, dir="+")
    except (ArithmeticError, TypeError, ValueError, NotImplementedError):
        return None
    return int(fate) in allowed if fate in (sp.S.NegativeOne, sp.S.Zero, sp.S.One) else None


def domain_entry(entry, sp, side=None):
    kind, args = entry
    x = args[0]
    sign = lambda arg, allowed: is_sign(arg, allowed, sp, side)
    if kind in ("abs", "sign"):
        return True  # both functions have a value at zero
    if kind == "positive":
        return sign(x, (1,))
    if kind == "nonzero":
        return sign(x, (-1, 1))
    if kind == "unit":
        return tri_and(sign(1-x, (0, 1)), sign(1+x, (0, 1)))
    y = args[1]
    # Principal real powers. Retain the existing integer-exponent convention
    # x**0 == 1 (even for a supplied zero base) rather than treating 0 as a hole.
    n = y.is_integer
    a = sign(x, (1,))
    b = sign(x, (0,))
    if n is True:
        return tri_or(sign(y, (0, 1)), sign(x, (-1, 1)))
    if a is True:
        return True
    if b is True:
        return sign(y, (1,))
    if n is False:
        return tri_or(a, tri_and(sign(x, (0, 1)), sign(y, (1,))))
    if side is not None and sign(x, (-1,)) is True and y.has(side):
        # A nonconstant exponent need not stay integer on an open interval.
        # Do not assume integer-valuedness (or non-integrality) from samples.
        return None
    return tri_or(a, tri_and(b, sign(y, (1,))))


def transform_entry(entry, replace):
    kind, args = entry
    return kind, tuple(a.xreplace(replace) for a in args)


def smooth_entry(entry, focus, sp, at=None):
    """Sufficient (not necessary) certificate of ordinary local differentiability."""
    kind, args = entry
    if not any(arg.has(focus) for arg in args):
        return True
    _, now = transform_entry(entry, at or {})
    x = now[0]
    if kind in ("nonzero", "positive"):  # restrictions are strict; child checks are separate
        return domain_entry((kind, now), sp) is True
    if kind in ("abs", "sign"):
        return x.is_nonzero is True or args[0].is_zero is True
    if kind == "unit":
        return (1-x).is_positive is True and (1+x).is_positive is True
    y = now[1]
    # Integer powers of a smooth base remain smooth at zero only with a proven
    # nonnegative exponent *constant in the differentiation variable*.
    if y.is_integer is True and not args[1].has(focus):
        return domain_entry((kind, now), sp) is True
    return x.is_positive is True


def proof_error():
    raise Fault("DERIVATIVE_UNVERIFIED", "未能证明该点的双侧实数邻域或导数；不能将形式代入或数值探测当作结果。")


def bilateral_derivative(sp, source_tree, value_at, focus, substitutions, plan):
    """For a suspect point, prove the source domain on both sides, then compare
    limits of the original difference quotient. SymPy does all symbolic work.
    """
    p = substitutions[focus]
    h = sp.Dummy("mb_h", positive=True)
    slopes = []
    # Inspect the original source constraints separately from its simplified value.
    for direction in (-1, 1):
        local = {**substitutions, focus: p + direction*h}
        for raw in plan:
            verdict = domain_entry(transform_entry(raw, local), sp, side=h)
            if verdict is False:
                raise Fault("NONSMOOTH", "该点一侧没有原式的实数定义域，通常意义下的双侧导数不存在。")
            if verdict is None:
                proof_error()
        try:
            shifted = sympy_binding(sp, source_tree, at={key.name: val for key, val in local.items()})
            quotient = (shifted - value_at)/(direction*h)
            slope = sp.limit(quotient, h, 0, dir="+")
        except Fault as exc:
            if exc.code == "DOMAIN":
                proof_error()
            raise
        except (ArithmeticError, TypeError, ValueError, NotImplementedError):
            proof_error()
        if slope in (sp.oo, -sp.oo):
            raise Fault("NONSMOOTH", "该点有无穷的单侧斜率，没有有限的双侧导数。")
        if (slope.is_finite is not True or slope.is_real is not True
                or slope.has(h, sp.Limit, sp.AccumBounds, sp.zoo, sp.nan)):
            proof_error()
        slopes.append(slope)
    left, right = slopes
    if left == right:
        return left
    same = sp.simplify(left - right).is_zero
    if same is True:
        return left
    if same is False:
        raise Fault("NONSMOOTH", "原式左右两侧差商的极限不同，该点不可微。")
    proof_error()


def symbolic(op, inputs, precision):
    import sympy as sp
    trees, plan = [], []

    def original(text, limit=512):
        tree = expression(text, limit)
        trees.append(tree)
        return sympy_binding(sp, tree, plan=plan)

    if op == "symbolicDet":
        rows = matrix(inputs, limit=6, square=True)

        def cell(value):
            check(type(value) in (int, float, str), "TYPE", "符号矩阵单元应为数学表达式。")
            return original(str(value), 128)
        a = sp.Matrix([[cell(v) for v in row] for row in rows])
        value = a.det()
        method = "Matrix.det"
    else:
        source = typed(inputs, "source", "expression", "scalar")
        check(type(source) in (int, float, str), "TYPE", "表达式需要文字或数字。")
        value = original(str(source))
        method = "Rational / Add / Mul / Pow"

    substitutions = {}
    by_name = {}
    placed_values = []
    if "point" in inputs or "variables" in inputs:
        names, point = vector(inputs, "variables", names=True), typed(inputs, "point", "vector")
        check(isinstance(point, list) and len(point) == len(names), "DIMENSION", "代入点须与变量数量相同。")
        for name, item in zip(names, point):
            check(type(item) in (int, float, str), "TYPE", "代入点须为有限实数。")
            val = sympy_binding(sp, expression(str(item), 96))
            check(not val.free_symbols, "UNBOUND", "代入点不能有自由变量。")
            check(val.is_real is True and val.is_finite is True, "DOMAIN", "代入点须为可确认的有限实数。")
            substitutions[sp.Symbol(name, real=True)] = val
        by_name = {symbol.name: item for symbol, item in substitutions.items()}
        for tree in trees:
            placed_values.append(sympy_binding(sp, tree, at=by_name))

    checks = [domain_entry(transform_entry(entry, substitutions), sp) for entry in plan]
    check(False not in checks, "DOMAIN", "原式在指定位置超出实数定义域；化简不能消除原式的限制。")
    full_domain = all(verdict is True for verdict in checks)
    reusable = full_domain
    point_proof = None

    if op == "differentiate":
        name = valid_name(typed(inputs, "variable", "expression", "symbol", "string", default="x"))
        focus = sp.Symbol(name, real=True)
        params = {symbol: val for symbol, val in substitutions.items() if symbol != focus}
        local_plan = [transform_entry(entry, params) for entry in plan]
        smooth = full_domain and all(smooth_entry(entry, focus, sp, substitutions) for entry in local_plan)
        if smooth:
            # Differentiate with other parameters fixed, but never replace the
            # differentiation variable until after the analytic derivative.
            value = sp.diff(value.xreplace(params), focus)
            method = "diff"
            if substitutions:
                point_proof = "local-smoothness"
                value = value.xreplace(substitutions)
                method += " + xreplace"
        elif focus in substitutions:
            if not full_domain:
                proof_error()
            value = bilateral_derivative(sp, trees[0], placed_values[0], focus, substitutions, plan)
            reusable = True
            point_proof, method = "two-sided-limit", "limit((f(p+h)-f(p))/h, h→0±)"
        else:
            if substitutions or precision == "approx":
                proof_error()
            value = sp.diff(value, focus)
            method, reusable = "formal diff", False
    else:
        if substitutions:
            # Rebinding the source under substitutions preserves the source's
            # operation order, and e.g. prevents x/x from bypassing f(0).
            value = sp.Matrix(len(rows), len(rows), placed_values).det() if op == "symbolicDet" else placed_values[0]
            method += " + xreplace"

    real_guard(value, sp)
    free = sorted(str(x) for x in value.free_symbols)
    diagnostics = {"method": method, "symbols": free, "reusable": reusable}
    if point_proof:
        diagnostics["derivativeProof"] = point_proof
    if precision == "approx":
        check(not free, "UNBOUND", "仍有未代入的符号：" + "、".join(free) + "，请补全数值或使用精确模式。")
        check(reusable, "DOMAIN_UNVERIFIED", "原式定义域仍有未核验条件，不能输出数值；请补全代入点。")
        approx = number(float(sp.N(value, 17)))
        check(approx != 0 or value.is_zero is True, "PRECISION",
              "近似结果为零，但无法确认精确值为零（也可能超出浮点下限）；请使用精确模式。")
        return {"value": 0.0 if approx == 0 else approx, "type": "scalar", "shape": [1,1],
                "diagnostics": {**diagnostics, "digits": 17, "method": method + " + N"}}

    if op == "exact" and not substitutions and not reusable:
        # The original, validated expression is itself a lossless wire
        # representation for domain-sensitive exact expression nodes.
        # Retaining it allows old links through, without manufacturing holes.
        diagnostics.update(reusable=True, domainPreserved=True, method=method + " (original domain retained)",
                           warning="原式含定义域条件，保留原表达式，避免化简扩大定义域。")
        return {"value": str(source), "latex": None, "type": "expression", "shape": [1,1],
                "diagnostics": diagnostics}

    if not reusable:
        diagnostics["warning"] = (
            "仅显示形式结果：原式的定义域或可微条件未在所有点核验。"
            "请指定代入点核验；该结果不会传给下游。"
        )
    check(sp.count_ops(value) <= 2000, "OUTPUT_LIMIT", "符号结果过于复杂，请拆分计算。")
    from sympy.printing.str import StrPrinter

    class BoardPrinter(StrPrinter):
        def _print_Exp1(self, expr):
            return "e"  # never rewrite a user's distinct, uppercase symbol E

    txt = BoardPrinter().doprint(value).replace("**", "^")
    txt = re.sub(r"\blog\(", "ln(", txt)
    txt = re.sub(r"\bAbs\(", "abs(", txt)
    check(len(txt) <= 4096, "OUTPUT_LIMIT", "符号结果过长，无法作为白板对象显示。")
    try:
        expression(txt)
    except Fault:
        diagnostics.update(reusable=False, warning=diagnostics.get("warning",
                           "解析结果超出输入语法或长度限制；可查看，但不能整式直接作为下游输入。"))
    return {"value": txt, "latex": sp.latex(value, ln_notation=True),
            "type": "expression", "shape": [1,1], "diagnostics": diagnostics}


def numpy_system(op, inputs):
    import numpy as np
    a = np.array([[number(v) for v in row] for row in matrix(inputs, square=op == "solve")], dtype=np.float64)
    b = np.array(vector(inputs, "rhs"), dtype=np.float64)
    check(a.shape[0] == b.size, "DIMENSION", "方程个数与右端列向量长度不一致。")
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        try:
            if op == "solve":
                x = np.linalg.solve(a, b)
                rank = int(np.linalg.matrix_rank(a))
                check(rank == a.shape[1], "SINGULAR",
                      "矩阵奇异或在双精度下无法辨认满秩，无法可靠确定唯一解。可尝试最小二乘。")
                method = "numpy.linalg.solve"
            else:
                x, _, rank, _ = np.linalg.lstsq(a, b, rcond=None)
                rank = int(rank)
                method = "numpy.linalg.lstsq"
            condition = float(np.linalg.cond(a))
            residual = a @ x - b
            norm = float(np.linalg.norm(residual))
        except np.linalg.LinAlgError as exc:
            raise Fault("SINGULAR", "矩阵奇异或分解未收敛，无法确定唯一解。可尝试最小二乘。") from exc
    check(np.isfinite(x).all() and math.isfinite(norm), "NON_FINITE", "结果溢出，请调整数值尺度。")
    diag = {"method": method, "dtype": "float64", "rank": rank,
            "residual": residual.tolist(), "residualNorm": norm,
            "conditionNumber": condition if math.isfinite(condition) else None}
    if rank < a.shape[1]:
        diag["warning"] = "秩不足，返回最小二乘的最小范数解，非唯一解。"
    elif condition > 1e10:
        diag["warning"] = "矩阵病态，输入的微小误差可能使数值解大幅变化。"
    return {"value": x.tolist(), "type": "vector", "shape": [int(x.size), 1],
            "orientation": "column", "diagnostics": diag}


def numeric(tree, lib, constants, values, torch=False):
    """NumPy and torch share the same syntax adapter, including log10 vs ln."""
    def lookup(name):
        if name in constants:
            return constants[name]
        check(name in values, "UNBOUND", f"未给变量 {name} 提供数值。变量相乘请写 *。")
        return values[name]

    def scalar(s):
        x = number(float(s))
        return lib.tensor(x, dtype=lib.float64, device="cpu") if torch else lib.float64(x)

    def tangent(x):
        # Reject exact poles without erasing nearby, finite sample points.
        check(abs(math.remainder(float(x.detach() if torch else x), math.pi)) != math.pi / 2,
              "DOMAIN", "正切在给定点未定义。")
        return lib.tan(x)

    def nonsmooth(fn, x):
        if torch:
            check(float(x.detach()) != 0, "NONSMOOTH", "此点含不可微的绝对值或符号函数，无法可靠返回梯度。")
        return fn(x)

    unary = {"+": operator.pos, "-": lib.negative, "abs": lambda x: nonsmooth(lib.abs, x),
             "sign": lambda x: nonsmooth(lib.sign, x), "exp": lib.exp, "sqrt": lib.sqrt,
             "ln": lib.log, "log": lib.log10, "sin": lib.sin, "cos": lib.cos, "tan": tangent,
             "asin": lib.arcsin, "acos": lib.arccos, "atan": lib.arctan}
    binary = {ast.Add: lib.add, ast.Sub: lib.subtract, ast.Mult: lib.multiply,
              ast.Div: lib.divide, ast.Pow: lib.pow if torch else lib.power}

    def check_value(v):
        check(math.isfinite(float(v.detach() if torch else v)), "DOMAIN",
              "在所给点上未得到有限实数，请检查定义域。")

    return bind(tree, literal=scalar, symbol=lookup, unary=unary, binary=binary,
                guard=check_value)


def integrate(inputs):
    import numpy as np
    from scipy.integrate import IntegrationWarning, quad
    tree = expression(typed(inputs, "source", "expression"))
    name = valid_name(typed(inputs, "variable", "expression", "symbol", "string", default="x"))
    constants = {"pi": np.float64(np.pi), "e": np.float64(np.e)}

    def bound(side):
        v = typed(inputs, side, "scalar", "expression")
        if isinstance(v, str):
            v = float(numeric(expression(v, 96), np, constants, {}))
        return number(v)

    def integrand(x):
        return float(numeric(tree, np, constants, {name: np.float64(x)}))

    with np.errstate(over="raise", invalid="raise", divide="raise"), warnings.catch_warnings():
        warnings.simplefilter("error", IntegrationWarning)
        low, high = bound("lower"), bound("upper")
        try:
            value, estimate, info = quad(integrand, low, high, epsabs=1e-11, epsrel=1e-11,
                                         limit=100, full_output=1)
        except (IntegrationWarning, ValueError) as exc:
            raise Fault("CONVERGENCE", "数值积分未可靠收敛，请检查奇点或分段积分。") from exc
    return {"type": "scalar", "shape": [1,1], "value": number(value),
            "diagnostics": {"method": "scipy.integrate.quad", "dtype": "float64",
                            "errorEstimate": number(estimate), "evaluations": int(info["neval"]),
                            "lower": low, "upper": high, "numpy": np.__version__}}


def gradient(inputs):
    import torch
    names = vector(inputs, "variables", names=True)
    p = vector(inputs, "point")
    check(len(names) == len(p), "DIMENSION", "变量数量须与求值点的维数相同。")
    tree = expression(typed(inputs, "source", "expression"))
    x = torch.tensor(p, device="cpu", dtype=torch.float64, requires_grad=True)
    constants = {"pi": x.new_tensor(math.pi), "e": x.new_tensor(math.e)}
    y = numeric(tree, torch, constants, dict(zip(names, x.unbind())), torch=True)
    # Keep a graph even for constant functions so autograd returns the zero gradient.
    grad, = torch.autograd.grad(y + (x * 0).sum(), x)
    check(torch.isfinite(grad).all().item(), "DOMAIN", "该点的梯度不存在或数值溢出。")
    return {"type": "vector", "orientation": "column", "shape": [len(p),1],
            "value": grad.detach().tolist(),
            "diagnostics": {"method": "torch.autograd.grad", "dtype": "float64",
                            "device": str(x.device), "variables": names, "point": p,
                            "functionValue": y.detach().item()}}


def process(req):
    op = req.get("operation")
    inputs = req.get("inputs")
    precision = req.get("precision")
    engine = ENGINE.get(op)
    response = {"ok": False, "requestId": req.get("requestId"), "revision": req.get("revision"),
                "operation": op, "precision": precision, "engine": engine, "version": None}
    try:
        check(engine and precision in ("exact", "approx") and isinstance(inputs, dict)
              and inputs.keys() <= ALLOWED[op], "INVALID_REQUEST", "操作、精度或输入字段无效。")
        check(engine == "SymPy" or precision == "approx", "PRECISION", "数值引擎不支持精确模式。")
        version = package_version(PACKAGES[engine])
        check(version is not None, "MISSING_DEPENDENCY",
              "未安装 PyTorch，请安装可选 CPU 扩展。其他计算不受影响。" if engine == "PyTorch"
              else f"未安装 {engine}，请运行核心环境安装脚本。")
        response["version"] = version
        if engine == "SymPy":
            result = symbolic(op, inputs, precision)
        elif engine == "NumPy":
            result = numpy_system(op, inputs)
        elif engine == "SciPy":
            result = integrate(inputs)
        elif op == "nnRun":
            from nn_tasks import training_job
            result = training_job(inputs)
        else:
            result = gradient(inputs)
        # Successful traces identify the actual imported module, not only installed metadata.
        response["version"] = str(sys.modules[PACKAGES[engine]].__version__)
        response.update(result, ok=True)
    except Fault as exc:
        response["error"] = {"code": exc.code, "message": str(exc)}
    except (ImportError, OSError):
        response["error"] = {"code": "IMPORT", "message": f"{engine} 或其运行库无法加载，请检查本地依赖。"}
    except (ArithmeticError, TypeError, ValueError):
        response["error"] = {"code": "DOMAIN", "message": "表达式超出实数定义域、精度或计算范围。"}
    except (RecursionError, MemoryError):
        response["error"] = {"code": "RESOURCE", "message": "超出资源限制，请缩小计算规模。"}
    except Exception:
        response["error"] = {"code": "ENGINE_ERROR", "message": f"{engine} 未能完成该运算，请检查表达式或简化问题。"}
    return response


def main():
    if sys.argv[1:] == ["--status"]:
        return status()
    raw = sys.stdin.buffer.read(MAX_IN + 1)
    check(len(raw) <= MAX_IN)
    req = json.loads(raw.decode("utf-8"))
    check(isinstance(req, dict))
    return process(req)


if __name__ == "__main__":
    try:
        output = json.dumps(main(), ensure_ascii=True, allow_nan=False, separators=(",", ":"))
    except (Fault, ValueError, TypeError, RecursionError, OverflowError):
        output = '{"ok":false,"error":{"code":"INVALID_REQUEST","message":"无效计算请求。"}}'
    print(output)
