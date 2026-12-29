const fs=require('fs'),assert=require('node:assert/strict'),vm=require('vm'),{webcrypto}=require('crypto');
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),admin=uid(100),periods=[{id:uid(101),month_start:'2027-01-01',shift_kind:'day',submission_deadline:null,is_open:true},{id:uid(102),month_start:'2027-02-01',shift_kind:'day',submission_deadline:null,is_open:true}];
const roles=['director','deputy','service','employee','employee','employee',...Array(10).fill('part'),'island'];
const staff=roles.map((role,i)=>({id:uid(i+1),staff_code:'C'+(i+1),display_name:'架空'+(i+1),active:true}));
const cfg=roles.map((role,i)=>({staff_id:uid(i+1),blank_means_available:i!==9,settings:{role,duty:i===8?'first':'both',...(i===7?{early_building:'C',late_building:'C'}:{})}}));
const sub=periods.flatMap((p,pi)=>roles.map((role,i)=>({period_id:p.id,staff_id:uid(i+1),submitted_at:'2026-12-20T01:00:00Z',updated_at:'2026-12-20T01:00:00Z',preferences:i===9?Object.fromEntries(Array.from({length:pi?28:31},(_,j)=>[j+1,'Y']).filter(([d])=>d!==(pi?11:14))):i===3?{[pi?11:14]:'休'}:i===6?{[pi?11:14]:'有'}:i===7?{[pi?11:14]:'L'}:{},monthly_settings:{},notes:''})));
const events=[],saved=new Map(),writes=[],confirmations=[];let fail=false,hold=0,dialogAccept=true,lostResponse=false;
let downloaded,exportBlob;
class E{
 click(){if(this.tag==="a")downloaded=this.download}
 constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.className='';this.hidden=false;this.disabled=false;this.listeners={};this.style={}}
 append(...xs){this.children.push(...xs)} add(x){this.append(x)} replaceChildren(...xs){this.children=xs} setAttribute(k,v){this[k]=v} removeAttribute(k){delete this[k]} reset(){} reportValidity(){return true} addEventListener(k,fn){this.listeners[k]=fn} get valueAsNumber(){return +this.value}
 createTHead(){let x=new E('thead');this.append(x);return x} createTBody(){let x=new E('tbody');this.append(x);return x} insertRow(){let x=new E('tr');this.append(x);return x} insertCell(){let x=new E('td');this.append(x);return x}
 querySelectorAll(tag){return this.children.flatMap(x=>typeof x==='object'?[...(x.tag===tag?[x]:[]),...x.querySelectorAll(tag)]:[])}
 get options(){return this.children}
}
const html=fs.readFileSync(require('path').join(__dirname,'../admin.html'),'utf8'),script=html.split('<script>')[1].split('</script>')[0];
new Function(script);
async function fetchMock(url,opts){
 const u=new URL(url),path=u.pathname,params=u.searchParams,m=opts.method,data=opts.body?JSON.parse(opts.body):null;
 const reply=(json,status=200)=>({ok:status>=200&&status<300,status,text:async()=>JSON.stringify(json)});
 if(path.endsWith('/shift_periods')){
  if(m==='POST'){
   assert.deepEqual(data,{month_start:'2027-03-01',shift_kind:'day',is_open:true,submission_deadline:null});
   assert.equal(opts.headers.Prefer,'return=representation');
   if(remote.some(p=>p.month_start===data.month_start))return reply({},409);
   remote.push({...data,id:uid(105)});return reply([remote.at(-1)])
  }
  assert.equal(m,'PATCH');assert.equal(params.get('shift_kind'),'eq.day');
  assert.equal(params.get('submission_deadline'),'is.null');
  assert.equal(opts.headers.Prefer,'return=representation');
  const p=remote.find(p=>params.get('id')==='eq.'+p.id&&params.get('month_start')==='eq.'+p.month_start&&params.get('is_open')==='eq.'+p.is_open);
  if(!p)return reply([]);
  assert.deepEqual(data,p.is_open?{is_open:false}:{is_open:true,submission_deadline:null});
  Object.assign(p,data);return reply([p])
 }
 if(path.endsWith('/central_day_print_layout')){
  assert.equal(data.p_revision,saved.get(data.p_period).roster_data.revision)
  return reply({legend:{},exclude:[]})
 }
 if(path.endsWith('/day_roster_events'))return reply(events);
 if(path.endsWith('/staff'))return reply(staff);
 if(path.endsWith('/staff_shift_settings'))return reply(cfg);
 if(path.endsWith('/shift_submissions'))return reply(sub.filter(s=>!params.has('period_id')||params.get('period_id')==='eq.'+s.period_id));
 if(path.endsWith('/shift_rosters')){
  const pid=params.get('period_id')?.slice(3)||data?.period_id;
  if(m==='GET')return reply(saved.has(pid)?[saved.get(pid)]:[]);
  if(fail)return reply({message:'mock failure'},503);
  if(hold)await new Promise(r=>setTimeout(r,hold));
  assert.equal(opts.headers.Prefer,'return=representation');assert.equal(opts.headers.Authorization,'Bearer mock');
  if(m==='POST'&&saved.has(pid))return reply({message:'duplicate'},409);
  if(m==='PATCH'&&(!saved.has(pid)||params.get('roster_data->>revision')!=='eq.'+saved.get(pid).roster_data.revision))return reply([]);
  const d=data.roster_data,old=saved.get(pid)?.roster_data;
  if(d.lock_action){
   assert.equal(d.expected_revision,old.revision);
   const action=d.lock_action;
   delete d.lock_action;delete d.expected_revision;
   events.unshift({action,actor_id:admin,happened_at:data.updated_at,snapshot:structuredClone(d)})
  }else if(old?.status==='final')return reply({},403);
  assert.equal(data.roster_data.period_id,pid);const row={period_id:pid,roster_data:data.roster_data,updated_at:data.updated_at};
  saved.set(pid,row);writes.push({method:m,pid,data:structuredClone(data.roster_data)});if(lostResponse){lostResponse=false;throw Error('mock response lost after commit')}return reply([row],m==='POST'?201:200);
 }
 throw Error('Unexpected URL '+path)
}
const remote=periods.map(p=>({...p}));
const clone=x=>JSON.parse(JSON.stringify(x));
function tab(){
 const el=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(x=>[x[1],new E()]));
 const document={getElementById:id=>el[id],createElement:tag=>new E(tag),querySelectorAll:()=>[]};
 function Option(text,value){const x=new E('option');x.textContent=text;x.value=value;return x}
 const ctx={document,Option,console,crypto:webcrypto,TextEncoder,TextDecoder,fetch:fetchMock,AbortSignal,Blob,URL:class extends URL{static createObjectURL(blob){exportBlob=blob;return URL.createObjectURL(blob)}},localStorage:{getItem:()=>null},addEventListener:()=>{},confirm:m=>{confirmations.push(m);return dialogAccept},alert:()=>{},setTimeout,clearTimeout,periods,admin};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../admin-session.js'),'utf8'),ctx);vm.runInContext(script.replace(/\}\)\(\);\s*$/,`window.test={state:()=>({c:roster,A,S,W,F,assignments,N}),select:id=>{$('detailMonth').value=periods.find(p=>p.id===id).month_start.slice(0,7);preparePlan()},start:()=>{access='mock';userId=admin;periodRows=periods;},render,live};})();`),ctx);
 for(const file of ['day-format.js','day-excel.js'])vm.runInContext(fs.readFileSync(require('path').join(__dirname,'..',file),'utf8'),ctx)
 ctx.test.start();
 return {ctx,el,select:id=>ctx.test.select(id),state:()=>ctx.test.state(),status:()=>el.rosterStatus.textContent,plan:()=>clone(ctx.test.state().A),jobs:()=>clone(ctx.test.state().assignments),make:()=>el.makePlan.onclick(),open:()=>el.openRoster.onclick(),retry:()=>el.retryRoster.onclick()};
}
async function waitFor(fn,label){for(let t=0;t<300;t++){if(fn())return;await new Promise(r=>setTimeout(r,15))}throw Error('timeout '+label)}
const status=(p,re)=>waitFor(()=>re.test(p.status()),p.status()+' -> '+re),waitSave=p=>status(p,/自動保存しました/);
function change(p,i=20){
 const cells=p.el.planTable.querySelectorAll('select'),item=cells.slice(i).find(e=>!e.disabled&&e.options.some(x=>x.value!==e.value));
 assert(item);item.value=item.options.find(x=>x.value!==item.value).value;item.onchange()
}
(async()=>{
 assert.match(html,/<input type="month"[^>]*id="detailMonth"/);
 const calendar=tab(),picker=calendar.el.detailMonth;
 picker.value='2027-03';picker.onchange();
 assert(calendar.el.planner.hidden&&calendar.el.proxyOpen.hidden);
 assert.match(calendar.el.detailSummary.textContent,/2027-03.*受付開始前/);
 assert.equal(calendar.el.dayToggle.textContent,'受付を開始する');
 assert.equal(remote.length,2);
 dialogAccept=false;await calendar.el.dayToggle.onclick();assert.equal(remote.length,2);
 dialogAccept=true;await calendar.el.dayToggle.onclick();assert.equal(remote.length,3);
 await status(calendar,/保存済みの案はありません/);
 assert.equal(calendar.state().c.p.id,uid(105));
 assert.equal(calendar.el.dayToggle.textContent,'受付を締め切る');
 picker.value='';picker.onchange();assert(calendar.el.dayToggle.hidden&&calendar.el.planner.hidden);
 periods.splice(periods.findIndex(x=>x.id===uid(105)),1);
 periods.sort((a,b)=>a.id.localeCompare(b.id));remote.pop();confirmations.length=0;
 console.log('PASS day calendar, preview only, cancel, explicit open, clear');
 const p=tab();p.select(periods[0].id);await status(p,/保存済みの案はありません/);await p.make();await waitSave(p);
 assert.match(p.el.prevStatus.textContent,/2026-12 未保存。当月のみ判定/);assert.equal(writes.length,1);assert.equal(writes[0].method,'POST');assert.equal(saved.size,1);
 const original=clone([...saved]),beforeSub=clone(sub);
 dialogAccept=false;await p.el.dayToggle.onclick();assert(remote[0].is_open);
 dialogAccept=true;await p.el.dayToggle.onclick();assert(!remote[0].is_open&&remote[1].is_open);
 assert.equal(p.el.dayToggle.textContent,'受付を再開する');
 await p.el.dayToggle.onclick();assert(remote[0].is_open);assert.equal(p.el.dayToggle.textContent,'受付を締め切る');
 remote[0].is_open=false;await p.el.dayToggle.onclick();assert(p.el.dayToggle.hidden);assert.match(p.el.message.textContent,/再読み込み/);
 delete periods[0].unknown;remote[0].is_open=true;confirmations.length=0;
 assert.deepEqual([...saved],original);assert.deepEqual(sub,beforeSub);
 console.log('PASS day intake cancellation, close, reopen, month isolation, stale update and preserved data');
 const first=saved.get(periods[0].id).roster_data;assert.equal(first.people.length,17);
 assert.equal(first.people[3].shifts[13],'休');assert.equal(first.people[6].shifts[13],'有');assert.equal(first.people[9].shifts[13],'休');assert.equal(first.people[7].shifts[13],'CL');assert.equal(first.people.filter(r=>!['休','有'].includes(r.shifts[13])).length,14);
 assert.deepEqual(p.plan(),first.people.map(r=>r.shifts));
 const oldJobs=p.jobs(),oldPlan=p.plan(),p2=tab();p2.select(periods[0].id);await status(p2,/保存済みの案を復元/);assert.deepEqual(p2.plan(),oldPlan);assert.deepEqual(p2.jobs(),oldJobs);assert.equal(writes.length,1);
 console.log('PASS initial save + exact restore of shifts and duty assignments');
 hold=100;change(p);change(p,40);await waitSave(p);hold=0;
 assert.deepEqual(p.plan(),saved.get(periods[0].id).roster_data.people.map(r=>r.shifts));assert(writes.length>=2);assert.equal(confirmations.length,0);console.log('PASS sequential auto-saves and no prompt for editing same plan');
 const revision=saved.get(periods[0].id).roster_data.revision;change(p2);await status(p2,/別の画面で保存/);assert.equal(saved.get(periods[0].id).roster_data.revision,revision);assert(p2.el.copyExcel.disabled);
 p2.open();await status(p2,/保存済みの案を復元/);assert.deepEqual(p.plan(),p2.plan());console.log('PASS concurrent edit protected');
 fail=true;change(p);await status(p,/保存に失敗/);const local=p.plan();assert(!p.el.retryRoster.hidden);fail=false;p.retry();await waitSave(p);assert.deepEqual(saved.get(periods[0].id).roster_data.people.map(r=>r.shifts),local);console.log('PASS failed save and retry');
 const rv=saved.get(periods[0].id).roster_data.revision;dialogAccept=false;await p.make();assert.equal(saved.get(periods[0].id).roster_data.revision,rv);dialogAccept=true;await p.make();await waitSave(p);assert.notEqual(saved.get(periods[0].id).roster_data.revision,rv);console.log('PASS regeneration confirmation');
 p.select(periods[1].id);await status(p,/保存済みの案はありません/);await p.make();await waitSave(p);assert.equal(saved.size,2);
 p.select(periods[0].id);await status(p,/保存済みの案を復元/);assert.equal(p.plan()[0].length,31);console.log('PASS month isolation');
 sub.find(r=>r.period_id===periods[0].id&&r.staff_id===uid(1)).preferences['1']='休';const count=writes.length;
 p.select(periods[0].id);await status(p,/閲覧専用/);assert(p.el.copyExcel.disabled&&p.el.downloadPlan.disabled&&p.el.planTable.querySelectorAll('select').every(x=>x.disabled));assert.equal(writes.length,count);
 await p.make();await status(p,/最新の希望を読み込みました/);assert.equal(writes.length,count);await p.make();await waitSave(p);assert.equal(saved.get(periods[0].id).roster_data.people[0].shifts[0],'休');console.log('PASS stale data and explicit regeneration');
 // Source change during editing is detected before writing.
 const rev2=saved.get(periods[0].id).roster_data.revision;
 sub.find(r=>r.period_id===periods[0].id&&r.staff_id===uid(2)).preferences['2']='休';
 change(p,90);await status(p,/今回の修正は保存されませんでした/);assert.equal(saved.get(periods[0].id).roster_data.revision,rev2);assert(p.el.copyExcel.disabled);
 await p.make();await status(p,/最新の希望を読み込みました/);await p.make();await waitSave(p);
 console.log('PASS changed preferences detected before write');
 // If response is lost after committing, verify the exact new revision.
 lostResponse=true;change(p,110);await waitSave(p);assert.deepEqual(p.plan(),saved.get(periods[0].id).roster_data.people.map(r=>r.shifts));
 console.log('PASS timeout after successful write');
 const other=tab();other.select(periods[0].id);await status(other,/保存済みの案を復元/);
 await p.el.dayPrint.onclick();assert.equal(downloaded,'日勤勤務表_2027年1月.xlsx',p.status())
 assert.doesNotMatch(await exportBlob.text(),/仮案|【】/)
 assert.match(await exportBlob.text(),/<dataValidations count="4">/)
 assert.match(await exportBlob.text(),/sqref="B6:AF6 B8:AF8"/)
 assert.match(await exportBlob.text(),/hidden="1"/)
 assert.equal((await exportBlob.text()).includes('【確定版】'),false)
 const lock=()=>p.el.lockPlan.onclick(),savedPlan=p.plan(),n=writes.length;
 dialogAccept=false;await lock();assert.equal(writes.length,n);assert.match(confirmations.at(-1),/要確認 [0-9]+件/);dialogAccept=true;
 await lock();assert.match(p.status(),/確定済み/);
 assert(p.el.makePlan.disabled&&p.el.planTable.querySelectorAll('select').every(e=>e.disabled));
 assert(!p.el.copyExcel.disabled&&!p.el.downloadPlan.disabled);
 await p.el.dayPrint.onclick();assert.equal(downloaded,'日勤勤務表_2027年1月_確定版.xlsx',p.status())
 assert.doesNotMatch(await exportBlob.text(),/仮案|【】/)
 assert.match(await exportBlob.text(),/<dataValidations count="4">/)
 assert.match(await exportBlob.text(),/sqref="B6:AF6 B8:AF8"/)
 assert.match(await exportBlob.text(),/hidden="1"/)
 assert.equal((await exportBlob.text()).includes('【確定版】'),true)
 p.el.downloadPlan.onclick();assert.match(downloaded,/確定_2027-01/);
 await p.make();assert.equal(writes.length,n+1);
 change(other);await status(other,/別の画面/);assert.equal(writes.length,n+1);
 const resume=tab();resume.select(periods[0].id);await status(resume,/確定済み/);assert.deepEqual(resume.plan(),savedPlan);
 const next=tab();next.select(periods[1].id);await status(next,/保存済みの案を復元/);assert.match(next.el.prevStatus.textContent,/確定済み/);
 await lock();assert.match(p.status(),/解除しました/);change(p);await waitSave(p);await lock();
 await p.el.historyBtn.onclick();assert.equal(p.el.lockHistory.children.length,4);
 assert.match(p.el.lockHistory.children[1].children[1].textContent,/変更.* [1-9]/);
 const pref=sub[0].preferences;pref['3']='休';
 const late=tab();late.select(periods[0].id);await status(late,/確定後に希望/);
 assert(!late.el.downloadPlan.disabled&&!late.el.lockPlan.disabled);
 await late.el.lockPlan.onclick();assert.match(late.status(),/閲覧専用/);assert(late.el.lockPlan.disabled);
 delete pref['3'];
 console.log('PASS finalize, cancellation, conflict, locked export controls, previous month, unlock, history and stale inputs');
 // Changed staff ordering should not change hash or shift mapping.
 staff.reverse();const p3=tab();p3.select(periods[0].id);await status(p3,/保存済みの案を復元/);assert.deepEqual(p3.plan(),p.plan());
 console.log('PASS restore despite staff order change');
 const jan=saved.get(periods[0].id),feb=saved.get(periods[1].id);
 const person=(r,n)=>r.roster_data.people.find(x=>x.staff_id===uid(n));
 for(const n of [1,4,5,6]){
  person(jan,n).shifts.fill('休').fill('AE',27);
  person(feb,n).shifts.fill('休').fill('AE',0,1);
 }
 person(jan,5).shifts[30]='有';person(jan,6).shifts[30]='休';
 jan.roster_data.people.reverse();
 const issues=q=>q.el.issues.children.map(e=>e.textContent).join('\n');
 const q=tab();q.select(periods[1].id);await status(q,/保存済みの案を復元/);
 assert.match(q.el.prevStatus.textContent,/2027-01 .*17／17名/);
 assert.match(issues(q),/架空4 1月28日～2月1日（前月4日＋当月1日） 5連勤（4連勤上限を超過/);
 assert.match(issues(q),/架空1 1月28日～2月1日.*5連勤（3日勤務後/);
 assert.doesNotMatch(issues(q),/架空[56] 1月/);
 const cell=q.el.planTable.querySelectorAll('select')[q.state().S.findIndex(s=>s.id===uid(4))*28];
 cell.value='休';cell.onchange();assert.doesNotMatch(issues(q),/架空4 1月/);await waitSave(q);
 const director=q.el.planTable.querySelectorAll('select')[q.state().S.findIndex(s=>s.id===uid(1))*28+1];
 director.value='AE';director.onchange();await waitSave(q);
 assert.match(issues(q),/架空1 1月28日～2月2日.*6連勤（5連勤上限を超過/);
 person(jan,5).shifts[30]='AE';
 const janBefore=structuredClone(jan);
 await q.make();await waitSave(q);
 assert.equal(q.state().c.previous.rows.get(uid(5))[30],'AE');
 assert.equal(person(saved.get(periods[1].id),5).shifts[0],'休');
 assert.equal(person(saved.get(periods[1].id),4).shifts[0],'休');
 assert.deepEqual(saved.get(periods[0].id),janBefore);
 console.log('PASS previous month by UUID, leave breaks, 4/5 limits, manual correction and auto-generation');
 const dec={...periods[0],id:uid(103),month_start:'2026-12-01'};
 periods.push(dec);
 const prior=structuredClone(jan);prior.period_id=dec.id;
 Object.assign(prior.roster_data,{month:'2026-12',period_id:dec.id,duty:Array.from({length:31},()=>({}))});
 prior.roster_data.people=prior.roster_data.people.filter(r=>r.staff_id!==uid(5));
 saved.set(dec.id,prior);person(jan,4).shifts.fill('休').fill('AE',0,1);
 const year=tab();year.select(periods[0].id);await status(year,/保存済みの案を復元/);
 assert.match(year.el.prevStatus.textContent,/16／17名.*当月のみ判定.*架空5/);
 assert.match(issues(year),/架空4 12月28日～1月1日.*5連勤/);
 prior.roster_data.version=999;
 const bad=tab();bad.select(periods[0].id);await status(bad,/保存済みの案を復元/);
 assert.match(bad.el.prevStatus.textContent,/読み込み失敗/);
 const beforeBad=writes.length;await bad.make();assert.equal(writes.length,beforeBad);
 console.log('PASS year change, missing ID and unreadable previous draft');
 // Unexpected storage schema must not be overwritten.
 const old=saved.get(periods[0].id);saved.set(periods[0].id,{...old,roster_data:{version:999}});const p4=tab();p4.select(periods[0].id);await status(p4,/保存状況を確認できません/);const countBad=writes.length;await p4.make();assert.equal(writes.length,countBad);
 console.log('PASS unknown format protected from overwrite');
 console.log('ALL PASS',writes.length,'mock writes');
})().catch(e=>{console.error(e);process.exitCode=1});
