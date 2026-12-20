// Typed, immutable observation. Scene editing may move or remove the card;
// only the capture command constructs its input from a computed result.
const allowed=new Set(['scalar','vector','matrix']);
const key=/^[\w.-]{1,150}$/;
const plain=v=>!!v&&Object.getPrototypeOf(v)===Object.prototype;
const finite=Number.isFinite;
function validate(n){
 const s=n.sample;
 if(!plain(s)||Object.keys(s).some(k=>!['type','shape','value','unit','orientation','source','revision'].includes(k))
 ||!allowed.has(s.type)||!Array.isArray(s.shape)||s.shape.length!==2||s.shape.some(z=>!Number.isInteger(z)||z<1||z>20)
 ||typeof s.source!=='string'||!key.test(s.source)||!Number.isSafeInteger(s.revision)||s.revision<0
 ||(s.unit!==undefined&&!(typeof s.unit==='string'&&/^[\p{L}\p{N}·*/^%° -]{1,32}$/u.test(s.unit))))
  throw Error('无效的冻结来源或形状');
 const [h,w]=s.shape;
 const valid=s.type==='scalar'?h===1&&w===1&&finite(s.value):
   s.type==='vector'?['column','row'].includes(s.orientation)&&(s.orientation==='column'?w===1:h===1)&&Array.isArray(s.value)&&s.value.length===h*w&&s.value.every(finite):
       Array.isArray(s.value)&&s.value.length===h&&s.value.every(r=>Array.isArray(r)&&r.length===w&&r.every(finite));
 if(!valid)throw Error('冻结快照的值与端口类型和形状不匹配');
}
const payload=n=>({type:n.sample.type,shape:n.sample.shape,unit:n.sample.unit,orientation:n.sample.orientation,readOnly:true,provenance:'snapshot'});
const escape=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const snippets=n=>'<p>冻结快照 · '+escape(n.sample.source)+' · r'+n.sample.revision+'</p><small>独立保留，原始来源改动不影响此值。'+escape(n.sample.unit??'')+'</small>';
export const tools={snapshot:{
 validate,ports:n=>({inputs:[],outputs:[{id:'value',label:'冻结读数',...payload(n)}]}),
 compute:n=>({...payload(n),value:n.sample.value}),
 loadUI:async()=>({
 html:n=>snippets(n)+'<code>'+escape(JSON.stringify(n.sample.value).slice(0,160))+'</code>',
 inspect:snippets,inspector:snippets,
 })
}};
