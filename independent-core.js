(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.IndependentCore=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const types={text:'文本',number:'数字',date:'日期',single:'单选',multi:'多选',sequence:'自动序号',elapsed:'日期间隔（天）',contract:'引用客户合同',customer:'自动匹配客户姓名'};
  const copy=x=>JSON.parse(JSON.stringify(x));
  const text=x=>Array.isArray(x)?x.join('、'):String(x==null?'':x);
  const storeFeeColumns=[
    {id:'AC',label:'门店配送费',sourceColumn:'S',sourceLabel:'客户配送费'},
    {id:'AD',label:'门店管理费',sourceColumn:'T',sourceLabel:'客户管理费'}
  ].map(c=>({...c,type:'text',derived:true,required:false,options:[],help:'自动关联签约信息明细中的“'+c.sourceLabel+'”；请到签约信息明细修改。'}));
  const isStoreFeeColumn=id=>storeFeeColumns.some(c=>c.id===id);
  function addStoreFeeColumns(data){
    const table=data.tables.stores;if(!table)return data;
    const columns=table.columns.filter(c=>!isStoreFeeColumn(c.id)),index=columns.findIndex(c=>c.id==='T');
    columns.splice(index<0?columns.length:index,0,...copy(storeFeeColumns));table.columns=columns;return data;
  }
  function storeFeeAssociation(data,row){
    const contracts=data.tables.contracts.rows,number=text(row.values.E).trim();
    const matches=row.contractId?contracts.filter(c=>c.id===row.contractId):number?contracts.filter(c=>text(c.values.C).trim()===number):[];
    if(!matches.length)return {state:'unmatched',contract:null,stores:[],issues:[row.contractId?'关联的签约记录不存在，请重新核对合同':number?'合同编号未匹配到签约记录':'客户合同编号未填写，无法关联费用']};
    const contract=matches.length===1?matches[0]:null,currentNumber=contract?text(contract.values.C).trim():number;
    if(!currentNumber)return {state:'unmatched',contract,stores:[],issues:['关联的签约记录未填写合同编号，无法关联费用']};
    const sameNumber=contracts.filter(c=>text(c.values.C).trim()===currentNumber),ids=new Set(sameNumber.map(c=>c.id));
    // Replace the saved row with its draft so choosing a contract previews the
    // same one-to-one rule, without counting the edited row twice.
    const stores=[...data.tables.stores.rows.filter(s=>!row.id||s.id!==row.id),row].filter(s=>s.contractId?ids.has(s.contractId):text(s.values.E).trim()===currentNumber);
    const issues=[];
    if(sameNumber.length>1)issues.push('合同编号重复，对应 '+sameNumber.length+' 条签约记录，请先核对');
    if(stores.length>1)issues.push('同一合同匹配到 '+stores.length+' 条门店明细，请先核对');
    return {state:issues.length?'ambiguous':'matched',contract,stores,issues};
  }
  const day=v=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(text(v)))return null;const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v?+d/86400000:null;};
  function compare(x,y){
    if(/^[+-]?\d+$/.test(x)&&/^[+-]?\d+$/.test(y)){const a=BigInt(x),b=BigInt(y);return a<b?-1:a>b?1:0;}
    if(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(x)&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(y))return Number(x)-Number(y);
    return x.localeCompare(y,'zh-CN',{numeric:true,sensitivity:'base'});
  }
  function value(data,key,row,col){
    if(row.displayValues&&Object.prototype.hasOwnProperty.call(row.displayValues,col.id)&&(col.derived&&!col.manualAllowed||['elapsed','customer'].includes(col.type)||key==='stores'&&row.constructionId&&['E','F'].includes(col.id)))return row.displayValues[col.id];
    if(key==='stores'&&col.derived&&isStoreFeeColumn(col.id)){
      const match=storeFeeAssociation(data,row);
      if(match.state!=='matched')return match.state==='ambiguous'?'关联异常':'未匹配';
      const v=match.contract.values[storeFeeColumns.find(c=>c.id===col.id).sourceColumn];
      return text(v).trim()?text(v):'未填写';
    }
    if(key==='contracts'&&col.derived){
      const manual=row.values[col.id];
      if(col.manualAllowed&&typeof manual==='string'&&manual.trim())return manual;
      return row.contractSummary?.[col.id==='AC'?'storeName':'status']||'未匹配';
    }
    if(key==='stores'&&row.constructionId&&['E','F'].includes(col.id)){
      const linked=data.tables.contracts.rows.find(r=>r.id===row.contractId);
      if(linked)return linked.values[col.id==='E'?'C':'B']||'';
    }
    if(col.type==='elapsed'){const a=day(row.values[col.start]),b=day(row.values[col.end]);return a!==null&&b!==null&&b>=a?String(b-a):'';}
    if(col.type==='customer'||col.type==='contract'){
      const linked=data.tables.contracts.rows.find(r=>r.id===row.contractId);
      if(linked)return linked.values[col.type==='contract'?'C':'B']||'';
    }
    return row.values[col.id]??'';
  }
  function fieldError(col,v){
    const s=text(v).trim();if(col.required&&!s)return '必填';if(!s)return '';
    if(col.type==='date'&&day(v)===null)return '日期格式应为 YYYY-MM-DD';
    if(col.type==='number'&&(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)||!Number.isFinite(Number(s))))return '请输入有效数字';
    if(col.type==='single'&&!col.options.includes(v))return '原值不在当前选项中';
    if(col.type==='multi'&&(!Array.isArray(v)||v.some(x=>!col.options.includes(x))))return '请按当前多选规则确认';
    return '';
  }
  function warnings(data,key,row){
    const t=data.tables[key],result=key==='contracts'?[...(row.contractSummary?.issues||[])]:[];
    if(key==='stores'&&t.columns.some(c=>c.derived&&isStoreFeeColumn(c.id)))result.push(...storeFeeAssociation(data,row).issues.map(reason=>'费用关联：'+reason));
    for(const c of t.columns){const v=value(data,key,row,c),err=fieldError(c,v);if(err)result.push(c.label+'：'+err);
      if(c.type==='elapsed'){const a=day(row.values[c.start]),b=day(row.values[c.end]);if(a!==null&&b!==null&&b<a)result.push(c.label+'：结束日期早于开始日期');}
    }
    if(row.values.A&&t.rows.filter(r=>r.values.A===row.values.A).length>1)result.push('序号重复，原记录已保留');
    if(key==='contracts'&&row.values.C&&t.rows.filter(r=>r.values.C===row.values.C).length>1)result.push('合同编号重复，请按客户和日期区分');
    if(key==='stores'&&t.columns.some(c=>['contract','customer'].includes(c.type))&&!row.contractId){
      if(!row.values.E)result.push('未选择客户合同');
      else {const matches=data.tables.contracts.rows.filter(r=>r.values.C===row.values.E);result.push(matches.length>1?'合同编号有多条记录，请选择具体客户合同':'合同尚未关联，请选择客户合同');}
    }
    return result;
  }
  function filterRows(data,key,state){
    const cols=data.tables[key].columns;
    let rows=data.tables[key].rows.filter(r=>{
      if(state.search&&!cols.some(c=>text(value(data,key,r,c)).toLocaleLowerCase().includes(state.search.toLocaleLowerCase())))return false;
      return cols.every(c=>{const f=state.filters[c.id];if(!f)return true;const v=text(value(data,key,r,c));
        if(f.blank==='empty'&&v.trim())return false;if(f.blank==='filled'&&!v.trim())return false;
        if(f.query&&!v.toLocaleLowerCase().includes(f.query.toLocaleLowerCase()))return false;
        if(f.exact?.length&&!f.exact.includes(v))return false;
        if(f.min||f.max){if(!v)return false;const n=c.type==='date'?day(v):Number(v);const low=c.type==='date'?day(f.min):Number(f.min),high=c.type==='date'?day(f.max):Number(f.max);if(n===null||!Number.isFinite(n))return false;if(f.min&&n<low)return false;if(f.max&&n>high)return false;}
        return true;
      });
    });
    const sortedColumn=state.sort&&cols.find(c=>c.id===state.sort.id);
    if(sortedColumn){const c=sortedColumn;rows.sort((a,b)=>{const x=text(value(data,key,a,c)),y=text(value(data,key,b,c));if(!x||!y)return x? -1:y?1:0;const n=c.type==='date'?day(x):null,m=c.type==='date'?day(y):null;return (n!==null&&m!==null?n-m:compare(x,y))*state.sort.dir;});}
    // New records append to storage; edits keep their position. Reverse only this filtered copy.
    else rows.reverse();
    if(key==='stores'){
      const generated=row=>Number.isSafeInteger(row.constructionCreatedOrder);
      rows=[...rows.filter(generated).sort((a,b)=>b.constructionCreatedOrder-a.constructionCreatedOrder),...rows.filter(row=>!generated(row))];
    }
    return rows;
  }
  // Count saved signing records, independently of detail-table search, sorting and paging.
  function monthlyContracts(table,selection='nonChannel',statusSelection='all',sourceSelection='all'){
    const years=[2023,2024,2025,2026],months=Array.from({length:12},(_,i)=>i+1);
    const dateColumn=table.columns.find(c=>c.label==='客户签约日期'),modeColumn=table.columns.find(c=>c.label==='客户签约店型模式'),occupationColumn=table.columns.find(c=>c.label==='客户职业'),statusColumn=table.columns.find(c=>c.label==='客户状态'),sourceColumn=table.columns.find(c=>c.label==='客户线索来源');
    if(!dateColumn||!modeColumn||!occupationColumn||!statusColumn)throw Error('缺少客户签约日期、客户签约店型模式、客户职业或客户状态字段，暂时无法统计。');
    const data={tables:{contracts:table}};
    const modes=new Set((modeColumn.options||[]).map(v=>text(v).trim())),counts=new Map(),statuses=new Set(['在选址','在筹建','在营业','已闭店','已解约','未匹配',...(statusColumn.options||[]).map(v=>text(v).trim())]),statusCounts=new Map(),series=years.map(year=>({year,months:months.map(()=>0),total:0}));
    const sources=new Set((sourceColumn?.options||[]).map(v=>text(v).trim())),sourceCounts=new Map();
    let invalidDate=0,outsideYears=0,allCount=0,nonChannelCount=0,allStatusCount=0,allSourceCount=0;
    // Explicit selections use OR within each field and AND across all three fields.
    // An empty selection matches nothing; the named defaults also include future options.
    const selectedModes=Array.isArray(selection)?new Set(selection):null,selectedStatuses=Array.isArray(statusSelection)?new Set(statusSelection):null,selectedSources=Array.isArray(sourceSelection)?new Set(sourceSelection):null;
    const matches=mode=>selectedModes?selectedModes.has(mode):selection==='all'||selection==='nonChannel'&&mode!=='渠道店'||selection==='mode:'+mode;
    for(const row of table.rows){
      const mode=text(row.values[modeColumn.id]).trim(),date=text(row.values[dateColumn.id]).trim();modes.add(mode);
      // Use the same effective value as the detail column, including manual overrides.
      const status=text(value(data,'contracts',row,statusColumn)).trim();statuses.add(status);
      const source=sourceColumn?text(value(data,'contracts',row,sourceColumn)).trim():'';sources.add(source);
      if(text(row.values[occupationColumn.id]).trim()==='店长改制')continue;
      const modeMatches=matches(mode),statusMatches=selectedStatuses?selectedStatuses.has(status):statusSelection==='all'||statusSelection==='status:'+status,sourceMatches=selectedSources?selectedSources.has(source):sourceSelection==='all'||sourceSelection==='source:'+source;
      if(day(date)===null){if(modeMatches&&statusMatches&&sourceMatches)invalidDate++;continue;}
      const year=Number(date.slice(0,4)),month=Number(date.slice(5,7));
      if(!years.includes(year)){if(modeMatches&&statusMatches&&sourceMatches)outsideYears++;continue;}
      // Each option count respects the other two selectors, excluding its own selection.
      if(modeMatches&&sourceMatches){allStatusCount++;statusCounts.set(status,(statusCounts.get(status)||0)+1);}
      if(statusMatches&&sourceMatches){allCount++;if(mode!=='渠道店')nonChannelCount++;counts.set(mode,(counts.get(mode)||0)+1);}
      if(modeMatches&&statusMatches){allSourceCount++;sourceCounts.set(source,(sourceCounts.get(source)||0)+1);}
      if(modeMatches&&statusMatches&&sourceMatches){const item=series[years.indexOf(year)];item.months[month-1]++;item.total++;}
    }
    return {years,months,series,total:series.reduce((n,s)=>n+s.total,0),invalidDate,outsideYears,allCount,nonChannelCount,allStatusCount,allSourceCount,modes:[...modes].sort((a,b)=>a.localeCompare(b,'zh-CN')).map(mode=>({mode,count:counts.get(mode)||0})),statuses:[...statuses].map(status=>({status,count:statusCounts.get(status)||0})),sources:[...sources].sort((a,b)=>a.localeCompare(b,'zh-CN')).map(source=>({source,count:sourceCounts.get(source)||0}))};
  }
  return {types,copy,text,day,value,fieldError,warnings,filterRows,monthlyContracts,addStoreFeeColumns,isStoreFeeColumn,storeFeeAssociation};
});
