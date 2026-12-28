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
 replaceChildren(...a){this.children=a}reset(){}setAttribute(){}
}
function page(name,fetch){
 const h=fs.readFileSync(new URL('../night/'+name+'.html',import.meta.url),'utf8')
 const el=Object.fromEntries([...h.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new E('div')]))
 const ctx={document:{getElementById:k=>el[k],createElement:t=>new E(t),querySelectorAll:()=>[]},fetch,location:{hash:'',href:origin+'/central/night/admin.html'},localStorage:{getItem(){},setItem(){}},sessionStorage:{getItem(){},setItem(){}},Option:function(t,v){this.value=v},confirm:()=>true,URLSearchParams,URL,AbortSignal,addEventListener(){}}
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(h.split('<script>')[1].split('</script>')[0]+';window.testing='+ (name==='index'?'{connect}':'{load}'),ctx)
 return {el,ctx}
}
const {ctx,el}=page('index',(url,o)=>api(new Request(url,{...o,headers:{...o.headers,origin}})))
await ctx.testing.connect(entry)
assert.equal(el.staff.children.length,2)
el.staff.value=id;el.pin.value='0123';await el.loginForm.onsubmit({preventDefault(){}})
assert.equal(el.choices.children.length,4)
for(let k=0;k<4;k++){
 el.choices.children[k].onclick()
 const buttons=el.cal.children.filter(x=>x.tag==='button')
 assert.equal(buttons.length,29);buttons[k].onclick()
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
await a.get.onclick();assert.equal(a.invite.value,origin+'/central/night/index.html#entry='+entry)
console.log('PASS night gateway, shared identity, 29 days, 4 options, submit, signout, admin PIN protection, invitation and month controls')
