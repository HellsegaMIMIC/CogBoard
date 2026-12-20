#!/usr/bin/env python3
"""Replay the pinned, isolated Linux/Windows candidate checks, with raw exit codes."""
import argparse
import json
import os
from pathlib import Path
import platform
import shutil
import signal
import socket
import subprocess
import sys
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('evidence', type=Path, help='fresh output directory outside the candidate')
parser.add_argument('--chrome', type=Path, required=True, help='absolute path to local Chromium or Chrome')
parser.add_argument('--science-python', type=Path, help='optional: absolute interpreter with pinned science dependencies')
parser.add_argument('--native-ltspice', type=Path, help='optional: validate native LTspice in the isolated Windows test')
parser.add_argument('--only', nargs='+', help='case IDs to replay (default: all)')
args = parser.parse_args()
out = args.evidence.resolve()
if ROOT == out or ROOT in out.parents:
    parser.error('evidence directory must be outside the source checkout')
if out.exists() and any(out.iterdir()):
    parser.error('evidence directory is not empty')
if not args.chrome.is_absolute() or not args.chrome.is_file():
    parser.error('please supply the absolute browser executable path')
if args.native_ltspice and (sys.platform != 'win32' or not args.native_ltspice.is_absolute() or not args.native_ltspice.is_file()):
    parser.error('--native-ltspice requires an actual local Windows LTspice executable')
if args.science_python and (not args.science_python.is_absolute() or not args.science_python.is_file()):
    parser.error('--science-python requires an absolute interpreter path')
out.mkdir(parents=True, exist_ok=True)
env = {k: v for k, v in os.environ.items() if not k.startswith(('MB_', 'MATHBOARD_')) and k not in ('PORT', 'NODE_OPTIONS')}
token = uuid.uuid4().hex[:12]
env.update(CHROMIUM_PATH=str(args.chrome), MATHBOARD_PROFILE=f'cogboard-qa-{token}',
           MB_ARCH_EVIDENCE=str(out / 'audit'), MB_EVIDENCE=str(out / 'workspace'),
           EVIDENCE_DIR=str(out / 'cold'), MB_EXTERNAL_LTSPICE_ENABLE='0')
# Test server port only for the old workspace browser test, which cannot accept :0.
with socket.socket() as s:
    s.bind(('127.0.0.1', 0))
    env['MB_TEST_PORT'] = str(s.getsockname()[1])
node = shutil.which('node')
if not node:
    parser.error('node is required')
cases = [
    ('dependencies', ROOT, ['tests/dependencies.mjs', '.']),
    ('verify', ROOT, ['tests/verify.mjs']),
    ('catalog', ROOT, ['--test', 'tests/catalog.test.mjs', 'tests/vector-diagnostics.test.mjs']),
    ('node', ROOT / 'app', ['--test', *[str(p.relative_to(ROOT / 'app')) for p in sorted((ROOT / 'app/tests').glob('*.test.mjs'))]]),
    ('launcher', ROOT, ['tests/launcher.mjs', str(out / 'launcher.json')]),
    ('audit', ROOT, ['tests/audit-browser.mjs']),
    ('external', ROOT, ['tests/ltspice-migration-browser.mjs', str(out / 'external')]),
    ('transport', ROOT, ['tests/ltspice-ui-transport.mjs', str(out / 'transport')]),
    ('legacy', ROOT, ['tests/cogboard-compatibility-browser.mjs', str(out / 'legacy'),
                      'cold-no-ai', 'legacy-import', 'built-in-copy','real-webgl-release','replace-independent-scope']),
    ('atg', ROOT, ['testsATG/combination-browser-142.mjs', str(out / 'atg')]),
    ('cold', ROOT / 'app', ['tests/compute-cold-browser.mjs']),
    ('workspace', ROOT / 'app', ['tests/workspaces-browser.mjs']),
    ('native', ROOT, ['tests/circuit-lab-browser.mjs', str(out / 'native')]),
]
unknown = set(args.only or []) - {v[0] for v in cases}
if unknown:
    parser.error(f'unknown cases: {sorted(unknown)}')
summary = {
    'environment': {'os': platform.platform(), 'python': sys.version.split()[0],
                    'node': subprocess.check_output([node, '--version'], text=True).strip(),
                    'browserExecutable': args.chrome.name, 'scienceInterpreterProvided': bool(args.science_python), 'workspacePort': env['MB_TEST_PORT']},
    'cases': [],
}
summary_path = out / 'regressions.json'
for name, cwd, command in cases:
    if args.only and name not in args.only:
        continue
    status = '未测'
    started = time.monotonic()
    result = {'id': name, 'command': ['node', *[x.replace(str(out), '<evidence>') for x in command]],
              'cwd': str(cwd.relative_to(ROOT)), 'exitCode': None}
    if name != 'native' or args.native_ltspice:
        case_env = env.copy()
        if args.science_python:
            case_env['MB_PYTHON'] = str(args.science_python)
        if name == 'native':
            case_env.update(MB_EXTERNAL_LTSPICE_ENABLE='1', MB_EXTERNAL_LTSPICE_EXE=str(args.native_ltspice))
        log = out / f'{name}.log'
        with log.open('wb') as f:
            proc = subprocess.Popen([node, *command], cwd=cwd, env=case_env, stdout=f,
                                    stderr=subprocess.STDOUT, start_new_session=os.name == 'posix')
            try:
                result['exitCode'] = proc.wait(timeout=360)
            except subprocess.TimeoutExpired:
                if os.name == 'posix':
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                elif proc.poll() is None:
                    subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'],
                                   stdout=f, stderr=subprocess.STDOUT, check=False)
                proc.wait(timeout=10)
                result['exitCode'] = 124
        result['log'] = log.name
        status = '通过' if result['exitCode'] == 0 else '失败'
    else:
        result['reason'] = '未提供 Windows 环境的原生 LTspice 可执行文件；不执行原生用例'
    result.update(status=status, seconds=round(time.monotonic() - started, 2))
    summary['cases'].append(result)
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(name, result['exitCode'], status, flush=True)
sys.exit(1 if any(x['status'] == '失败' for x in summary['cases']) else 0)
