#!/usr/bin/env python3
"""V12: verify a frozen handoff and, optionally, extract to a fresh directory.

This script never installs dependencies or starts services. Run the reviewed
commands from COGBOARD-CANDIDATE.md in the extracted candidate after it exits.
"""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat
from zipfile import ZipFile

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('archive',type=Path)
p.add_argument('--extract',type=Path)
a=p.parse_args()
dest=a.extract
if dest and dest.exists():
    p.error('--extract must point to a new directory')
with ZipFile(a.archive) as z:
    members=z.infolist()
    names={i.filename for i in members}
    if len(names)!=len(members): raise ValueError('duplicate archive members')
    for i in members:
        path=PurePosixPath(i.filename)
        if (path.is_absolute() or '\\' in i.filename or ':' in i.filename or '..' in path.parts
            or stat.S_ISLNK(i.external_attr>>16) or i.is_dir()
            or any(x in {'.runtime','.venv','node_modules','__pycache__'} for x in path.parts)):
            raise ValueError(f'unsafe or unrequested member: {path}')
    if sum(i.file_size for i in members)>128*1024*1024:
        raise ValueError('unexpected uncompressed size')
    raw=json.loads(z.read('SHA256.json'))
    sizes={}
    if isinstance(raw.get('files'),list):
        sizes={x['path']:x['bytes'] for x in raw['files']}
        ledger={x['path']:x['sha256'] for x in raw['files']}
        if len(ledger)!=len(raw['files']): raise ValueError('duplicate manifest members')
    else: ledger=raw
    if set(ledger)|{'SHA256.json'}!=names:
        raise ValueError('manifest and contents differ')
    if not {'candidate/app/package-lock.json','source-diff.json','changes.md'}.issubset(ledger) or not (
         'candidate/COGBOARD-CANDIDATE.md' in ledger or 'candidate/COGBOARD-LTSPICE-CANDIDATE.md' in ledger):
        raise ValueError('required handoff files missing')
    for name, expected in ledger.items():
        if sizes and z.getinfo(name).file_size!=sizes[name]:
            raise ValueError(f'byte count mismatch: {name}')
        if not re.fullmatch('[0-9a-f]{64}',expected) or hashlib.sha256(z.read(name)).hexdigest()!=expected:
            raise ValueError(f'SHA256 mismatch: {name}')
    if dest:
        dest.mkdir(parents=True)
        z.extractall(dest)
print(json.dumps({'status':'通过','verifiedFiles':len(ledger),'crc':'all members read',
                  'archiveBytes':a.archive.stat().st_size,
                  'sha256':hashlib.sha256(a.archive.read_bytes()).hexdigest(),
                  'freshExtraction':bool(dest)},ensure_ascii=False,indent=2))
