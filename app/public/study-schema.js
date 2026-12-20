// Former course metadata remains a bounded optional document extension.
const ok=(c,m)=>{if(!c)throw Error(m)}
const plain=v=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype
const clean=(s,n)=>typeof s==='string'&&s.length<=n&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)
export function validateStudy(s){
 if(s.study===undefined)return
 const st=s.study
 ok(s.schemaVersion===2&&plain(st)&&st.version===1&&typeof st.key==='string'&&/^(?:ATG-(?:0[0-9]|1[0-2]|B[1-4])|LAB-T[1-9])$/.test(st.key),'不支持的学习记录')
 ok(st.presentation===undefined||st.presentation==='native-v2','课板显示格式无效')
 const fields=['initial','observed','reason','next','transfer']
 for(const k of Object.keys(st))ok(['version','key','hints','teacher','step','variants','cardPositions','presentation',...fields].includes(k),'不支持的学习记录字段')
 for(const k of fields)ok(st[k]===undefined||clean(st[k],4096),'学习记录每栏应在 4096 字内')
 for(const [k,m] of [['hints',3],['step',5]])ok(st[k]===undefined||Number.isInteger(st[k])&&st[k]>=0&&st[k]<=m,'学习记录序号越界')
 ok(st.teacher===undefined||typeof st.teacher==='boolean','学习视图状态无效')
 ok(st.variants===undefined||Array.isArray(st.variants)&&st.variants.length<=20&&st.variants.every(v=>clean(v,4096)),'草稿记录格式无效')
 if(st.cardPositions!==undefined){
  ok(plain(st.cardPositions),'课程卡位置需要对象')
  for(const [id,pos] of Object.entries(st.cardPositions)){
   ok(['welcome','chapter-1','chapter-2','chapter-3','labs','guide','nav','section-2','section-3'].includes(id),'未知课程卡')
   ok(plain(pos)&&Object.keys(pos).length===2&&['x','y'].every(k=>Number.isFinite(pos[k])&&Math.abs(pos[k])<=1e6),'课程卡坐标越界')
  }
 }
}
