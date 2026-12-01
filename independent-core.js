(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.IndependentCore=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const types={text:'文本',number:'数字',date:'日期',single:'单选',multi:'多选',sequence:'自动序号',elapsed:'日期间隔（天）',contract:'引用客户合同',customer:'自动匹配客户姓名'};
  const copy=x=>JSON.parse(JSON.stringify(x));
  const text=x=>Array.isArray(x)?x.join('、'):String(x==null?'':x);
  const day=v=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(text(v)))return null;const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v?+d/86400000:null;};
  function compare(x,y){
    if(/^[+-]?\d+$/.test(x)&&/^[+-]?\d+$/.test(y)){const a=BigInt(x),b=BigInt(y);return a<b?-1:a>b?1:0;}
    if(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(x)&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(y))return Number(x)-Number(y);
    return x.localeCompare(y,'zh-CN',{numeric:true,sensitivity:'base'});
  }
  function value(data,key,row,col){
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
  return {types,copy,text,day,value,fieldError,warnings,filterRows};
});
