const fs=require('fs'),assert=require('node:assert/strict'),vm=require('vm'),{webcrypto}=require('crypto');
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),admin=uid(100),periods=[{id:uid(101),month_start:'2027-01-01',shift_kind:'day',submission_deadline:null,is_open:true},{id:uid(102),month_start:'2027-02-01',shift_kind:'day',submission_deadline:null,is_open:true}];
const roles=['director','deputy','service','employee','employee','employee',...Array(10).fill('part'),'island'];
const staff=roles.map((role,i)=>({id:uid(i+1),staff_code:'C'+(i+1),display_name:'架空'+(i+1),active:true}));
const cfg=roles.map((role,i)=>({staff_id:uid(i+1),blank_means_available:i!==9,settings:{role,duty:i===8?'first':'both',...(i===7?{early_building:'C',late_building:'C'}:{})}}));
const sub=periods.flatMap((p,pi)=>roles.map((role,i)=>({period_id:p.id,staff_id:uid(i+1),submitted_at:'2026-12-20T01:00:00Z',updated_at:'2026-12-20T01:00:00Z',preferences:i===9?Object.fromEntries(Array.from({length:pi?28:31},(_,j)=>[j+1,'Y']).filter(([d])=>d!==(pi?11:14))):i===3?{[pi?11:14]:'休'}:i===6?{[pi?11:14]:'有'}:i===7?{[pi?11:14]:'L'}:{},monthly_settings:{},notes:''})));
const saved=new Map(),writes=[],confirmations=[];let fail=false,hold=0,dialogAccept=true,lostResponse=false;
class E{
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
  assert.equal(data.roster_data.period_id,pid);const row={period_id:pid,roster_data:data.roster_data,updated_at:data.updated_at};
  saved.set(pid,row);writes.push({method:m,pid,data:structuredClone(data.roster_data)});if(lostResponse){lostResponse=false;throw Error('mock response lost after commit')}return reply([row],m==='POST'?201:200);
 }
 throw Error('Unexpected URL '+path)
}
const clone=x=>JSON.parse(JSON.stringify(x));
function tab(){
 const el=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(x=>[x[1],new E()]));
 const document={getElementById:id=>el[id],createElement:tag=>new E(tag),querySelectorAll:()=>[]};
 function Option(text,value){const x=new E('option');x.textContent=text;x.value=value;return x}
 const ctx={document,Option,console,crypto:webcrypto,TextEncoder,TextDecoder,fetch:fetchMock,AbortSignal,Blob,URL,localStorage:{getItem:()=>null},addEventListener:()=>{},confirm:m=>{confirmations.push(m);return dialogAccept},alert:()=>{},setTimeout,clearTimeout,periods,admin};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(script.replace(/\}\)\(\);\s*$/,`window.test={state:()=>({c:roster,A,S,W,F,assignments,N}),select:id=>{$('detailMonth').value=id;preparePlan()},start:()=>{access='mock';userId=admin;periodRows=periods;},render,live};})();`),ctx);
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
 const p=tab();p.select(periods[0].id);await status(p,/保存済みの案はありません/);await p.make();await waitSave(p);
 assert.equal(writes.length,1);assert.equal(writes[0].method,'POST');assert.equal(saved.size,1);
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
 // Changed staff ordering should not change hash or shift mapping.
 staff.reverse();const p3=tab();p3.select(periods[0].id);await status(p3,/保存済みの案を復元/);assert.deepEqual(p3.plan(),p.plan());
 console.log('PASS restore despite staff order change');
 // Unexpected storage schema must not be overwritten.
 const old=saved.get(periods[0].id);saved.set(periods[0].id,{...old,roster_data:{version:999}});const p4=tab();p4.select(periods[0].id);await status(p4,/保存状況を確認できません/);const countBad=writes.length;await p4.make();assert.equal(writes.length,countBad);
 console.log('PASS unknown format protected from overwrite');
 console.log('ALL PASS',writes.length,'mock writes');
})().catch(e=>{console.error(e);process.exitCode=1});
