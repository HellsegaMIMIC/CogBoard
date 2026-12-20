import {test} from 'node:test'
import assert from 'node:assert/strict'
import {boardNotes} from '../public/board-notes.js'
import {empty,node,validate,snapshot} from '../public/core.js'
import {emptyInk,makeStroke,attachStroke} from '../public/ink.js'
test('Notes are committed active-board text only: no hidden text, raw sample, provenance, update or external file',()=>{
 const s=empty('Notes')
 const placed=node('text',0,0,{id:'note-A',text:'Working note kept on this board'})
 const hidden=node('rect',0,100,{id:'hidden',text:'HIDDEN NOTE SENTINEL',name:'HIDDEN TITLE SENTINEL',hidden:true})
 s.nodes=[placed,hidden]
 s.study={version:1,key:'ATG-B1',initial:'Prediction',observed:'Observed',reason:'Reason',next:'',transfer:'',hints:2,variants:['Draft one','Draft two']}
 const a=makeStroke({id:'ink-raw-a',points:[[1234567,2,0,.5]]}),b=attachStroke(makeStroke({id:'ink-raw-b',points:[[2345678,3,0,.5]]}),hidden)
 s.ink={...emptyInk(),strokes:[a,b],annotations:[
  {id:'question-a',author:'ai',kind:'question',strokeIds:[a.id],text:'Why does it diverge?'},
  {id:'question-b',author:'ai',kind:'question',strokeIds:[b.id],text:'HIDDEN ANNOTATION SENTINEL'}
 ]}
 validate(s)
 const before=JSON.stringify(s),read=boardNotes(s)
 assert.deepEqual(read.notes.map(n=>n.text),['Prediction','Observed','Reason','Draft one','Draft two','Why does it diverge?','Working note kept on this board'])
 for(const value of ['ink-raw-a','ink-raw-b','1234567','2345678','HIDDEN','strokeIds','notesPage":{"total":0'])assert(!JSON.stringify(read).includes(value))
 assert.equal(JSON.stringify(s),before)
 assert(!('notes' in snapshot(s)))
 assert.deepEqual(boardNotes(s,{ids:['note-A','hidden']}).notes,[{kind:'text',id:'note-A',text:placed.text}])
 assert.deepEqual(boardNotes(s,{ids:[]}).notes,[])
})
test('Notes are bounded, complete per entry and page without gaps',()=>{
 const s=empty('Many notes')
 s.nodes=Array.from({length:40},(_,n)=>node('text',0,0,{id:'written-'+n,text:'长'.repeat(4800)+(n+1)}))
 const found=[]
 let offset=0,last
 do{
  const out=boardNotes(s,{offset,limit:128})
  assert(Buffer.byteLength(JSON.stringify(out))<51000)
  assert.equal(out.notesPage.total,40)
  assert(out.notes.every(v=>v.text.length>4800))
  found.push(...out.notes.map(n=>n.id))
  last=offset;offset=out.notesPage.nextOffset
  assert(offset===null||offset>last)
 }while(offset!==null)
 assert.deepEqual(found,s.nodes.map(x=>x.id))
})
