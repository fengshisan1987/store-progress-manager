'use strict';
const Core=require('../independent-core');
const text=v=>String(v==null?'':v).trim();
const columns=[
 {id:'AC',label:'门店名称',type:'text',derived:true,manualAllowed:true,required:false,options:[],help:'默认按合同关联门店信息；可手动填写，保存后优先显示手动内容。选择自动判断可恢复自动结果。'},
 {id:'AD',label:'客户状态',type:'text',derived:true,manualAllowed:true,required:false,options:[],help:'默认按合同、门店状态及筹建进度自动判断；可手动填写，保存后优先显示手动内容。选择自动判断可恢复自动结果。'}
];
function identity(source){return {storeId:source._syncId,contractId:source._contractLink?.contractId||null,number:text(source['合同编号']),name:text(source['门店'])};}
// Keep a private record of starts when business data is saved. Removing a project
// or changing its contract must not make its previous contract look never started.
function rememberStarts(before,after){
 const history=after._syncMeta.contractStarts||[],seen=new Set(history.map(h=>JSON.stringify([h.storeId,h.contractId,h.contractId?'':h.number])));
 for(const source of [...before.stores,...after.stores]){
  const h=identity(source);if(!h.storeId||(!h.contractId&&!h.number))continue;
  const key=JSON.stringify([h.storeId,h.contractId,h.contractId?'':h.number]);
  if(!seen.has(key)){history.push(h);seen.add(key);}
 }
 if(history.length)after._syncMeta.contractStarts=history;
}
function projectState(source,business){
 if(source['门店状态']==='已弃店')return '已弃店';
 const opening=(business.storePhases||[]).find(p=>p.name==='开业阶段'),steps=opening?.steps||[];
 const complete=steps.length?!!source[steps[steps.length-1].name]:!!source['已正式开业']||source['门店状态']==='已完成';
 return complete?'已完成':'在筹建';
}
function decorate(data,business){
 const contracts=data.tables.contracts,infos=data.tables.stores.rows,projects=business.stores||[],byNumber=new Map();
 for(const row of contracts.rows){const number=text(row.values.C);if(number){if(!byNumber.has(number))byNumber.set(number,[]);byNumber.get(number).push(row.id);}}
 const startedRows=new Set((business._syncMeta.linkReceipts||[]).map(r=>r.result?.rowId));
 const belongs=(id,number,contract)=>id?id===contract.id:!!text(contract.values.C)&&text(number)===text(contract.values.C)&&byNumber.get(text(number))?.length===1;
 for(const contract of contracts.rows){
  const number=text(contract.values.C),issues=[];
  if(!number)issues.push('合同编号未填写，无法匹配');
  else if(byNumber.get(number).length>1)issues.push('合同编号重复，对应 '+byNumber.get(number).length+' 条签约记录，请先核对');
  const ambiguous=number&&byNumber.get(number).length>1;
  const stores=infos.filter(r=>belongs(r.contractId,r.values.E,contract)||ambiguous&&text(r.values.E)===number);
  const construction=projects.filter(r=>belongs(r._contractLink?.contractId,r['合同编号'],contract)||ambiguous&&text(r['合同编号'])===number);
  if(stores.length>1)issues.push('同一合同匹配到 '+stores.length+' 条门店明细，请保留或调整正确关联');
  if(construction.length>1)issues.push('同一合同匹配到 '+construction.length+' 条筹建项目，请核对');
  const candidates=new Map(),add=(status,reason)=>{if(!candidates.has(status))candidates.set(status,[]);candidates.get(status).push(reason);};
  if(text(contract.values.AB))add('已解约','签约信息已填写客户解约日期：'+text(contract.values.AB));
  for(const row of stores){
   const state=text(row.values.V),name=text(row.values.C)||'门店名称待填写';
   if(state==='开业')add('在营业','门店信息「'+name+'」状态为开业');
   if(state==='闭店')add('已闭店','门店信息「'+name+'」状态为闭店');
  }
  for(const source of construction){
   const state=projectState(source,business),name=text(source['门店'])||'未命名筹建门店';
   if(state==='在筹建')add('在筹建','筹建项目「'+name+'」尚未完成');
   // Completion is the agreed fallback only when the store has no opening/closure status.
   if(state==='已完成'&&!stores.some(r=>['开业','闭店'].includes(text(r.values.V))))add('在营业','筹建项目「'+name+'」已完成，门店尚未标记开业或闭店');
  }
  const everStarted=construction.length>0||(business._syncMeta.contractStarts||[]).some(h=>belongs(h.contractId,h.number,contract))||stores.some(r=>r.constructionId||r.constructionCreatedAt||Number.isSafeInteger(r.constructionCreatedOrder)||startedRows.has(r.id));
  if(!candidates.size&&!everStarted&&!issues.length)add('在选址','未匹配到已启动的筹建项目，且无营业、闭店或解约状态');
  if(candidates.size>1)issues.push('状态冲突：'+[...candidates.keys()].join('、')+'，请核对来源信息');
  if(!candidates.size&&!issues.length)issues.push(construction.some(r=>projectState(r,business)==='已弃店')?'筹建项目已弃店，暂无其他有效状态':'有过筹建启动记录，但当前无可确认的有效状态');
  contract.contractSummary={
   storeName:!number||ambiguous?'未匹配':stores.length===1?(text(stores[0].values.C)||'门店名称待填写'):stores.length>1?'匹配多家门店（'+stores.length+'）':'未匹配',
   status:issues.length||candidates.size!==1?'未匹配':[...candidates.keys()][0],issues,
   candidates:[...candidates].map(([status,reasons])=>({status,reasons})),
   stores:stores.map(r=>({id:r.id,sequence:text(r.values.A),name:text(r.values.C)||'门店名称待填写',status:text(r.values.V)||'未填写'})),
   projects:construction.map(r=>({id:r._syncId,name:text(r['门店'])||'未命名筹建门店',status:projectState(r,business)}))
  };
 }
 // Virtual columns do not renumber existing column IDs or rewrite imported data/schema.
 const original=contracts.columns.filter(c=>!['AC','AD'].includes(c.id));
 contracts.columns=original.flatMap(c=>c.id==='B'?[c,{...columns[0]}]:c.id==='AB'?[{...columns[1]},c]:[c]);
 data.associationRevision=business._syncMeta.revision;
 return Core.addStoreFeeColumns(data);
}
module.exports={decorate,rememberStarts};
