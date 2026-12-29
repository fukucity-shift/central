const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{webcrypto,createHash}=require('node:crypto')
const read=name=>fs.readFileSync(require('node:path').join(__dirname,'..',name),'utf8')
const helper=read('admin-session.js')
const admin='00000000-0000-4000-8000-000000000001'
const access='a.'+Buffer.from(JSON.stringify({sub:admin,amr:[{method:'password'}],aal:'aal1'})).toString('base64url')+'.x'
const db=new Map(),localStorage={getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)}
let expired=false,denied=false,n=0
async function fetch(url,opts){
 const json=Response.json
 if(url.includes('/token?')){
  if(url.includes('refresh_token')){
   assert(JSON.parse(opts.body).refresh_token.startsWith('test-'))
   if(expired)return json({},{status:400})
  }
  return json({access_token:access,refresh_token:'test-'+(++n),expires_in:3600})
 }
 assert.equal(opts.headers.Authorization,'Bearer '+access)
 if(url.endsWith('/user'))return json({id:admin})
 if(url.includes('app_accounts'))return json([{account_role:'admin',user_id:admin,active:!denied}])
 if(url.includes('central_night_admin'))return denied?json({},{status:403}):json({people:[],open:false,months:[]})
 return json([])
}
class E{
 click(){if(this.tag==="a")downloaded=this.download}
 constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.className='';this.hidden=false;this.disabled=false;this.listeners={};this.style={}}
 append(...xs){this.children.push(...xs)} add(x){this.append(x)} replaceChildren(...xs){this.children=xs} setAttribute(k,v){this[k]=v} removeAttribute(k){delete this[k]} reset(){} reportValidity(){return true} addEventListener(k,fn){this.listeners[k]=fn} get valueAsNumber(){return +this.value}
 createTHead(){let x=new E('thead');this.append(x);return x} createTBody(){let x=new E('tbody');this.append(x);return x} insertRow(){let x=new E('tr');this.append(x);return x} insertCell(){let x=new E('td');this.append(x);return x}
 querySelectorAll(tag){return this.children.flatMap(x=>typeof x==='object'?[...(x.tag===tag?[x]:[]),...x.querySelectorAll(tag)]:[])}
 get options(){return this.children}
}
function open(day){
 const html=read(day?'admin.html':'night/admin.html')
 assert(html.includes('sha384-'+createHash('sha384').update(helper).digest('base64')))
 const el=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(x=>[x[1],new E()]))
 const document={getElementById:id=>el[id],createElement:tag=>new E(tag),querySelectorAll:()=>[]}
 function Option(text,value){const x=new E('option');x.textContent=text;x.value=value;return x}
 const ev={}
 const ctx={document,Option,crypto:webcrypto,TextEncoder,TextDecoder,fetch,AbortSignal,Blob,URL,localStorage,atob,addEventListener:(k,f)=>(ev[k]??=[]).push(f),confirm:()=>true,setTimeout,clearTimeout}
 ctx.window=ctx;vm.createContext(ctx)
 vm.runInContext(helper,ctx)
 vm.runInContext(html.split('<script>')[1].split('</script>')[0],ctx)
 return {el,ev,ctx}
}
const wait=()=>new Promise(r=>setTimeout(r,25))
async function test(day){
 const key='central:admin:'+(day?'day':'night')+':session:v1'
 let tab=open(day),msg=day?'message':'feedback'
 async function login(email,keep){
  const e=tab.el
  e.email.value='example@test.invalid';e[day?'password':'pw'].value='private-password'
  e.keepLogin.checked=keep;e.rememberEmail.checked=email
  e[day?'loginform':'auth'].onsubmit({preventDefault(){}})
  await wait()
  assert(e.login.hidden,e[msg].textContent)
  assert(!JSON.stringify([...db]).includes('private-password'))
  assert(!JSON.stringify([...db]).includes(access))
 }
 await login(false,false);assert(!db.has(key))
 tab=open(day);await wait();assert(!tab.el.login.hidden)
 await login(true,false);tab=open(day);await wait()
 assert(!tab.el.login.hidden);assert.equal(tab.el.email.value,'example@test.invalid')
 await login(true,true)
 const saved=db.get(key);assert(saved)
 tab.ev.pagehide.forEach(f=>f({}));tab=open(day);await wait()
 assert(tab.el.login.hidden,tab.el[msg].textContent)
 assert.notEqual(db.get(key),saved)
 const second=open(day);await wait();assert(second.el.login.hidden)
 tab.el.logout.onclick();await wait()
 second.ev.storage.forEach(f=>f({key}))
 assert(!second.el.login.hidden&&!tab.el.login.hidden&&!db.has(key))
 tab=open(day);assert.equal(tab.el.email.value,'')
 await login(false,true);expired=true;tab=open(day);await wait();expired=false
 assert(!tab.el.login.hidden&&!db.has(key))
 await login(false,true);denied=true;tab=open(day);await wait();denied=false
 assert(!tab.el.login.hidden&&!db.has(key))
 tab.el.keepLogin.checked=false;tab.el.keepLogin.onchange()
 await login(false,true)
 console.log('PASS',day?'day':'night','opt-in, email only, rotation, logout across tabs, expiration and access revocation')
}
;(async()=>{await test(true);await test(false);assert.equal(db.size,2)})().catch(e=>{console.error(e);process.exitCode=1})
