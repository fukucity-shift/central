'use strict'
globalThis.buildDayWorkbook=function(data,settings,helpers){
 const {zip,label,meet,holidays,jobs}=helpers, fmt=globalThis.dayFormat
 if(!fmt||!settings?.legend||!Array.isArray(settings.exclude))throw Error('書式を読み込めません。画面を再読み込みしてください。')
 const {month,people,duty,status}=data,[year,m]=month.split('-').map(Number)
 const n=new Date(Date.UTC(year,m,0)).getUTCDate(),serial=Date.UTC(year,m-1,1)/86400000+25569
 const count=people.length,staffEnd=5+count,name=m+'月日勤'
 if(!count||people.some(p=>p.shifts.length!==n||p.shifts.some(x=>!x)))throw Error('未配置の勤務があります。勤務表を確認してください。')
 const final=status==='final'
 const files=new Map(),enc=new TextEncoder()
 const put=(key,v)=>files.set(key,enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+v))
 const xml=v=>String(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 const col=j=>(j>=26?'A':'')+String.fromCharCode(65+j%26)
 const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 const links=items=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+items.map(([k,path],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+k+'" Target="'+path+'"/>').join('')+'</Relationships>'
 put('_rels/.rels',links([['officeDocument','xl/workbook.xml']]))
 put('xl/_rels/workbook.xml.rels',links([['worksheet','worksheets/sheet1.xml'],['styles','styles.xml'],['theme','theme/theme1.xml']]))
 put('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'+['workbook','styles','worksheets/sheet1'].map((p,i)=>'<Override PartName="/xl/'+p+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+['sheet.main','styles','worksheet'][i]+'+xml"/>').join('')+'</Types>')
 put('xl/styles.xml',fmt.style);put('xl/theme/theme1.xml',fmt.theme)
 put('xl/workbook.xml','<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="'+name+'" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'+name+'!$A$1:$AF$'+staffEnd+'</definedName></definedNames><calcPr calcMode="auto" fullCalcOnLoad="1"/></workbook>')
 // Keep the five template lists on this sheet, outside the print area.
 const leave=['◎','〇','有']
 const buildings=times=>['A','B','C'].flatMap(b=>times.map(t=>b+'棟\n'+t))
 const regular=buildings(['7:30\n16:30','9:00\n18:00','10:00\n19:00'])
 const lists={
  AP:[...buildings(['7:30\n13:00','13:30\n19:00']),...leave],
  AQ:['8:00\n17:00',...leave],
  AR:[...regular,...leave],
  AT:['神宮\n7：30\n16：30','アイランド\n8:00\n17:00','アイランド\n9:00\n18:00','アイランド\n10：00\n19：00',...regular,...leave],
  AU:['アイランド\n9：00\n18：00','セントラル\n13：30\n18：00',...leave]
 }
 const areas=Object.fromEntries(Object.keys(lists).map(key=>[key,[]]))
 function listCells(r){
  let out=''
  for(const [key,list] of Object.entries(lists)){
   const value=list[r-3]
   if(value!=null)out+='<c r="'+key+r+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>'
  }
  return out
 }
 function validations(){
  const used=Object.keys(lists).filter(k=>areas[k].length)
  return '<dataValidations count="'+used.length+'">'+used.map(k=>
   '<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="'+areas[k].join(' ')+'"><formula1>$'+k+'$3:$'+k+'$'+(lists[k].length+2)+'</formula1></dataValidation>'
  ).join('')+'</dataValidations>'
 }
 let rows=''
 function addRow(r,ref,values,mods={}){
  const [height,base]=fmt.rows[ref-1]
  rows+='<row r="'+r+'" ht="'+height+'" customHeight="1">'
  for(let j=0;j<values.length;j++){
   const c=values[j],style=mods[j]?fmt.variants[base[j]][mods[j]]:base[j]
   if(style==null)throw Error('勤務表の書式を確認してください。')
   const tag='<c r="'+col(j)+r+'" s="'+style+'"'
   if(c==null||c==='')rows+=tag+'/>'
   else if(typeof c==='object')rows+=tag+'><f>'+xml(c.f)+'</f><v>'+c.v+'</v></c>'
   else if(typeof c==='number')rows+=tag+'><v>'+c+'</v></c>'
   else rows+=tag+' t="inlineStr"><is><t xml:space="preserve">'+xml(c)+'</t></is></c>'
  }
  rows+=listCells(r)+'</row>'
 }
 const head=Array(35).fill('')
 head[0]='共同生活援助事業所セントラル　シフト表　令和'+(year-2018)+'年'+m+'月分'+(final?' 【確定版】':'')
 const today=new Date(Date.now()+32400000)
 head[22]='更新日：'+today.getUTCFullYear()+'年'+(today.getUTCMonth()+1)+'月'+today.getUTCDate()+'日'
 head[33]=year;head[34]=m;addRow(1,1,head)
 for(const r of [2,3])addRow(r,r,Array.from({length:32},(_,j)=>settings.legend[col(j)+r]||''))
 const dates=[''],week=[''],dateColors={},weekColors={}
 for(let d=0;d<31;d++){
  const w=new Date(Date.UTC(year,m-1,d+1)).getUTCDay()
  dates.push(d<n?serial+d:'');week.push(d<n?'日月火水木金土'[w]:'')
  const color=w===0||holidays.includes(d+1)?'C00000':w===6?'1555A4':'000000'
  weekColors[d+1]=color;dateColors[d+1]=color+(d<n?(meet(month,d)?.color.slice(1)||''):'')
 }
 addRow(4,4,dates,dateColors)
 addRow(5,5,[...week,'休み日数（〇・◎）','勤務日数（有給含む）','早出回数','遅出回数','実働(h)','有給込(h)'],weekColors)
 const formula=(f,v)=>({f,v})
 for(const [i,p] of people.entries()){
  const r=i+6,range='B'+r+':AF'+r,part=p.conditions.role==='part',h=part?5:8,mods={}
  const role=p.conditions.role
  const key=part?'AP':role==='island'?'AU':['director','service'].includes(role)?'AQ':
   role==='employee'&&helpers.extendedIds?.has(p.staff_id)?'AT':'AR'
  areas[key].push('B'+r+':'+col(n)+r)
  const row=[p.conditions.name]
  for(let d=0;d<31;d++){
   if(d>=n){row.push('');continue}
   const code=p.shifts[d],k=Object.keys(duty[d]).find(k=>duty[d][k]===p.staff_id)
   if(['YM','IM'].includes(code))mods[d+1]=code
   else if(k!=null)mods[d+1]=jobs[k].color.slice(1)
   row.push(code==='休'?(p.wishes[d]==='休'?'◎':'〇'):code==='有'?'有':label(code,i,part).replace(' ','\n').replace('～','\n'))
  }
  const cnt=v=>p.shifts.filter(c=>c===v).length,days=n-cnt('休'),work=days-cnt('有')
  const sum=values=>values.map(v=>'COUNTIF('+range+',"'+v+'")').join('+')
  row.push(formula(sum(['〇','◎']),cnt('休')),formula(sum(['*:*','*：*','*有*']),days),
   formula(sum(['*7:30*','*7：30*']),p.shifts.filter(c=>c.endsWith('E')).length),
   formula(sum(['*10:00*','*13:30*','*10：00*','*13：30*']),p.shifts.filter(c=>c.endsWith('L')).length),
   formula('('+sum(['*:*','*：*'])+')*'+h,work*h),formula('AH'+r+'*'+h,days*h))
  addRow(r,i===count-1?22:Math.min(r,21),row,mods)
 }
 const eligible=people.filter(p=>!settings.exclude.includes(p.conditions.name))
 const checks=settings.exclude.map(v=>'--($A$6:$A$'+staffEnd+'<>"'+v.replaceAll('"','""')+'")')
 const totals=['出勤人数'],rests=['休み人数']
 for(let j=1;j<=31;j++){
  if(j>n){totals.push('');rests.push('');continue}
  const range=col(j)+'6:'+col(j)+staffEnd
  const codes=eligible.map(p=>p.shifts[j-1])
  const work='--ISNUMBER(SEARCH(":",SUBSTITUTE('+range+',"：",":"))),--ISERROR(SEARCH("アイランド",'+range+'))'
  const rest='--((('+range+'="◎")+('+range+'="〇")+ISNUMBER(SEARCH("有",'+range+'))+ISNUMBER(SEARCH("休",'+range+')))>0)'
  totals.push(formula('SUMPRODUCT('+[work,...checks].join(',')+')',codes.filter(x=>!['IM','有','休'].includes(x)).length))
  rests.push(formula('SUMPRODUCT('+[...checks,rest].join(',')+')',codes.filter(x=>['休','有'].includes(x)).length))
 }
 addRow(staffEnd+1,23,totals);addRow(staffEnd+2,24,rests)
 const lastRow=Math.max(staffEnd+2,18)
 for(let r=staffEnd+3;r<=lastRow;r++)rows+='<row r="'+r+'">'+listCells(r)+'</row>'
 const cols=[[1,1,17.75],[2,32,12.5],[33,38,18.625]].map(([a,b,w])=>'<col min="'+a+'" max="'+b+'" width="'+w+'" customWidth="1"/>').join('')+'<col min="42" max="47" width="20" customWidth="1" hidden="1"/>'
 const cond=(area,style,f)=>'<conditionalFormatting sqref="'+area+'"><cfRule type="expression" dxfId="'+style+'" priority="'+(style+1)+'"><formula>'+xml(f)+'</formula></cfRule></conditionalFormatting>'
 const check=cond('B6:AF'+staffEnd,1,'OR(B6="○",B6="〇",B6="◯",B6="◎",B6="有")')+cond('B'+(staffEnd+1)+':AF'+(staffEnd+1),0,'AND(B$4<>"",B'+(staffEnd+1)+'<=6)')
 put('xl/worksheets/sheet1.xml','<worksheet xmlns="'+main+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:AU'+lastRow+'"/><sheetViews><sheetView workbookViewId="0" zoomScale="40"/></sheetViews><sheetFormatPr defaultColWidth="9" defaultRowHeight="18.75"/><cols>'+cols+'</cols><sheetData>'+rows+'</sheetData><mergeCells count="'+fmt.merges.length+'">'+fmt.merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join('')+'</mergeCells>'+check+validations()+'<printOptions horizontalCentered="1"/><pageMargins left="0.15748" right="0.15748" top="0.19685" bottom="0.19685" header="0.07874" footer="0.07874"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/></worksheet>')
 return {blob:zip(files),filename:'日勤勤務表_'+year+'年'+m+'月'+(final?'_確定版':'')+'.xlsx'}
}
// Identify the template's multi-site employee by stable ID, even if rows move.
// Keep names and raw staff IDs out of the public template.
globalThis.dayExtendedIds=async function(people){
 const ids=new Set()
 await Promise.all(people.filter(p=>p.conditions.role==='employee').map(async p=>{
  const material=new TextEncoder().encode('day-list:'+p.staff_id)
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',material)),x=>x.toString(16).padStart(2,'0')).join('')
  if(hash==='13a53b70aa9b1b4b518c0f89110aa6639f4a44b06ac583638cd1dd089d490acd')ids.add(p.staff_id)
 }))
 return ids
}
