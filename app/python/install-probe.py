"""Installer-only evidence: interpreter/ABI probe or real local computation smoke."""
import importlib.metadata
import importlib.util
import json
import os
import platform
import struct
import sys
import sysconfig
from pathlib import Path

# Performs actual native DLL imports, not just wheel metadata checks.
for key in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
    os.environ[key] = "1"
os.environ["CUDA_VISIBLE_DEVICES"] = ""

def check_pins(name):
    for line in Path(__file__).with_name(name).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith(("#", "--")):
            continue
        package, _, required = line.partition("==")
        installed = importlib.metadata.version(package)
        if installed != required:
            raise RuntimeError(f"{package} is {installed}; required {required}. Rerun the installer.")


try:
    mode = sys.argv[1]
    if mode == "probe":
        print(json.dumps({
            "implementation": sys.implementation.name, "major": sys.version_info.major,
            "minor": sys.version_info.minor, "version": platform.python_version(),
            "freeThreaded": bool(sysconfig.get_config_var("Py_GIL_DISABLED")),
            "bits": 8 * struct.calcsize("P"), "machine": platform.machine(),
            "virtual": sys.prefix != sys.base_prefix,
            "canCreateVenv": all(importlib.util.find_spec(name) is not None for name in ("venv", "ensurepip")),
            "prefix": sys.prefix, "executable": sys.executable,
            "baseExecutable": getattr(sys, "_base_executable", sys.executable),
        }))
    elif mode == "core":
        check_pins("requirements.txt")
        import mpmath
        import numpy
        import scipy
        import sympy
        from scipy.integrate import quad
        if (str(sympy.Rational(1, 2)) != "1/2"
                or numpy.linalg.solve([[2.0]], [6.0]).tolist() != [3.0]
                or abs(quad(lambda x: x*x, 0, 1)[0] - 1/3) > 1e-12):
            raise RuntimeError("core calculation returned an unexpected value")
        print(json.dumps({"python": platform.python_version(),
                          "SymPy": sympy.__version__, "NumPy": numpy.__version__,
                          "SciPy": scipy.__version__, "mpmath": mpmath.__version__,
                          "checks": ["rational", "solve", "quad"]}))
    elif mode == "torch":
        check_pins("requirements-torch.txt")
        import torch
        if not torch.__version__.endswith("+cpu"):
            raise RuntimeError("Expected the pinned CPU-only Torch build.")
        torch.set_num_threads(1)
        x = torch.tensor(3.0, dtype=torch.float64, requires_grad=True)
        value = torch.autograd.grad(x.square(), x)[0].item()
        if value != 6.0:
            raise RuntimeError("Torch gradient returned an unexpected value.")
        print(json.dumps({"python": platform.python_version(), "PyTorch": torch.__version__,
                          "checks": ["CPU float64 gradient"], "gradient": value}))
    else:
        raise RuntimeError("Unknown diagnostic operation.")
except Exception as exc:
    print(f"{type(exc).__name__}: {exc}", file=sys.stderr)
    sys.exit(1)
