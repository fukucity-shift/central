'use strict'
// One independent opt-in per admin screen. Persist only the rotating refresh
// credential, never the password, staff data or access JWT.
function adminSession(kind,base,apiKey,install,resetScreen,notify){
 const el=id=>document.getElementById(id)
 const key='central:admin:'+kind+':session:v1'
 const mailKey=kind==='day'?'central:admin:email:v1':'central:admin:night:email:v1'
 const read=k=>{try{return localStorage.getItem(k)}catch{return null}}
 const record=()=>{
  try{
   const obj=JSON.parse(read(key))
   if(obj&&typeof obj.id==='string'&&obj.id&&typeof obj.refresh==='string'&&obj.refresh)return obj
  }catch{}
  return null
 }
 const remove=k=>{try{localStorage.removeItem(k)}catch{}}
 let id='',until=0,flight=null,epoch=0
 function initialize(){
  const email=read(mailKey)
  el('email').value=email||''
  el('rememberEmail').checked=!!email
  el('keepLogin').checked=!!record()
 }
 initialize()
 el('rememberEmail').onchange=()=>{if(!el('rememberEmail').checked)remove(mailKey)}
 el('keepLogin').onchange=()=>{if(!el('keepLogin').checked)remove(key)}
 function write(r){
  if(!r.refresh_token||!r.access_token)throw Error('ログイン情報が無効です。')
  localStorage.setItem(key,JSON.stringify({id,refresh:r.refresh_token}))
  until=(Number(r.expires_at)*1000||Date.now()+Number(r.expires_in||3600)*1000)-60000
 }
 function save(r,email){
  remove(key);remove(mailKey);id=''
  try{
   if(el('rememberEmail').checked)localStorage.setItem(mailKey,email)
   if(el('keepLogin').checked){
    id=crypto.randomUUID()
    write(r)
   }
  }catch{
   id='';el('keepLogin').checked=false
   notify('ログインしましたが、ブラウザの設定により記憶できませんでした。')
  }
 }
 function end(){
  if(id&&record()?.id===id)remove(key)
  id='';until=0;epoch++
  el('keepLogin').checked=false
 }
 function forget(){
  end();remove(mailKey)
  el('rememberEmail').checked=false;el('email').value=''
 }
 function inactive(){
  id='';epoch++;until=0;flight=null
  resetScreen()
 }
 function invalid(){
  end();resetScreen()
  throw Error('ログインの有効期限が切れました。再度ログインしてください。')
 }
 async function renew(){
  if(!id)return
  if(record()?.id!==id)invalid()
  if(Date.now()<until)return
  if(flight)return flight
  const start=epoch
  const rotate=async()=>{
   if(start!==epoch)throw Error('ログイン状態が変わりました。')
   const saved=record()
   if(saved?.id!==id)invalid()
   const res=await fetch(base+'/auth/v1/token?grant_type=refresh_token',{
    method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
    headers:{apikey:apiKey,'Content-Type':'application/json'},
    body:JSON.stringify({refresh_token:saved.refresh}),signal:AbortSignal.timeout(20000)
   })
   if(start!==epoch)throw Error('ログイン状態が変わりました。')
   if([400,401,403].includes(res.status))invalid()
   if(!res.ok)throw Error('ログインを再開できません。通信状況を確認してください。')
   const r=await res.json()
   if(start!==epoch||record()?.id!==id)throw Error('ログイン状態が変わりました。')
   try{write(r);install(r)}catch{invalid()}
  }
  flight=globalThis.navigator?.locks?.request(key,rotate)??rotate()
  try{await flight}finally{if(start===epoch)flight=null}
 }
 function restore(run,load){
  const resume=()=>{
   initialize()
   const saved=record()
   if(!saved)return
   run(async()=>{
    id=saved.id;until=0
    try{await renew();await load()}
    catch(e){inactive();throw e}
   })
  }
 window.addEventListener('pagehide',inactive)
 window.addEventListener('pageshow',e=>{if(e.persisted)resume()})
 window.addEventListener('storage',e=>{
  if((!e.key||e.key===key)&&id&&record()?.id!==id){
   inactive();initialize();notify('別の画面でログイン状態が変更されました。')
  }
 })
 resume()
 }
 return {save,renew,restore,end,forget}
}
