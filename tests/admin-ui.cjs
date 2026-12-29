const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const read=file=>readFileSync(join(__dirname,'..',file),'utf8')
const css=read('admin-ui.css')
const digest=createHash('sha384').update(css).digest()
for(const [prefix,shown,hidden] of [['','copyExcel',['dayPrint','downloadPlan']],['night/','excelPlan',['simplePlan']]]){
 const html=read(prefix+'admin.html')
 assert(html.includes('href="'+(prefix?'../':'./')+'admin-ui.css?v='+digest.toString('hex').slice(0,12)+'" integrity="sha384-'+digest.toString('base64')+'"'))
 const body=html.split('<body>')[1].split('<script')[0]
 const ids=[...body.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1])
 assert.equal(new Set(ids).size,ids.length)
 const sections=['reception','schedule','requests','members']
 assert.deepEqual([...body.matchAll(/<a href="#([^"]+)"/g)].map(m=>m[1]),sections)
 assert.deepEqual(ids.filter(id=>sections.includes(id)),sections)
 for(const id of [shown,...hidden]){
  const button=body.match(new RegExp('<button[^>]*id="'+id+'"[^>]*>'))
  assert(button)
  assert.equal(button[0].includes('hidden'),hidden.includes(id))
 }
 assert(ids.indexOf('proxyOpen')<ids.indexOf('schedule'))
 if(!prefix)assert(ids.indexOf('template')<ids.indexOf('copyExcel')&&ids.indexOf('copyExcel')<ids.indexOf('grid'))
}
console.log('PASS shared admin stylesheet, navigation, controls and Excel visibility')
