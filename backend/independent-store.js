'use strict';
const fs=require('fs'),crypto=require('crypto'),Core=require('../independent-core');
const fail=(status,message)=>{const e=new Error(message);e.status=status;throw e;};
module.exports=function(file,hooks={}){
  const io=require('./store-io')(file);
  function read(){const d=io.read();if(d.format!==1)throw Error('独立数据格式错误');return d;}
  function publicData(d){const x=Core.copy(d);delete x.receipts;delete x.deletedRecords;for(const t of Object.values(x.tables)){delete t.source;delete t.nextSequence;}return Core.addStoreFeeColumns(x);}
  const write=io.write;
  function applyRecord(data,body){
    const table=data.tables[body.table];
    if(!body.values||typeof body.values!=='object'||Array.isArray(body.values))fail(400,'记录内容无效');
    if(body.table==='stores'&&Object.keys(body.values).some(Core.isStoreFeeColumn))fail(400,'门店配送费、门店管理费自动引用签约信息，请到签约信息明细修改');
    const old=body.id?table.rows.find(r=>r.id===body.id):null;
    if(body.id&&!old)fail(404,'记录不存在');
    if(old&&body.version!==old.version)fail(409,'此记录已被其他人修改。你的输入已保留，请复制需要的内容后重新打开核对。');
    if(old?.constructionId){
      const contract=data.tables.contracts.rows.find(r=>r.id===old.contractId);
      if(((Object.hasOwn(body,'contractId')?body.contractId:old.contractId)||null)!==old.contractId||(Object.hasOwn(body.values,'E')&&![old.values.E,contract?.values.C||''].includes(body.values.E)))fail(409,'此记录已关联筹建门店，请在筹建门店中更换合同');
    }
    const row=old?Core.copy(old):{id:crypto.randomUUID(),version:0,values:{},contractId:null};
    const auto=['sequence','elapsed','customer'];
    for(const c of table.columns){
      if(auto.includes(c.type)&&!(c.id==='A'&&old?.manualSequence))continue;
      const val=Object.hasOwn(body.values,c.id)?body.values[c.id]:row.values[c.id]??'';
      if(!(typeof val==='string'||Array.isArray(val)&&val.length<=1000&&val.every(v=>typeof v==='string'))||Core.text(val).length>20000)fail(400,c.label+'内容格式错误或过长');
      row.values[c.id]=val;
    }
    // Only explicit overrides are stored. Missing keys retain the existing mode;
    // an empty string restores automatic calculation without changing its sources.
    if(body.table==='contracts')for(const [id,label] of [['AC','门店名称'],['AD','客户状态']]){
      if(!Object.hasOwn(body.values,id))continue;
      const val=body.values[id];
      if(typeof val!=='string'||val.length>20000)fail(400,label+'内容格式错误或过长');
      if(val.trim())row.values[id]=val.trim();else delete row.values[id];
    }
    if(!old&&table.columns.find(c=>c.id==='A').type==='sequence'){const seq=String(table.nextSequence++);row.values.A=body.table==='stores'?seq.padStart(5,'0'):seq;}
    if(/^\d+$/.test(row.values.A||'')&&Number.isSafeInteger(Number(row.values.A)))table.nextSequence=Math.max(table.nextSequence,Number(row.values.A)+1);
    if(old?.constructionId){
      const contract=data.tables.contracts.rows.find(r=>r.id===old.contractId);
      if(!contract)fail(409,'关联的合同不存在，请先核对筹建门店合同');
      row.contractId=contract.id;row.values.E=contract.values.C||'';row.values.F=contract.values.B||'';
    } else if(body.table==='stores'&&table.columns.some(c=>['contract','customer'].includes(c.type))){
      const manualContract=table.columns.find(c=>c.id==='E').type!=='contract';
      const autoName=table.columns.find(c=>c.id==='F').type==='customer';
      const id=manualContract&&(!old||row.values.E!==old.values.E)?null:(Object.hasOwn(body,'contractId')?body.contractId:old?.contractId)||null;
      const linked=id?data.tables.contracts.rows.find(r=>r.id===id):null;
      if(id&&!linked)fail(400,'所选合同不存在，请刷新合同列表');
      row.contractId=id;
      if(linked){row.values.E=linked.values.C||'';if(autoName)row.values.F=linked.values.B||'';}
      else if(!old||row.values.E!==old.values.E||old.contractId){
        const matches=row.values.E?data.tables.contracts.rows.filter(r=>r.values.C===row.values.E):[];
        if(matches.length===1){row.contractId=matches[0].id;if(autoName)row.values.F=matches[0].values.B||'';}
        else if(row.values.E)fail(400,'请从合同选择框选择具体合同，不能自动匹配多条或不存在的编号');
        else if(autoName)row.values.F='';
      }
    }
    for(const c of table.columns){
      const v=Core.value(data,body.table,row,c),err=Core.fieldError(c,v);
      const changed=!old||JSON.stringify(Core.value(data,body.table,old,c))!==JSON.stringify(v);
      if(err&&changed)fail(400,c.label+'：'+err);
      if(c.type==='elapsed'){const a=Core.day(row.values[c.start]),b=Core.day(row.values[c.end]);if(a!==null&&b!==null&&b<a&&(!old||row.values[c.start]!==old.values[c.start]||row.values[c.end]!==old.values[c.end]))fail(400,c.label+'：结束日期不能早于开始日期');}
    }
    row.version++;if(old)table.rows[table.rows.indexOf(old)]=row;else table.rows.push(row);
  }
  function save(body,role){
    if(!body||!['contracts','stores'].includes(body.table)||!['record','schema','delete','batchRecord','batchDelete'].includes(body.action))fail(400,'请求格式错误');
    if(!['superadmin','admin'].includes(role))fail(403,'没有编辑权限');
    if(body.table==='contracts'&&body.action==='schema'&&['AC','AD'].includes(body.column?.id))fail(400,'此列保留自动判断规则，请在记录编辑中选择自动判断或手动填写');
    if(body.table==='stores'&&body.action==='schema'&&Core.isStoreFeeColumn(body.column?.id))fail(400,'门店配送费、门店管理费为合同关联只读列，请到签约信息明细修改');
    if(body.action==='schema'&&role!=='superadmin')fail(403,'只有超级管理员可以修改列规则');
    if(!/^[a-zA-Z0-9_-]{8,100}$/.test(body.requestId||''))fail(400,'请求编号无效');
    return io.run(()=>{
      const data=read(),hash=crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
      const receipt=data.receipts.find(r=>r.id===body.requestId);if(receipt){if(receipt.hash!==hash)fail(409,'重复请求内容不一致');return publicData(data);}
      const before=hooks.afterApply?Core.copy(data):null;
      const table=data.tables[body.table];
      if(body.schemaVersion!==table.schemaVersion)fail(409,'列规则已被其他人修改。输入已保留，请关闭后重新打开，按新规则核对。');
      if(body.action==='batchRecord'||body.action==='batchDelete'){
        if(!Array.isArray(body.rows)||!body.rows.length||body.rows.length>5000)fail(400,'请选择 1 至 5000 条记录');
        const seen=new Set();
        const targets=body.rows.map(item=>{
          if(!item||typeof item.id!=='string'||seen.has(item.id)||!Number.isSafeInteger(item.version)||item.version<1)fail(400,'选择的记录或版本无效');
          seen.add(item.id);const row=table.rows.find(r=>r.id===item.id);
          if(!row)fail(409,'选中的记录已被删除，请刷新并重新勾选。本次未处理任何记录。');
          if(row.version!==item.version)fail(409,'序号 '+(row.values.A||'未填写')+' 已被其他人修改，请重新勾选后核对。本次未处理任何记录。');
          return row;
        });
        if(body.action==='batchDelete'){
          if(body.table==='contracts'){
            const linked=new Set(data.tables.stores.rows.map(r=>r.contractId));
            const blocked=targets.filter(r=>linked.has(r.id));
            if(blocked.length)fail(409,'选中的 '+blocked.length+' 条合同仍被门店信息引用（序号：'+blocked.slice(0,8).map(r=>r.values.A).join('、')+'）。请先解除关联或取消勾选，本次未删除任何记录。');
          }
          if(!data.deletedRecords)data.deletedRecords=[];
          const deletedAt=new Date().toISOString();for(const row of targets)data.deletedRecords.push({table:body.table,row:Core.copy(row),deletedAt});
          table.rows=table.rows.filter(row=>!seen.has(row.id));
        }else{
          if(!body.values||typeof body.values!=='object'||Array.isArray(body.values)||!Object.keys(body.values).length)fail(400,'请选择需要修改的字段');
          for(const id of Object.keys(body.values)){
            if(body.table==='contracts'&&['AC','AD'].includes(id))continue;
            const col=table.columns.find(c=>c.id===id);
            if(!col||id==='A'||['sequence','elapsed','customer'].includes(col.type))fail(400,'此字段不能批量直接修改');
          }
          const contractColumn=table.columns.find(c=>c.type==='contract');
          const changesContract=contractColumn&&Object.hasOwn(body.values,contractColumn.id);
          if(changesContract&&!Object.hasOwn(body,'contractId'))fail(400,'请从合同选择框选择合同，或明确清空合同');
          if(Object.hasOwn(body,'contractId')&&!changesContract)fail(400,'合同选择与修改字段不一致');
          for(const row of targets){
            try{applyRecord(data,{...body,id:row.id,version:row.version,contractId:changesContract?body.contractId:row.contractId});}
            catch(e){if(e.status)fail(e.status,'序号 '+(row.values.A||'未填写')+'：'+e.message+'。本次未修改任何记录。');throw e;}
          }
        }
      }else if(body.action==='delete'){
        const row=table.rows.find(r=>r.id===body.id);if(!row)fail(404,'记录不存在或已被删除，请刷新列表');
        if(body.version!==row.version)fail(409,'此记录已被其他人修改，请刷新列表并核对后再删除。');
        if(body.table==='contracts'){
          const linked=data.tables.stores.rows.filter(r=>r.contractId===row.id);
          if(linked.length)fail(409,'此合同仍被 '+linked.length+' 条门店信息引用，请先在门店信息中解除或更换合同关联，再删除。');
        }
        // Keep a private archive; deleting never renumbers or cascades into another table.
        if(!data.deletedRecords)data.deletedRecords=[];
        data.deletedRecords.push({table:body.table,row:Core.copy(row),deletedAt:new Date().toISOString()});
        table.rows.splice(table.rows.indexOf(row),1);
      }else if(body.action==='schema'){
        const col=table.columns.find(c=>c.id===body.column?.id);if(!col)fail(400,'列不存在');
        const p=body.column;if(!Object.hasOwn(Core.types,p.type))fail(400,'不支持的填写类型');
        if(['contract','customer'].includes(p.type)&&(body.table!=='stores'||p.id!==(p.type==='contract'?'E':'F')))fail(400,'合同和姓名引用仅用于门店对应列');
        if(p.type==='sequence'&&p.id!=='A')fail(400,'自动序号仅用于序号列');
        if(!Array.isArray(p.options)||p.options.length>1000||p.options.some(x=>typeof x!=='string'||!x.trim()||x.length>1000))fail(400,'单选/多选选项无效');
        if(['single','multi'].includes(p.type)&&!p.options.length)fail(400,'请至少设置一个选项');
        if(p.type==='elapsed'&&(!table.columns.some(c=>c.id===p.start&&c.type==='date')||!table.columns.some(c=>c.id===p.end&&c.type==='date')||p.start===p.end))fail(400,'请设置两个不同的日期来源列');
        // Preserve currently displayed generated values when switching to manual entry.
        if(['elapsed','contract','customer'].includes(col.type)&&!['elapsed','contract','customer'].includes(p.type))for(const row of table.rows){row.values[col.id]=Core.value(data,body.table,row,col);row.version++;}
        Object.assign(col,{type:p.type,required:!!p.required,help:String(p.help||'').slice(0,2000),options:[...new Set(p.options)],start:p.start,end:p.end});table.schemaVersion++;
      }else{
        applyRecord(data,body);
      }
      if(hooks.afterApply)hooks.afterApply(before,data);
      data.revision++;data.receipts.push({id:body.requestId,hash});data.receipts=data.receipts.slice(-256);write(data);return publicData(data);
    });
  }
  return {get:()=>publicData(read()),save};
};
