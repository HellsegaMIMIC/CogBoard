// Shared by the two Node processes only. Not served to a web page.
// The active grant lives in the OS temp directory, outside the source tree.
import {mkdirSync, lstatSync, readFileSync, writeFileSync, unlinkSync, realpathSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes, createHmac, createHash, timingSafeEqual} from 'node:crypto';

const uid = process.getuid?.();
const profile = process.env.MATHBOARD_PROFILE || 'arch15-'+createHash('sha256').update(realpathSync(import.meta.dirname)).digest('hex').slice(0,20);
if (!/^[A-Za-z0-9_-]{1,64}$/.test(profile)) throw Error('MATHBOARD_PROFILE 仅允许英文字母、数字、- 或 _（1 至 64 位）');
const dir = join(tmpdir(), 'MathBoard-channel-' + (uid ?? 'user'));
const file = join(dir, 'live-' + profile + '.json');
export const random = () => randomBytes(32).toString('base64url');
export const signature = (key, nonce, raw) => createHmac('sha256', key).update(nonce).update('\n').update(raw).digest('base64url');
export const same = (a, b) => {
  if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
function check(path, directory) {
  const st = lstatSync(path);
  if ((directory ? !st.isDirectory() : !st.isFile() || st.size > 2048) ||
      (uid != null && (st.uid !== uid || (st.mode & 0o077)))) {
    throw Error('本机临时目录权限异常，请退出并检查权限');
  }
}
export function lookup() {
  try {
    check(dir, true); check(file, false);
    const obj = JSON.parse(readFileSync(file, 'utf8'));
    if (/^[A-Za-z0-9_-]{43}$/.test(obj.key) && Number.isSafeInteger(obj.port) &&
        obj.port > 0 && obj.port <= 65535 && Number.isSafeInteger(obj.pid) && obj.pid > 0) {
      return obj;
    }
  } catch (e) { if (e.code !== 'ENOENT') throw Error('授权文件不可读，请检查本机临时目录权限'); }
  return null;
}
export function grant(port) {
  mkdirSync(dir, {mode:0o700,recursive:true}); check(dir,true);
  // Never take over a live document from a second process.
  const other = lookup();
  if (other) {
    try { process.kill(other.pid, 0); throw Error('已有授权'); }
    catch (error) {
      if (error.code !== 'ESRCH') throw Error('另一张白板已授权。请先在原窗口断开，再重试。');
      unlinkSync(file);
    }
  }
  const key = random();
  writeFileSync(file, JSON.stringify({port, key, pid:process.pid}), {flag:'wx',mode:0o600});
  return key;
}
export function revoke(key) {
  try { if (key && same(key, lookup()?.key)) unlinkSync(file); } catch { /* auth in process is gone regardless */ }
}
