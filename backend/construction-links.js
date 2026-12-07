'use strict';
const path=require('path'),crypto=require('crypto'),C=require('../sync-core'),I=require('../independent-core');
const Summary=require('./contract-summary');
const fail=(status,message)=>{const e=Error(message);e.status=status;throw e;};
const canAdd=user=>user&&(user.permissions?require('../permissions-core').can(user,'construction','edit')||require('../permissions-core').can(user,'construction','create'):['superadmin','admin','engineer'].includes(user.role));
module.exports=function(directory){
 let permissions=null;
 const businessFile=path.join(directory,'data.json'),independentFile=path.join(directory,'independent-data.json');
 const bio=require('./store-io')(businessFile),iio=require('./store-io')(independentFile);
 function writeDerivedBusiness(data){data._syncMeta.revision++;bio.write(data);}
 const sync=require('./sync-store')(businessFile,{
  beforeApply(current,body,context){
   if(!context.linkage)permissions?.authorizeSync(context.actor,current,body);
   if(context.linkage)return;
   for(const op of body.changes){
    if(op.section!=='stores')continue;
    if(op.kind==='set'&&op.path[0]==='_contractLink'||op.kind==='add'&&op.after._contractLink)fail(400,'合同关联请通过门店合同选择框保存');
    const old=current.stores.find(r=>r._syncId===op.id);
    if(!old?._contractLink)continue;
    if(op.kind==='set'&&['合同编号','姓名','签约日期'].includes(op.path[0]))fail(409,'此门店的合同编号、负责人和签约日期来自签约信息，请在签约信息中修改或重新选择合同');
    if(op.kind==='remove'&&!permissions&&!canAdd(context.actor))fail(403,'请使用有权管理筹建门店的账号重新登录后删除');
   }
  },
  afterApply(before,after){
   permissions?.deriveSync(before,after);
   Summary.rememberStarts(before,after);
   const gone=before.stores.filter(row=>row._contractLink&&!after.stores.some(r=>r._syncId===row._syncId));
   if(!gone.length)return;const data=iio.read();let changed=false;
   for(const source of gone){const row=data.tables.stores.rows.find(r=>r.id===source._contractLink.storeRowId);if(row?.constructionId===source._syncId){delete row.constructionId;row.version++;changed=true;}}
   if(changed){data.revision++;iio.write(data);}
  }
 });
 const independentStore=require('./independent-store')(independentFile,{
  afterApply(before,after){
   const removed=before.tables.stores.rows.filter(row=>row.constructionId&&!after.tables.stores.rows.some(r=>r.id===row.id));
   const changedContracts=after.tables.contracts.rows.filter(row=>{const old=before.tables.contracts.rows.find(r=>r.id===row.id);return old&&['B','C','E'].some(key=>old.values[key]!==row.values[key]);});
   if(!removed.length&&!changedContracts.length)return;
   const data=bio.read();let changed=false;
   for(const row of removed){const source=data.stores.find(r=>r._syncId===row.constructionId);if(source?._contractLink?.storeRowId===row.id){delete source._contractLink;changed=true;}}
   for(const contract of changedContracts)for(const source of data.stores)if(source._contractLink?.contractId===contract.id){source['合同编号']=I.text(contract.values.C);source['姓名']=I.text(contract.values.B);source['签约日期']=I.text(contract.values.E);changed=true;}
   if(changed)writeDerivedBusiness(data);
  }
 });
 // Earlier test records have creation receipts but no creation-order metadata.
 // Decorate their responses without rewriting user data or mistaking reused rows for new ones.
 function withCreationOrder(data){
  const receipts=bio.read()._syncMeta.linkReceipts||[],orders=new Map();
  receipts.forEach((receipt,index)=>{if(receipt.result?.created)orders.set(receipt.result.rowId,index-receipts.length);});
  for(const row of data.tables.stores.rows)if(!Number.isSafeInteger(row.constructionCreatedOrder)&&orders.has(row.id))row.constructionCreatedOrder=orders.get(row.id);
  return Summary.decorate(data,bio.read());
 }
 const independent={get:()=>bio.run(()=>withCreationOrder(independentStore.get())),save:(body,role)=>bio.run(()=>withCreationOrder(independentStore.save(body,role)))};
 function requireUser(user){if(!canAdd(user))fail(403,'当前账号没有添加或编辑筹建门店的权限');}
 function contractView(row){return {id:row.id,version:row.version,number:I.text(row.values.C),customer:I.text(row.values.B),signDate:I.text(row.values.E)};}
 function contracts(query,user){requireUser(user);return iio.run(()=>{
  const data=iio.read(),q=String(query||'').trim().toLocaleLowerCase().slice(0,200);
  const matches=data.tables.contracts.rows.filter(row=>(!permissions||permissions.hasRecord(user,'contracts',row,bio.read(),data))&&I.text(row.values.C).trim()&&(!q||[row.values.C,row.values.B].some(v=>I.text(v).toLocaleLowerCase().includes(q))));
  return {items:matches.slice(0,50).map(contractView),more:matches.length>50};
 });}
 function choices(contractId,user){requireUser(user);return iio.run(()=>{
  const data=iio.read(),contract=data.tables.contracts.rows.find(row=>row.id===contractId);if(!contract)fail(404,'合同不存在，请重新选择');if(permissions&&!permissions.hasRecord(user,'contracts',contract,bio.read(),data))fail(403,'合同不在授权范围内');
  const number=I.text(contract.values.C),unique=data.tables.contracts.rows.filter(row=>I.text(row.values.C)===number).length===1;
  const rows=data.tables.stores.rows.filter(row=>row.contractId===contractId||!row.contractId&&unique&&I.text(row.values.E)===number);
  return {contract:contractView(contract),rows:rows.filter(row=>!permissions||permissions.hasRecord(user,'stores',row,bio.read(),data)).map(row=>({id:row.id,version:row.version,sequence:I.text(row.values.A),name:I.text(row.values.C),linked:!!row.constructionId}))};
 });}
 function current(storeId,user){requireUser(user);return bio.run(()=>{
  const source=bio.read().stores.find(row=>row._syncId===storeId);if(!source)fail(404,'筹建门店不存在');if(permissions&&!permissions.hasRecord(user,'construction',source,bio.read(),iio.read()))fail(403,'门店不在授权范围内');
  if(!source._contractLink)return {link:null};
  const data=iio.read(),contract=data.tables.contracts.rows.find(r=>r.id===source._contractLink.contractId),row=data.tables.stores.rows.find(r=>r.id===source._contractLink.storeRowId);
  if(!contract||!row||row.constructionId!==storeId)fail(409,'关联记录已变化，请刷新页面后核对');
  return {link:C.clone(source._contractLink),contract:contractView(contract),row:{id:row.id,version:row.version,sequence:I.text(row.values.A),name:I.text(row.values.C)}};
 });}
 function save(body,user){requireUser(user);return bio.run(()=>{
  if(!body||!['create','edit'].includes(body.mode)||!/^[a-zA-Z0-9_-]{8,100}$/.test(body.requestId||'')||!/^[a-zA-Z0-9_-]{8,100}$/.test(body.storeId||''))fail(400,'关联请求无效');
  const currentData=bio.read();permissions?.requireAction(user,'construction',body.mode==='create'?'create':'edit');permissions?.requireAction(user,'construction','link');permissions?.authorizeSync(user,currentData,{changes:body.changes});const hash=crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
  const receipt=(currentData._syncMeta.linkReceipts||[]).find(r=>r.id===body.requestId);
  if(receipt){if(receipt.hash!==hash)fail(409,'重复请求内容不一致，请先确认原保存结果');return {success:true,replayed:true,data:sync.get(),linkResult:receipt.result};}
  const source=currentData.stores.find(r=>r._syncId===body.storeId);
  if(source&&permissions&&!permissions.hasRecord(user,'construction',source,currentData,iio.read()))fail(403,'筹建门店不在授权范围内');
  if(body.mode==='create'&&source)fail(409,'该筹建门店已存在，请刷新核对');
  if(body.mode==='edit'&&!source)fail(409,'筹建门店已被删除，请刷新核对');
  if(body.mode==='edit'&&!C.equal(source._contractLink||null,body.expectedLink||null))fail(409,'门店关联关系已变化，请关闭后重新打开核对');
  if(!Number.isSafeInteger(body.baseRevision)||body.baseRevision>currentData._syncMeta.revision)fail(409,'页面数据版本异常，请刷新核对');
  try{C.validate(body.changes);}catch(e){fail(400,e.message);}
  const allowed=new Set(['门店','姓名','区域','门店状态',...currentData.basicFields.map(f=>f.key||f.name)]);allowed.delete('合同编号');
  for(const op of body.changes){
   if(op.section!=='stores'||op.id!==body.storeId)fail(400,'只能提交当前筹建门店的基本信息');
   if(body.mode==='create'){
    if(op.kind!=='add'||body.changes.length!==1)fail(400,'新增门店内容无效');
    for(const [key,value] of Object.entries(op.after)){if(key==='_syncId')continue;if(key==='_finance'&&C.equal(value,{}))continue;if(!allowed.has(key)||typeof value!=='string'||value.length>20000)fail(400,'门店基本信息格式无效');}
   }else if(op.kind!=='set'||op.path.length!==1||!allowed.has(op.path[0])||!op.after.exists||typeof op.after.value!=='string'||op.after.value.length>20000)fail(400,'只能修改门店基本信息');
  }
  const applied=C.apply(currentData,body.changes);if(applied.conflicts.length)fail(409,'门店信息已被其他人修改，请保留输入并重新打开核对');
  const nextSource=applied.data.stores.find(r=>r._syncId===body.storeId);if(!nextSource)fail(400,'缺少新增门店信息');
  if(['门店','区域'].some(k=>!I.text(nextSource[k]).trim()))fail(400,'请填写门店名称和区域');
  const data=iio.read(),contract=data.tables.contracts.rows.find(row=>row.id===body.contractId);
  if(!contract||!I.text(contract.values.C).trim())fail(400,'请选择已保存且有编号的合同');if(permissions&&!permissions.hasRecord(user,'contracts',contract,currentData,data))fail(403,'合同不在授权范围内');
  if(contract.version!==body.contractVersion)fail(409,'所选合同已更新，请重新选择合同');
  if(!I.text(contract.values.B).trim())fail(400,'所选合同尚未填写客户姓名，请先在签约信息明细中补齐');
  nextSource['姓名']=I.text(contract.values.B);nextSource['签约日期']=I.text(contract.values.E);
  let row,created=false;
  if(source?._contractLink){
   row=data.tables.stores.rows.find(r=>r.id===source._contractLink.storeRowId);
   if(!row||row.constructionId!==body.storeId)fail(409,'关联门店明细已变化，请刷新核对');
  }else if(body.target?.kind==='existing'){
   row=data.tables.stores.rows.find(r=>r.id===body.target.id);
   if(!row||row.version!==body.target.version)fail(409,'所选门店明细已变化，请重新选择');
   if(permissions&&!permissions.hasRecord(user,'stores',row,currentData,data))fail(403,'所选门店明细不在授权范围内');
   if(row.constructionId)fail(409,'该门店明细已被另一家筹建门店关联，请选择其他记录或新建');
   const unique=data.tables.contracts.rows.filter(r=>I.text(r.values.C)===I.text(contract.values.C)).length===1;
   if(row.contractId!==contract.id&&(row.contractId||!unique||I.text(row.values.E)!==I.text(contract.values.C)))fail(400,'所选门店明细不属于这个合同');
  }else if(body.target?.kind==='new'){
   row={id:crypto.randomUUID(),version:0,values:Object.fromEntries(data.tables.stores.columns.map(c=>[c.id,c.type==='multi'?[]:''])),contractId:contract.id,manualSequence:true,constructionCreatedOrder:data.revision+1,constructionCreatedAt:new Date().toISOString()};
   data.tables.stores.rows.push(row);created=true;
  }else fail(400,'请选择关联已有门店明细或新建一条门店明细');
  if(created)row.values.C=I.text(nextSource['门店']);
  row.contractId=contract.id;row.values.E=I.text(contract.values.C);row.values.F=I.text(contract.values.B);row.constructionId=body.storeId;row.manualSequence=true;row.version++;
  nextSource['合同编号']=I.text(contract.values.C);nextSource._contractLink={contractId:contract.id,storeRowId:row.id};
  data.revision++;iio.write(data);
  const result=sync.save({protocol:2,requestId:body.requestId,baseRevision:currentData._syncMeta.revision,changes:C.diff(currentData,applied.data)},{linkage:true,actor:user});
  const linkResult={rowId:row.id,created,sequence:I.text(row.values.A)};
  const committed=bio.read();committed._syncMeta.linkReceipts=[...(committed._syncMeta.linkReceipts||[]),{id:body.requestId,hash,result:linkResult}].slice(-256);bio.write(committed);
  return {...result,linkResult};
 });}
 const result={sync,independent,contracts,choices,current,save,setPermissions(value){permissions=value;result.permissions=value;}};return result;
};
