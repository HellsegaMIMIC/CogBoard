"""Private loopback service worker for bounded, sequential CPU autograd and educational training.
The only cross-job state is the imported runtime and its native-library caches.
No task or tensor is retained after a response. No arbitrary module or code input.
"""
import json
import math
import os
import sys
import time

MAX_JOBS = 24
MAX_OUTPUT = 131072
CPU_LIFETIME = 120


def emit(event, **data):
    frame = json.dumps({"event": event, **data}, allow_nan=False, ensure_ascii=True, separators=(",", ":"))
    if len(frame) > MAX_OUTPUT:
        raise RuntimeError("output bound")
    print(frame, flush=True)


emit("boot")
# The interpreter is in isolated mode. Add just this project's fixed module directory.
sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
from worker import MAX_IN, configure_limits, package_version, process  # noqa: E402

configure_limits(45, CPU_LIFETIME)
preflight_started = time.perf_counter()
version = package_version("torch")
if version is None:
    emit("startupError", code="MISSING_DEPENDENCY")
    sys.exit(0)

import_started = time.perf_counter()
try:
    import torch
    torch.set_num_threads(1)
    torch.set_num_interop_threads(1)
except Exception:
    emit("startupError", code="IMPORT")
    sys.exit(1)

emit("ready", version=str(torch.__version__),
     preflightMs=round(1000 * (import_started - preflight_started), 3),
     importMs=round(1000 * (time.perf_counter() - import_started), 3))
for _ in range(MAX_JOBS):
    raw = sys.stdin.buffer.readline(MAX_IN + 2)
    if not raw:
        break
    if len(raw) > MAX_IN + 1 or not raw.endswith(b"\n"):
        sys.exit(2)
    try:
        req = json.loads(raw)
        if not isinstance(req, dict) or req.get("operation") not in ("gradient", "nnRun"):
            sys.exit(2)
    except (ValueError, RecursionError):
        sys.exit(2)
    # RLIMIT_CPU is cumulative; give each stage its own small remaining quota.
    if os.name != "nt":
        try:
            import resource
            usage = resource.getrusage(resource.RUSAGE_SELF)
            used = math.ceil(usage.ru_utime + usage.ru_stime)
            configure_limits(used + 12, CPU_LIFETIME)
        except (ImportError, AttributeError, OSError, ValueError):
            pass
    began = time.perf_counter()
    emit("result", response=process(req), computeMs=round(1000 * (time.perf_counter() - began), 3))
    del raw, req
