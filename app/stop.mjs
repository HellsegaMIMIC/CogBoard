import {readFileSync} from 'node:fs';
const version=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version;
const file=new URL('./.runtime/stop.json',import.meta.url);
try{
 const {port,token}=JSON.parse(readFileSync(file,'utf8'));
 if(!Number.isInteger(port)||port<1||port>65535||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw Error('Invalid stop record');
 const response=await fetch('http://127.0.0.1:'+port+'/local/stop',{
  method:'POST',headers:{'X-MB-Stop':token},signal:AbortSignal.timeout(4000),redirect:'error'
 });
 if(!response.ok||!(await response.json()).ok)throw Error('Stop request rejected; use Ctrl+C in this version’s start window');
 console.log('CogBoard '+version+' stopped.');
}catch(e){
 if(e.code==='ENOENT')console.log('No managed CogBoard '+version+' instance found in this folder.');
 else{console.error(e.message);process.exitCode=1;}
}
