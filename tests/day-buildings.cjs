const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const s=fs.readFileSync(require('node:path').join(__dirname,'../admin.html'),'utf8')
const pick=(start,end)=>s.slice(s.indexOf(start),s.indexOf(end,s.indexOf(start)))
const src=pick('const holidayData=',';\n')+';'+pick('const key=(i,d)','const enc=new TextEncoder')+pick('let S=[],W=','async function previousFor')+pick('const jobs=[','let assignments=')
vm.runInNewContext(src+`
let roster=null
activeMonth='2027-01'
const slots=['AE','BE','CE','AL','BL','CL']
function setup(n){
 N=n;F={};W={};
 S=Array.from({length:4},(_,id)=>({id,name:'test'+id,role:'part',mode:'exact',target:1}))
}
setup(1)
S[3].role='employee';S[3].rest=0
let rows=[['AE'],['BE'],['CE'],['BE']]
trimSurplus(rows,slots)
assert.equal(rows[3][0],'CM')
setup(1)
rows=[['AL'],['BL'],['CL'],['BL']]
F[key(1,0)]='BL'
trimSurplus(rows,slots)
assert.equal(rows[1][0],'BL')
assert.equal(rows.flat().filter(x=>x==='休').length,1)
assert(check(rows).some(x=>x.includes('あと1日')))
setup(3)
rows=[['AE','AE','AE'],['BE','BE','BE'],['CE','CE','CE'],['休','休','有']]
W[key(3,2)]='有'
rotateDay(rows)
for(const row of rows.slice(0,3))assert.equal(new Set(row).size,3)
assert.deepEqual(rows[3],['休','休','有'])
setup(2)
S[2].cEarlyOnly=true
rows=[['AE','AE'],['BE','BE'],['CE','CE'],['休','休']]
F[key(1,0)]='BE'
rotateDay(rows)
assert.deepEqual(rows[2],['CE','CE'])
assert.deepEqual(rows[1],['BE','AE'])
setup(1)
roster={previous:{rows:new Map([[0,['AE']],[1,['BE']]])}}
rows=[['AE'],['BE'],['休'],['休']]
rotateDay(rows)
assert.equal(rows[0][0],'BE')
roster=null
setup(3)
rows=[['AE','休','AE'],['BE','休','BE'],['休','休','休'],['休','休','休']]
F[key(0,0)]='AE';F[key(1,0)]='BE'
F[key(0,2)]='AE';F[key(1,2)]='BE'
rotateDay(rows)
assert.deepEqual(rows[0],['AE','休','AE'])
setup(14)
rows=['AE','BE','CE','CE'].map(v=>Array(14).fill(v))
for(let i=0;i<4;i++)W[key(i,13)]='E'
assert(check(rows).some(x=>x.includes('1日 C棟 早番 重複')))
trimSurplus(rows,slots)
assert.equal(rows.filter(r=>r[13]==='CE').length,2)
assert.equal(rows.filter(r=>r[12]==='CE').length,1)
assert(!check(rows).some(x=>x.includes('重複')))
`,{assert})
console.log('PASS day surplus, quotas, rotation, fixed shifts, leave and month boundary')
