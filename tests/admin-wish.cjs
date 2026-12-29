const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{createHash}=require('node:crypto')
const read=name=>fs.readFileSync(require('node:path').join(__dirname,'..',name),'utf8')
const js=read('admin-wish.js')
class Element{
 constructor(){this.value='';this.dataset={};this.children=[]}
 replaceChildren(...nodes){this.children=nodes;this.textContent=''}
 append(...nodes){this.children.push(...nodes)}
 setAttribute(k,v){this[k]=v}
 close(){this.open=false}
 showModal(){this.open=true}
}
async function test(kind,role,flexible,codes){
 const html=read(kind==='night'?'night/admin.html':'admin.html')
 assert(html.includes('sha384-'+createHash('sha384').update(js).digest('base64')))
 const nodes=Object.fromEntries([...html.matchAll(/id="proxy(\w+)"/g)].map(m=>[m[1],new Element()]))
 const info={role,kind,flexible,name:'テスト',blank:kind==='day'&&!flexible}
 let writes=[],accept=false,conflict=true,done=0,prompt=''
 const api={kind,context:()=>({month:'2028-02',people:[{id:'1',name:'テスト'}]}),done:()=>done++,
  call:async({payload,op})=>{
   assert.equal(payload.staff,'1')
   if(op==='read')return {info,open:false,record:{updated_at:'v1',submitted_at:'v1',preferences:{1:'有'},day_notes:{1:'abc'},notes:'memo'}}
   if(conflict)return {error:'希望が更新されました'}
   writes.push(payload);return {ok:true}
  }}
 const ctx={wishAdmin:api,addEventListener(){},document:{getElementById:id=>nodes[id.slice(5)],createElement:()=>new Element()},
  Option:function(){},confirm:s=>{prompt=s;return accept}}
 ctx.window=ctx;vm.runInNewContext(js,ctx)
 const e=nodes
 e.Open.onclick();e.Staff.value='1';e.Staff.onchange();await e.Read.onclick()
 assert.match(e.Message.textContent,/提出済み.*受付終了/)
 assert.deepEqual(e.Choices.children.map(b=>b.dataset.value),[...codes,'','memo'])
 assert.equal(e.Monthly.value,'memo');assert.equal(e.Note.value,'abc')
 const days=()=>e.Calendar.children.filter(x=>x.onclick)
 assert.equal(days().length,29);assert.equal(days()[0].dataset.value,'有')
 e.Choices.children[0].onclick();days()[28].onclick()
 e.Note.value='note';e.Note.oninput()
 await e.Submit.onclick();assert.match(prompt,/上書き/);assert.equal(writes.length,0)
 accept=true;await e.Submit.onclick();assert.match(e.Message.textContent,/更新/)
 assert(e.Dialog.open);conflict=false
 await e.Submit.onclick()
 assert(!e.Dialog.open);assert.equal(done,1);const w=writes[0]
 assert.equal(w.expected,'v1');assert(w.overwrite&&w.submit)
 assert.equal(w.preferences[1],'有');assert.equal(w.preferences[29],codes[0])
 assert.equal(w.day_notes[1],'abc');assert.equal(w.day_notes[29],'note')
 e.Open.onclick();e.Staff.value='1';await e.Read.onclick();await e.Draft.onclick()
 assert(!writes[1].submit);assert.match(prompt,/下書きに戻し/)
 console.log('PASS',kind,role,flexible?'flexible':'',codes)
}
;(async()=>{
 await test('night','night',false,'ELY有')
 await test('day','director',false,'休有')
 await test('day','deputy',false,'ELNX休有')
 await test('day','employee',false,'ELN休有')
 await test('day','part',false,'EL休有')
 await test('day','part',true,'ELY有')
})().catch(e=>{console.error(e);process.exitCode=1})
