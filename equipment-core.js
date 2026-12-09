(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.EquipmentCore=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const key='_equipmentItems',column='设备费用',copy=x=>JSON.parse(JSON.stringify(x));
  const active=fin=>Array.isArray(fin?.[key]);
  function cents(v){
    const s=String(v??'').trim();
    if(!/^\d+(?:\.\d{1,2})?$/.test(s))throw Error('单价请填写非负金额，最多两位小数');
    const [a,b='']=s.split('.'),n=Number(a)*100+Number(b.padEnd(2,'0'));
    if(!Number.isSafeInteger(n)||n>10000000000)throw Error('单价超出允许范围');
    return n;
  }
  function quantity(v){const s=String(v??'').trim();if(!/^\d*$/.test(s)||Number(s)>1000000)throw Error('数量请填写 0—1000000 的整数');return Number(s||0);}
  function normalize(items){
    if(!Array.isArray(items)||items.length>500)throw Error('设备明细格式无效或超过 500 项');
    const ids=new Set();return items.map((v,i)=>{
      if(!v||typeof v!=='object'||typeof v.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(v.id)||ids.has(v.id))throw Error('设备编号无效或重复');ids.add(v.id);
      const name=String(v.name??'').trim(),supplier=String(v.supplier??'').trim();
      if(!name||name.length>200||supplier.length>300)throw Error('第 '+(i+1)+' 项请填写有效设备名称和供应商');
      if(String(v.costPrice??'').trim()==='')throw Error(name+'：请补充成本单价');
      if(String(v.quotePrice??'').trim()==='')throw Error(name+'：请补充报价单价');
      return {id:v.id,name,supplier,costPrice:cents(v.costPrice)/100,quotePrice:cents(v.quotePrice)/100,quantity:quantity(v.quantity)};
    });
  }
  function totals(items){let cost=0,quote=0;for(const v of items){const n=quantity(v.quantity);cost+=cents(v.costPrice)*n;quote+=cents(v.quotePrice)*n;}if(!Number.isSafeInteger(cost)||!Number.isSafeInteger(quote))throw Error('设备合计金额超出允许范围');return {cost:cost/100,quote:quote/100};}
  function apply(fin,items){const rows=normalize(items),t=totals(rows);fin[key]=rows;fin.initCost={...fin.initCost,[column]:t.cost};fin.initQuote={...fin.initQuote,[column]:t.quote};return fin;}
  function project(items,cost,quote){return items.map(v=>({id:v.id,name:v.name,supplier:v.supplier,quantity:v.quantity,...(cost?{costPrice:v.costPrice}:{}),...(quote?{quotePrice:v.quotePrice}:{})}));}
  function sheet(stores,cost=true,quote=true){
    const headers=['门店标识','门店名称','设备名称','供应商信息','数量',...(cost?['成本单价（元）','初始成本金额（元）']:[]),...(quote?['含税报价单价（元）','初始报价金额（元）']:[])],rows=[];
    for(const s of stores)for(const v of s._finance?.[key]||[])rows.push([s._syncId,s['门店']||s._permissionFinance?.info?.['门店']||'',v.name,v.supplier,v.quantity,...(cost?[v.costPrice,cents(v.costPrice)*v.quantity/100]:[]),...(quote?[v.quotePrice,cents(v.quotePrice)*v.quantity/100]:[])]);
    return {name:'设备明细',headers,rows};
  }
  return {key,column,copy,active,cents,quantity,normalize,totals,apply,project,sheet};
});
