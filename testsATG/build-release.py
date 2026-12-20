"""Assemble a deterministic, pristine handoff ZIP, without installed dependencies."""
import argparse, hashlib, pathlib, shutil, zipfile
p=argparse.ArgumentParser()
p.add_argument('source',type=pathlib.Path)
p.add_argument('output',type=pathlib.Path)
p.add_argument('--freeze',type=pathlib.Path,required=True)
p.add_argument('--archive-root',default='MathBoard-1.4.2-ATG')
a=p.parse_args()
assert a.archive_root == pathlib.PurePath(a.archive_root).name and a.archive_root not in {'.','..'}
root=a.source.resolve()
out=a.output.resolve()
freeze=a.freeze.resolve()
if freeze.exists():
    raise FileExistsError(freeze)
bad={'node_modules','.venv','.runtime','.install.lock','__pycache__','.git','.cache','.pytest_cache','.env','.DS_Store'}
def accepted(rel):
    return not any(s in bad or s.startswith(('.venv-', '.env.')) or any(0xD800<=ord(c)<=0xDFFF or c=='\ufffd' for c in s) for s in rel.parts) and rel.suffix not in {'.pyc','.pem','.key'} and rel.as_posix() not in {'SHA256SUMS.txt'}
freeze.mkdir(parents=True)
for file in root.rglob('*'):
    rel=file.relative_to(root)
    if file.is_file() and not file.is_symlink() and accepted(rel):
        dest=freeze/rel
        dest.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(file,dest)
files=sorted(x for x in freeze.rglob('*') if x.is_file())
manifest=freeze/'SHA256SUMS.txt'
manifest.write_text(''.join(f'{hashlib.sha256(x.read_bytes()).hexdigest()}  {x.relative_to(freeze).as_posix()}\n' for x in files),encoding='utf-8')
with zipfile.ZipFile(out,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for f in sorted(files+[manifest]):
        i=zipfile.ZipInfo(a.archive_root+'/'+f.relative_to(freeze).as_posix(),(2026,12,17,0,0,0))
        i.create_system=3
        i.external_attr=(f.stat().st_mode&0xffff)<<16
        z.writestr(i,f.read_bytes(),compress_type=zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(out) as z:
    assert z.testzip() is None
    assert len(z.infolist())==len(files)+1
print(f'{len(files)} hashed files; {out.stat().st_size} bytes; SHA-256 {hashlib.sha256(out.read_bytes()).hexdigest()}')
