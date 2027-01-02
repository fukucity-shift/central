import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'
import {createHandler,pinDigest} from '../supabase/functions/central-night-gateway/index.ts'
const id=crypto.randomUUID(),day=crypto.randomUUID(),origin='https://fukucity-shift.github.io',pepper='a'.repeat(64),entry='b'.repeat(64),token='c'.repeat(64)
const api=createHandler({origin,pepper},async(name,a)=>{
 assert.equal(name,'central_night_staff_api');assert.equal(a.entry,entry)
 if(a.op==='directory')return [{id,name:'仮職員'}]
 if(a.op==='identity')return day
 if(a.op==='login'){
 assert.equal(a.payload.digest,await pinDigest(pepper,day,'0123'))
 return {status:'ok',token}
 }
 assert.equal(a.payload.token,token)
 if(a.op==='periods')return [{id,month:'2028-02-01',editable:true}]
 if(a.op==='read')return {month:'2028-02-01',editable:true,preferences:{},day_notes:{},notes:''}
 if(a.op==='save'){
 assert.deepEqual(a.payload.preferences,{'1':'E','2':'L','3':'Y','4':'有'})
 return {...a.payload,month:'2028-02-01',editable:true,submitted_at:'2028-01-02'}
 }
 if(a.op==='logout')return {}
 throw Error()
})
class E{
 constructor(tag){this.tag=tag;this.children=[];this.value='';this.dataset={};this.classList={add(){}}}
 add(x){this.children.push(x)} append(...a){this.children.push(...a)}
 replaceChildren(...a){this.children=a}reportValidity(){return true}reset(){}setAttribute(){}
}
function page(name,fetch){
 const h=fs.readFileSync(new URL('../night/'+name+'.html',import.meta.url),'utf8')
 const el=Object.fromEntries([...h.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new E('div')]))
 const ctx={Blob,TextEncoder,TextDecoder,document:{getElementById:k=>el[k],createElement:t=>new E(t),querySelectorAll:()=>[]},fetch,location:{hash:'',href:origin+'/central/night/admin.html'},localStorage:{getItem(){},setItem(){}},sessionStorage:{getItem(){},setItem(){}},Option:function(t,v){this.value=v},confirm:()=>true,URLSearchParams,URL,AbortSignal,addEventListener(){}}
 ctx.window=ctx;vm.createContext(ctx);if(name==='admin')vm.runInContext(fs.readFileSync(new URL('../admin-session.js',import.meta.url),'utf8'),ctx);vm.runInContext(h.split('<script>')[1].split('</script>')[0]+';window.testing='+ (name==='index'?'{connect}':'{load}'),ctx)
 return {el,ctx}
}
const {ctx,el}=page('index',(url,o)=>api(new Request(url,{...o,headers:{...o.headers,origin}})))
await ctx.testing.connect(entry)
assert.equal(el.staff.children.length,2)
el.staff.value=id;el.pin.value='0123';await el.loginForm.onsubmit({preventDefault(){}})
assert.deepEqual(el.choices.children.map(b=>b.textContent),['早番','遅番','両方可','有給'])
for(const file of ['../index.html','../night/index.html']){
 const html=fs.readFileSync(new URL(file,import.meta.url),'utf8')
 new vm.Script(html.split('<script>')[1].split('</script>')[0])
 for(const [code,color] of [['E','#dff4ef'],['L','#fff0d6']]){
  assert(html.includes(`.choices button[data-value="${code}"],.cal button[data-value="${code}"]{background:${color}`))
 }
 assert(html.includes("b.dataset.value=v;b.setAttribute('aria-pressed'"))
}
assert.deepEqual(el.choices.children.slice(0,2).map(b=>b.dataset.value),['E','L'])
assert(el.choices.children.every(b=>!b.children.length))
for(let k=0;k<4;k++){
 el.choices.children[k].onclick()
 const buttons=el.cal.children.filter(x=>x.tag==='button')
 assert.equal(buttons.length,29);buttons[k].onclick()
}
assert.deepEqual(el.cal.children.filter(x=>x.tag==='button').slice(0,2).map(b=>b.children[1].textContent),['早番','遅番'])
assert.deepEqual(el.cal.children.filter(b=>b.tag==='button').slice(0,4).map(b=>b.dataset.value),['E','L','Y','有'])
el.choices.children[0].onclick()
for(const value of ['','E']){
 el.cal.children.filter(b=>b.tag==='button')[0].onclick()
 assert.equal(el.cal.children.filter(b=>b.tag==='button')[0].dataset.value,value)
}
await el.submit.onclick();assert.equal(el.status.textContent,'提出済み')
await el.logout.onclick();assert(el.app.hidden)
let set=0,opened=false
const a=page('admin',async(url,o)=>{
 const p=JSON.parse(o.body)
 if(url.includes('/token?'))return Response.json({access_token:'mock'})
 if(p.op==='open')opened=true
 if(p.op==='close')opened=false
 if(p.action==='admin_pin'){set++;return Response.json({ok:true})}
 if(p.op==='invite')return Response.json({entry})
 return Response.json({people:[{name:'兼務',id:day,shared:true,ready:true},{name:'専属',id,shared:false}],months:[],open:opened})
}).el
const tick=()=>new Promise(r=>setTimeout(r,10))
a.auth.onsubmit({preventDefault(){}});await tick();assert.equal(a.panel.hidden,false)
a.person.value=day;a.person.onchange();assert(a.pins.hidden)
a.person.value=id;a.person.onchange();assert(!a.pins.hidden)
a.pin.value=a.again.value='0123';a.pins.onsubmit({preventDefault(){}});await tick();assert.equal(set,1)
await a.toggle.onclick();assert(opened);await a.toggle.onclick();assert(!opened)
await a.get.onclick();assert.equal(a.invite.value,origin+'/central/night/index.html?openExternalBrowser=1#entry='+entry)
console.log('PASS night gateway, shared identity, 29 days, 4 options, submit, signout, admin PIN protection, invitation and month controls')
let savedPlan=null
const people=Array.from({length:19},(_,i)=>({name:'職員'+i,id:crypto.randomUUID(),tail:i===0?2:0,
 base:i===1?[null,48]:null,override:null,low:null,high:i===1?48:null,
 prefs:i===18?null:Object.fromEntries(Array.from({length:31},(_,d)=>[d+1,i===2&&d===1?'有':'Y']))}))
let conflict=false
const adminPage=page('admin',async(url,o)=>{
 const p=JSON.parse(o.body)
 if(url.includes('/token?'))return Response.json({access_token:'test'})
 if(url.includes('_plan')){
  if(['confirm','unlock'].includes(p.op)){
   assert.equal(p.payload.revision,savedPlan.revision)
   assert.equal(p.payload.ack,true)
   savedPlan={...savedPlan,confirmed:p.op==='confirm'?new Date().toISOString():null,revision:crypto.randomUUID()}
  }
  if(p.op==='save'){
   if(conflict)return Response.json({conflict:true})
   savedPlan={grid:p.payload.grid,source:p.payload.source,revision:crypto.randomUUID(),at:new Date().toISOString(),stale:false}
  }
  if(p.op==='month'){people[1].override=[null,40];people[1].high=40;if(savedPlan)savedPlan.stale=true}
  return Response.json({source:{people,length:31,month:'2027-01'},saved:savedPlan})
 }
 return Response.json({people,months:[],open:false})
})
const b=adminPage.el
b.auth.onsubmit({preventDefault(){}});await tick()
await b.openPlan.onclick();assert(!b.planner.hidden);assert.match(b.overview.textContent,/未提出：職員18/)
await b.make.onclick();assert.equal(b.storePlan.disabled,false);await b.storePlan.onclick()
assert.equal(savedPlan.grid.flat().filter(Boolean).length,186)
assert(!savedPlan.grid[0].includes(people[0].id));assert(!savedPlan.grid[1].includes(people[2].id))
assert(!savedPlan.grid.flat().includes(people[18].id))
assert(savedPlan.grid.flat().reduce((n,x,k)=>n+(x===people[1].id?(k%2 && !(k%6===3 && [0,1,4].includes((5+Math.floor(k/6))%7))?6:8):0),0)<=48)
await b.openPlan.onclick();assert.match(b.planNote.textContent,/保存済み/)
assert(!b.excelPlan.disabled)
adminPage.ctx.confirm=()=>false
await b.confirmPlan.onclick();assert(!savedPlan.confirmed)
adminPage.ctx.confirm=()=>true
await b.confirmPlan.onclick()
assert(savedPlan.confirmed&&b.make.disabled&&b.storePlan.disabled&&b.ruleSave.disabled)
assert(!b.excelPlan.disabled)
await b.openPlan.onclick();assert.match(b.planNote.textContent,/確定済み/)
savedPlan.stale=true
await b.openPlan.onclick();assert(!b.excelPlan.disabled)
await b.confirmPlan.onclick();assert(!savedPlan.confirmed&&b.excelPlan.disabled&&b.confirmPlan.disabled)
assert(!b.make.disabled)
savedPlan.stale=false
await b.openPlan.onclick()
b.member.value=people[1].id;b.scope.value='month';b.member.onchange()
b.high.value='40';await b.ruleSave.onclick();assert.match(b.planNote.textContent,/閲覧専用/)
await b.make.onclick();conflict=true;await b.storePlan.onclick();assert.match(b.feedback.textContent,/未保存/)
console.log('PASS planning, carry, limits, paid leave, missing worker, save, resume, stale, revision conflict')

const engine=fs.readFileSync(new URL('../night/admin.html',import.meta.url),'utf8').split('const shifts=')[1].split('let planning=')[0]
vm.runInNewContext('const shifts='+engine+`
 const roster=planningStaff({length:28,people:[{name:'test',prefs:{1:'E',2:'L'},high:14}]})
 const result=build(roster,'2027-02')
 assert.equal(result.worked[0],14)
 assert.equal(result.plan[0][0],0)
 assert.equal(result.plan[1][1],0)
 assert(result.problems.includes('1日 A棟 遅番 不足'))
 assert(result.problems.includes('2日 A棟 早番 不足'))
`,{assert})
console.log('PASS early/late labels and shift-hour totals')

vm.runInNewContext('const shifts='+engine+`
 const month='2027-01' // starts on Friday
 for(let d=0;d<31;d++){
  const extended=[2,3,6].includes(d%7)
  const expected=extended?8:6
  assert.deepEqual([0,1,2,3,4,5].map(k=>shiftHours(month,d,k)),[8,6,8,expected,8,6])
  const staff=planningStaff({length:31,people:[6,6,8].map(high=>({prefs:{[d+1]:'L'},high}))})
  const result=build(staff,month)
  assert.equal(result.worked.reduce((a,b)=>a+b),12+expected)
  if(extended)assert.equal(result.plan[d][3],2)
  const manual=Array.from({length:31},()=>Array(6).fill(null))
  manual[d][3]=0
  assert.equal(inspect(staff,manual,month).problems.some(x=>x.includes('上限超過')),extended)
 }
 assert.equal(shiftHours('2024-02',28,3),8)
 assert.equal(shiftHours('2027-02',0,3),8)
`,{assert})
console.log('PASS B late on Sun/Mon/Thu, limits, manual edits, leap day and month boundary')

for(const length of [28,29,30,31]){
 const month=({28:'2027-02',29:'2024-02',30:'2027-04',31:'2027-01'})[length]
 const grid=Array.from({length},()=>[people[0].id,people[1].id,null,people[3].id,null,null])
 const source={month,length,people:people.map((p,i)=>({...p,name:i?p.name:'=A&B<1>'}))}
 for(const confirmed of [null,'2027-01-01']){
  const {filename,blob}=adminPage.ctx.nightBook({grid,source,confirmed})
  assert(!filename.includes('仮案')&&!filename.endsWith('_.xlsx'))
  assert.equal(filename.endsWith('_確定版.xlsx'),!!confirmed)
  const buf=Buffer.from(await blob.arrayBuffer())
  assert.equal(buf.readUInt32LE(0),0x04034b50)
  const xml=buf.toString()
  assert.doesNotMatch(xml,/仮案|【】/)
  assert.equal(xml.includes('【確定版】'),!!confirmed)
  for(const text of ['=A&amp;B&lt;1&gt;','勤務表2','22:00\n10:00','22:00\n8:00','18:45\n6:45','有給','orientation="landscape"'])assert(xml.includes(text))
  if(process.env.NIGHT_TEST_DIR)fs.writeFileSync(process.env.NIGHT_TEST_DIR+'/'+filename,buf)
 }
}
console.log('PASS confirmation, cancellation, unlock, stale protection, 8 XLSX exports')

vm.runInContext(fs.readFileSync(new URL('../night/v15-format.js',import.meta.url),'utf8'),adminPage.ctx)
for(const [month,length] of [['2027-01',31],['2028-02',29],['2027-02',28],['2027-04',30]]){
 const codes=Object.fromEntries(people.map((p,i)=>[p.id,String(i+1).padStart(4,'0')]))
 const grid=Array.from({length},()=>[people[0].id,people[1].id,null,people[3].id,null,null])
 const source={month,length,people:people.map((p,i)=>({...p,name:i?p.name:'=A&B<1>'}))}
 assert.throws(()=>adminPage.ctx.v15Book({grid,source}),/職員番号/)
 for(const confirmed of [null,'2027-01-01']){
  const {filename,blob}=adminPage.ctx.v15Book({grid,source,confirmed,codes})
  const xml=Buffer.from(await blob.arrayBuffer()).toString()
  for(const token of ['name="勤務表"','0001','公休','有休','=A&amp;B&lt;1&gt;','22:00\n10:00','22:00\n8:00','18:45\n6:45','orientation="landscape"','<brk id="27"'])assert(xml.includes(token),token)
  assert.doesNotMatch(xml,/仮案|【】/)
  assert.equal(xml.includes('【確定版】'),!!confirmed)
  assert(!xml.includes('sheet2.xml'))
  assert(!xml.includes('作業!'))
  assert(!filename.includes('仮案')&&!filename.endsWith('_.xlsx'))
  assert.equal(filename.endsWith('_確定版.xlsx'),!!confirmed)
 }
}
console.log('PASS V15 28-31 days, codes, paid leave, extended hours, manual breaks, draft and confirmed')

vm.runInNewContext('const shifts='+engine+`
 const staff=planningStaff({length:31,people:[0,1,2].map(id=>({id,prefs:{1:'E',2:'E'}}))})
 const rows=[[0,null,1,null,2,null],[0,null,1,null,2,null]]
 rotateNight(staff,rows,'2027-01')
 for(const k of [0,2,4])assert.notEqual(rows[0][k],rows[1][k])
 const first=[[0,null,1,null,2,null]]
 rotateNight(staff,first,'2027-01',new Map([[0,0],[1,1],[2,2]]))
 for(const k of [0,2,4])assert.notEqual(first[0][k],k>>1)
 const limited=planningStaff({length:31,people:[{prefs:{2:'L',3:'L'},high:12},{prefs:{2:'L',3:'L'},low:14}]})
 const late=[Array(6).fill(null),[null,0,null,1,null,null],[null,0,null,1,null,null]]
 rotateNight(limited,late,'2027-01')
 assert.deepEqual(inspect(limited,late,'2027-01').worked,[12,14])
`,{assert})
console.log('PASS night building rotation, month boundary and extended late shift limits')
