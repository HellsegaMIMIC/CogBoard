// Tiny bounded subset for passive descriptors. It does not execute validators
// from documents. A loaded specialized validator still checks math semantics.
const types={string:x=>typeof x==='string',number:Number.isFinite,integer:Number.isSafeInteger,boolean:x=>typeof x==='boolean',array:Array.isArray,object:x=>!!x&&Object.getPrototypeOf(x)===Object.prototype};
export function schemaMatches(x,s){
 if(!s)return true
 if(s.anyOf&&!s.anyOf.some(y=>schemaMatches(x,y)))return false
 if(Object.hasOwn(s,'const')&&s.const!==x)return false
 if(s.enum&&!s.enum.includes(x))return false
 if(s.type&&(!Object.hasOwn(types,s.type)||!types[s.type](x)))return false
 if(typeof x==='number'&&((s.minimum!==undefined&&x<s.minimum)||(s.maximum!==undefined&&x>s.maximum)))return false
 if(typeof x==='string'&&((s.maxLength!==undefined&&x.length>s.maxLength)||(s.pattern&&!new RegExp(s.pattern).test(x))))return false
 if(Array.isArray(x)&&((s.minItems!==undefined&&x.length<s.minItems)||(s.maxItems!==undefined&&x.length>s.maxItems)||(s.items&&!x.every(v=>schemaMatches(v,s.items)))))return false
 return true
}
export function validateStoredShape(n,d){
 for(const k of d.required??[])if(n[k]===undefined)throw Error(d.title+' 缺少字段 '+k)
 for(const [k,s] of Object.entries(d.schemas))if(k!==d.formatVersionKey&&n[k]!==undefined&&!schemaMatches(n[k],s))throw Error(d.title+' 字段 '+k+' 格式或范围无效')
}
