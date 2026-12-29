'use strict'
;(()=>{
 const api=window.wishAdmin
 const el=id=>document.getElementById('proxy'+id)
 const dialog=el('Dialog'),staff=el('Staff'),editor=el('Editor'),msg=el('Message')
 let context,data,prefs,notes,choice,day,dirty=false,pending=false,epoch=0
 const labels={E:'早番',L:'遅番',N:'通常希',X:'ヤンキース勤務',Y:'両方可',休:'希望休',有:'有給'}
 function options(info){
  if(info.kind==='night')return ['E','L','Y','有']
  if(info.flexible)return ['E','L','Y','有']
  return [...(['employee','deputy','part'].includes(info.role)?['E','L']:[]),
   ...(['employee','deputy'].includes(info.role)?['N']:[]),...(info.role==='deputy'?['X']:[]),'休','有']
 }
 function message(s,error=false){msg.textContent=s;msg.className=error?'err':''}
 function clean(){
  epoch++;pending=dirty=false;data=context=prefs=notes=null
  dialog.close();editor.hidden=true;staff.replaceChildren()
  for(const k of ['Choices','Calendar','Summary','Message','Title','Hint','DayLabel'])el(k).replaceChildren()
  el('Note').value=el('Monthly').value=''
 }
 window.closeAdminWish=clean
 function allowExit(){return !pending&&(!dirty||confirm('代理入力に未保存の変更があります。破棄しますか？'))}
 el('Close').onclick=()=>{if(allowExit())clean()}
 dialog.oncancel=e=>{e.preventDefault();el('Close').onclick()}
 window.addEventListener('beforeunload',e=>{if(dirty||pending){e.preventDefault();e.returnValue=''}})
 function controls(){
  el('Body').inert=pending
  el('Close').disabled=pending
  el('Read').disabled=!staff.value||!!data
  staff.disabled=!!data
 }
 el('Open').onclick=()=>{
  const c=api.context()
  if(!c||!c.month||!c.people.length)return alert('対象月と職員を確認してください。未保存の勤務表がある場合は先に保存してください。')
  context=c
  el('Title').textContent=c.month+'　'+(api.kind==='day'?'日勤':'夜勤')+' 希望の代理入力'
  staff.replaceChildren(new Option('職員を選択',''),...c.people.map(p=>new Option(p.name,p.id)))
  message('職員を選んで現在の希望を確認してください。')
  controls();dialog.showModal()
 }
 staff.onchange=controls
 function button(text,value,fn){
  const b=document.createElement('button')
  b.type='button';b.textContent=text;b.dataset.value=value;b.onclick=fn;return b
 }
 function selectDate(i){
  day=i
  el('DayLabel').textContent=day+'日の備考'
  el('Note').value=notes[day]||''
 }
 function render(){
  const {info}=data
  const choices=el('Choices'),cal=el('Calendar')
  choices.replaceChildren();cal.replaceChildren()
  const menu=options(info)
  const title=k=>info.kind==='day'&&k==='E'?'午前希':info.kind==='day'&&k==='L'?'午後希':labels[k]
  for(const k of [...menu,'','memo']){
   const b=button(k==='memo'?'備考のみ':k?title(k):'空欄に戻す',k,()=>{choice=k;render()})
   b.setAttribute('aria-pressed',String(choice===k));choices.append(b)
  }
  const [y,m]=context.month.split('-').map(Number),first=new Date(y,m-1,1).getDay(),n=new Date(y,m,0).getDate()
  for(const w of '日月火水木金土'){const h=document.createElement('span');h.textContent=w;cal.append(h)}
  for(let i=0;i<first;i++)cal.append(document.createElement('span'))
  for(let i=1;i<=n;i++){
   const k=prefs[i]||'',label=k==='X'?'ヤ勤務':k==='Y'?'両可':title(k)||''
   const b=button(i+'\n'+label+(notes[i]?'＊':''),k,()=>{
    selectDate(i)
    if(choice!=='memo'){
     const next=k===choice?'':choice
     if(k&&k!==next&&['休','有','X'].includes(k)&&!confirm(i+'日の「'+title(k)+'」を変更しますか？')){render();return}
     if(next)prefs[i]=next;else delete prefs[i]
     dirty=true
    }
    render()
   })
   b.setAttribute('aria-label',i+'日 '+(title(k)||'空欄')+(notes[i]?' 備考あり':''))
   b.setAttribute('aria-pressed',String(i===day));cal.append(b)
  }
  el('Summary').textContent=menu.map(k=>title(k)+' '+Object.values(prefs).filter(x=>x===k).length+'日').join(' ／ ')
 }
 el('Note').oninput=()=>{if(el('Note').value.trim())notes[day]=el('Note').value;else delete notes[day];dirty=true;render()}
 el('Monthly').oninput=()=>{dirty=true}
 async function perform(op,extra,success){
  if(pending)return
  const start=epoch
  pending=true;controls();message('確認中…')
  try{
   const result=await api.call({kind:api.kind,op,payload:{month:context.month,staff:staff.value,...extra}})
   if(start!==epoch)return
   if(result.error)throw Error(result.error)
   await success(result)
  }catch(e){if(start===epoch)message(e.message||'通信できません。再読み込みしてください。',true)}
  finally{if(start===epoch){pending=false;controls()}}
 }
 el('Read').onclick=()=>perform('read',{},result=>{
  data=result
  const {record:r,info}=data
  prefs={...r?.preferences};notes={...r?.day_notes}
  choice='memo';selectDate(1)
  el('Monthly').value=r?.notes||''
  el('Monthly').maxLength=api.kind==='night'?1000:4000;el('Note').maxLength=api.kind==='night'?300:500
  el('Hint').textContent=(info.blank?'空欄＝出勤可能（勤務条件による）':'空欄＝出勤不可')+'。区分を選んで日付を押してください。同じ区分をもう一度押すと空欄に戻ります。＊は備考あり。'
  message(info.name+' さん　'+(r?.submitted_at?'提出済み':r?'下書きあり':'未入力')+(data.open?' ／ 受付中':' ／ 受付終了・管理者のみ編集可'))
  editor.hidden=false;render()
 })
 function save(submit){
  if(!data||pending)return
  const {info,record:r}=data
  const action=submit?'提出済みにします。':r?.submitted_at?'下書きに戻し、自動作成の対象から外します。':'下書きとして保存します。'
  if(!confirm(el('Title').textContent+'\n'+info.name+' さん\n'+el('Summary').textContent+'\n'+
   (r?'現在の'+(r.submitted_at?'提出内容':'下書き')+'を上書きします。\n':'')+action+'\n保存済みの勤務案は再作成が必要になる場合があります。よろしいですか？'))return
  return perform('save',{info,preferences:prefs,day_notes:notes,notes:el('Monthly').value,
    submit,expected:r?.updated_at??null,overwrite:!!r},async result=>{
   if(!result.ok)throw Error('保存結果を確認してください。')
   clean()
   await api.done(info.name+' さんの希望を'+(submit?'代理提出しました。':'下書き保存しました。'))
  })
 }
 el('Draft').onclick=()=>save(false)
 el('Submit').onclick=()=>save(true)
})()
