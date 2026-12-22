// Local installer: use actual interpreter probes, not launcher output heuristics.
import {existsSync, closeSync, openSync, readFileSync, renameSync, statSync, unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {dirname, isAbsolute, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';

const app = import.meta.dirname;
const isWindows = process.platform === 'win32';
const venv = join(app,'.venv');
const venvPython = join(venv,isWindows?'Scripts/python.exe':'bin/python');
const probePath = join(app,'python','install-probe.py');
const project = JSON.parse(readFileSync(join(app,'package.json'),'utf8'));
const runtime = process.env.MB_PYTHON || venvPython;
const floorNode = (ver=process.versions.node) => {
  const [major,minor] = ver.split('.').map(Number);
  return major > 22 || major === 22 && minor >= 12;
};
const pathKey = s => isWindows ? normalize(s).toLowerCase() : normalize(s);
const samePath = (a,b) => Boolean(a && b && pathKey(a) === pathKey(b));
const existing = p => { try { return statSync(p).isFile(); } catch { return false; } };
const minimalProbe = (exe,args=[]) => {
  const dryEnv = {...process.env, PYTHON_MANAGER_AUTOMATIC_INSTALL:'false'};
  for(const key of Object.keys(dryEnv))
    if(/^PYLAUNCHER_(?:ALLOW_INSTALL|ALWAYS_INSTALL|DRYRUN)$/i.test(key)) delete dryEnv[key];
  const result = spawnSync(exe,[...args,'-I','-B','-X','utf8',probePath,'probe'],
    {cwd:app,encoding:'utf8',timeout:4000,maxBuffer:65536,windowsHide:true,shell:false,env:dryEnv});
  if(result.status !== 0) return null;
  try { return JSON.parse(result.stdout.trim()); } catch { return null; }
};

export function compatible(info,{base=false,windows=isWindows}={}) {
  return Boolean(info && info.implementation==='cpython' && info.major===3 && [12,13].includes(info.minor)
    && !info.freeThreaded && info.bits===64
    && (!windows || ['amd64','x86_64'].includes(String(info.machine).toLowerCase()))
    && (!base || !info.virtual && info.canCreateVenv === true)
    && typeof info.executable==='string' && info.executable.length>0);
}

export function pickInterpreter(candidates, probe=minimalProbe, windows=isWindows) {
  const valid=[];
  for(const {exe,args=[],explicit=false} of candidates) {
    let info;
    try{info=probe(exe,args);}catch{info=null}
    if(compatible(info,{base:!explicit,windows})) valid.push(info);
  }
  return valid.sort((a,b)=>b.minor-a.minor)[0] || null;
}

function pathPython() {
  if(!isWindows) return ['python3.13','python3.12','python3','python'].map(exe=>({exe}));
  const dirs=(process.env.Path || process.env.PATH || '').split(';').filter(Boolean).map(p=>p.replace(/^"|"$/g,''));
  const aliasDir=process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA,'Microsoft','WindowsApps') : '';
  const candidates=[];
  // Avoid executing the uninstalled Microsoft Store shim (which opens the Store).
  for(const dir of dirs) if(isAbsolute(dir) && !samePath(dir,aliasDir)) {
    for(const basename of ['python3.13.exe','python3.12.exe','python.exe','python3.exe']) {
      const exe=join(dir,basename);
      if(existing(exe)) candidates.push({exe});
    }
  }
  return candidates;
}

function choose(explicit) {
  if(explicit) {
    if(!isAbsolute(explicit) || !existing(explicit)) throw Error('The Python override must name an existing, absolute python.exe (quote paths containing spaces).');
    const selected=pickInterpreter([{exe:explicit,args:[],explicit:true}]);
    if(!selected) throw Error('The requested interpreter is not standard CPython 3.13 or 3.12 x64. 32-bit, ARM64-native, and free-threaded builds are not accepted on Windows.');
    // Explicit venv is safe: create the project environment from its underlying base.
    if(selected.virtual) {
      const base=minimalProbe(selected.baseExecutable);
      if(!compatible(base,{base:true})) throw Error('Cannot resolve the base Python of that virtual environment.');
      return base;
    }
    if(!compatible(selected,{base:true})) throw Error('The requested Python lacks venv or ensurepip support. Use the full CPython installation.');
    return selected;
  }
  const candidates = isWindows ? [
    {exe:'py.exe',args:['-3.13']},{exe:'py.exe',args:['-3.12']},...pathPython()
  ] : pathPython();
  const selected=pickInterpreter(candidates);
  if(!selected) throw Error('No standard CPython 3.13 or 3.12 x64 found. A full Python install with venv and pip support is required; the embeddable package is not sufficient. Install from https://www.python.org/downloads/windows/ or rerun Install-MathBoard.cmd --python "C:\\path\\to\\python.exe". No global Python is changed by CogBoard.');
  return selected;
}

function npmCli() {
  const bin=dirname(process.execPath);
  const candidates=[join(bin,'node_modules','npm','bin','npm-cli.js'),
    join(bin,'..','lib','node_modules','npm','bin','npm-cli.js')];
  if(process.env.npm_execpath && isAbsolute(process.env.npm_execpath)) candidates.push(process.env.npm_execpath);
  const result=candidates.find(existing);
  if(!result) throw Error('Install the official Node.js x64 distribution (22.12 or newer) with npm and reopen the terminal.');
  return result;
}

function run(exe,args,label,{timeout=600_000}={}) {
  const result=spawnSync(exe,args,{cwd:app,stdio:'inherit',timeout,windowsHide:true,shell:false});
  if(result.error || result.status!==0) {
    const hint=result.error?.code==='ETIMEDOUT'?'timed out':result.status===null?(result.error?.code || 'terminated'):'exit '+result.status;
    throw Error(label+' failed ('+hint+'). See the preceding command output.');
  }
}

function diagnostic(python,{torch=false,strict=true}={}) {
  if(!isAbsolute(python)) throw Error('MB_PYTHON must be an absolute interpreter path.');
  if(!compatible(minimalProbe(python))) throw Error('Science Python is missing, cannot start, or is not a compatible standard CPython interpreter.');
  run(python,['-I','-B','-X','utf8',probePath,torch?'torch':'core'],torch?'CPU Torch import and gradient check':'Core import and calculation check',{timeout:torch?120_000:30_000});
  if(strict) run(python,['-I','-m','pip','check'],'Python dependency consistency check',{timeout:30_000});
}

function installPython(explicit) {
  const local = minimalProbe(venvPython);
  const selected = explicit ? choose(explicit) : compatible(local) && local.virtual && samePath(local.prefix,venv) ? null : choose();
  const reuse = compatible(local) && local.virtual && samePath(local.prefix,venv)
    && (!selected || local.minor===selected.minor && samePath(local.baseExecutable,selected.executable));
  console.log('Science Python: '+(reuse?local.version+' (existing project venv)':selected.version+' ('+selected.executable+')'));
  // Environment paths are baked into Python launchers and pip entry points; create in place.
  // Rename, don't delete, an existing bad/moved or explicitly superseded venv.
  let backup;
  try {
    if(!reuse) {
      if(existsSync(venv)) {
        const saved=venv+'-previous-'+Date.now();
        renameSync(venv,saved);
        backup=saved;
        console.log('Previous environment preserved: '+backup);
      }
      run(selected.executable,['-I','-m','venv',venv],'Virtual environment creation');
    }
    const fresh=minimalProbe(venvPython);
    if(!compatible(fresh) || !fresh.virtual || !samePath(fresh.prefix,venv))
      throw Error('The project Python failed its isolation probe. Do not copy or relocate .venv; rerun the installer in the new folder.');
    run(venvPython,['-I','-m','pip','install','--disable-pip-version-check','--only-binary=:all:','-r',join(app,'python','requirements.txt')],'Pinned core dependency install');
    diagnostic(venvPython);
  } catch(err) {
    if(backup) {
      try {
        if(existsSync(venv)) renameSync(venv,venv+'-failed-'+Date.now());
        renameSync(backup,venv);
        console.warn('Previous project environment restored.');
      } catch { console.warn('Previous environment is preserved at '+backup+'; close any running CogBoard instance before retrying.'); }
    }
    throw err;
  }
}

function checkAssets() {
  const missing=[['mathjs/lib/browser/math.js','mathjs.js'],['katex/dist/katex.min.js','katex/katex.min.js'],['lucide/dist/umd/lucide.min.js','lucide.js']]
    .filter(([npm,bundled])=>!existing(join(app,'node_modules',npm))&&!existing(join(app,'public','vendor',bundled))).map(x=>x[0]);
  if(missing.length) throw Error('Browser engine dependencies missing: '+missing.join(', ')+'. Run Install-MathBoard.cmd.');
  console.log('Browser engine assets present.');
}

export function parseArgs(args, env=process.env) {
  if(args.length===0) return {mode:'install',python:env.MB_INSTALL_PYTHON || null};
  if(args.length===1 && ['--check','--torch','--check-torch','--browser-only','--start-check','--install-training'].includes(args[0]))
    return {mode:args[0].slice(2),python:args[0]==='--install-training'?env.MB_INSTALL_PYTHON || null:null};
  if(args.length===2 && args[0]==='--python' && args[1]) return {mode:'install',python:args[1]};
  if(args.length===3 && args[0]==='--install-training' && args[1]==='--python' && args[2])return {mode:'install-training',python:args[2]};
  throw Error('Use no arguments, --python "absolute python.exe", --check, --check-torch, --install-training, or --browser-only.');
}

function locked(fn) {
  const path=join(app,'.install.lock');
  let fd;
  try { fd=openSync(path,'wx',0o600); }
  catch(e) { if(e.code==='EEXIST') throw Error('Another installer is running. If an interrupted installer left app/.install.lock, close all installers before removing the lock and retrying.');throw e; }
  try { return fn(); }
  finally { closeSync(fd);unlinkSync(path); }
}

function main(args) {
  const {mode,python}=parseArgs(args);
  console.log('CogBoard '+project.version+' environment | Node '+process.versions.node);
  if(!floorNode()) throw Error('Node.js 22.12 or newer is required.');
  if(mode==='check' || mode==='check-torch') {
    checkAssets();
    if(process.env.MB_DISABLE_PYTHON==='1') throw Error('The science service is disabled by MB_DISABLE_PYTHON=1.');
    console.log(process.env.MB_PYTHON?'Checking MB_PYTHON override.':'Checking the project virtual environment.');
    diagnostic(runtime,{torch:mode==='check-torch'});
    return;
  }
  if(mode==='start-check') {
    if(existsSync(join(app,'.install.lock'))) throw Error('An installer is still running or left a lock. Finish installation before starting CogBoard.');
    checkAssets();
    if(process.env.MB_DISABLE_PYTHON==='1') console.warn('Science is disabled (MB_DISABLE_PYTHON=1). Browser math remains available.');
    else if(!isAbsolute(runtime) || !compatible(minimalProbe(runtime))) console.warn('Science interpreter missing or cannot start. Browser math remains available. Run Install-MathBoard.cmd or Diagnose-MathBoard.cmd.');
    else console.log('Science interpreter can start. Use Diagnose-MathBoard.cmd for library and calculation checks.');
    return;
  }
  locked(()=>{
    if(existsSync(join(app,'.runtime','stop.json'))) {
      let busy=false;
      try {
        const {pid}=JSON.parse(readFileSync(join(app,'.runtime','stop.json'),'utf8'));
        if(Number.isSafeInteger(pid) && pid>0) {process.kill(pid,0);busy=true;}
      } catch(e) { if(e.code==='EPERM') busy=true; }
      if(busy) throw Error('Stop this project instance before installing or replacing dependencies.');
    }
    if(mode==='install-training'){
      const portableState=join(app,'..','data','runtime','state.json');
      let active=false;
      if(existsSync(portableState)){
        try{
          const {pid}=JSON.parse(readFileSync(portableState,'utf8'));
          if(Number.isSafeInteger(pid)&&pid>0){process.kill(pid,0);active=true}
        }catch(e){if(e.code==='EPERM')active=true}
      }
      if(active)throw Error('Stop this CogBoard instance through its portable Stop launcher before installing Python.');
      checkAssets();
      installPython(python);
      run(venvPython,['-I','-m','pip','install','--disable-pip-version-check','--only-binary=:all:','-r',join(app,'python','requirements-torch.txt')],'Optional CPU Torch install',{timeout:900_000});
      diagnostic(venvPython,{torch:true});
      console.log('CPU Torch verified for CogBoard. Restart this CogBoard instance.');
      return;
    }
    if(mode==='torch') {
      if(!compatible(minimalProbe(venvPython))) throw Error('Install the core environment first (Install-MathBoard.cmd).');
      diagnostic(venvPython);
      run(venvPython,['-I','-m','pip','install','--disable-pip-version-check','--only-binary=:all:','-r',join(app,'python','requirements-torch.txt')],'Optional CPU Torch install',{timeout:900_000});
      diagnostic(venvPython,{torch:true});
      console.log('Optional CPU backend verified. Start or restart CogBoard.');
      return;
    }
    const npm=npmCli();
    if(mode==='install') installPython(python); // Preflight and verify science before npm modifies node_modules.
    run(process.execPath,[npm,'ci','--no-audit','--no-fund'],'Locked browser engine install');
    checkAssets();
    console.log(mode==='install'?'Core installation verified. Run Start-MathBoard.cmd.':'Browser-only installation verified. Science needs a separate core install.');
  });
}

if(process.argv[1] && samePath(fileURLToPath(import.meta.url),process.argv[1])) {
  try {main(process.argv.slice(2));}
  catch(err){console.error('[CogBoard] '+err.message);process.exitCode=1;}
}
