(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.EquipmentCore=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const key='_equipmentItems',column='设备费用',copy=x=>JSON.parse(JSON.stringify(x));
  const sections={init:{key,cost:'initCost',quote:'initQuote',label:'初始'},change:{key:'_equipmentChanges',cost:'changeCost',quote:'changeQuote',label:'增减项'}};
  const paymentKeys={firstPay:'_equipmentFirstPay',secondPay:'_equipmentSecondPay'},internalKeys=[key,sections.change.key,...Object.values(paymentKeys)];
  const section=mode=>sections[mode]||sections.init;
  const active=(fin,mode='init')=>Array.isArray(fin?.[section(mode).key]);
  const paymentsActive=(fin,row)=>Object.prototype.hasOwnProperty.call(fin||{},paymentKeys[row]);
  const locked=(fin,row)=>['initCost','initQuote'].includes(row)?active(fin):['changeCost','changeQuote'].includes(row)?active(fin,'change'):!!paymentKeys[row]&&paymentsActive(fin,row);
  function signedQuantity(v){const s=String(v??'').trim();if(!/^-?\d*$/.test(s)||s==='-'||Math.abs(Number(s))>1000000)throw Error('增减数量请填写 -1000000—1000000 的整数');return Number(s||0);}
  const itemQuantity=(v,mode)=>mode==='change'?signedQuantity(v):quantity(v);
  const paymentId=(mode,id)=>mode+':'+id;
  const payment=(fin,row,mode,id)=>cents(fin?.[paymentKeys[row]]?.[paymentId(mode,id)]||0);
  function paymentMap(fin,row){return copy(fin[paymentKeys[row]]||{unassigned:fin[row]?.[column]||0});}
  function paymentTotal(map){let sum=0;for(const v of Object.values(map||{}))sum+=cents(v||0);if(!Number.isSafeInteger(sum))throw Error('付款合计金额超出允许范围');return sum;}
  function derivePayments(fin){for(const [row,k] of Object.entries(paymentKeys))if(paymentsActive(fin,row))fin[row]={...fin[row],[column]:paymentTotal(fin[k])/100};return fin;}
  function reconcile(fin){
    for(const mode of ['init','change'])if(active(fin,mode))apply(fin,fin[section(mode).key],mode);
    const ids=new Set(['unassigned']);for(const mode of ['init','change'])for(const v of fin[section(mode).key]||[])ids.add(paymentId(mode,v.id));
    for(const [row,k] of Object.entries(paymentKeys))if(paymentsActive(fin,row)){
      const map=fin[k];if(!map||typeof map!=='object'||Array.isArray(map)||Object.keys(map).length>1001)throw Error('设备付款明细格式无效');
      for(const [id,v] of Object.entries(map)){if(!ids.has(id))throw Error('付款对应的设备不存在，请先处理该设备的付款记录');map[id]=cents(v||0)/100;}
    }
    return derivePayments(fin);
  }
  function projectPayments(fin,access){const out={};for(const [row,k] of Object.entries(paymentKeys))if(access[row]&&paymentsActive(fin,row))out[k]=copy(fin[k]);return out;}
  function unpaidMap(fin){const out={};for(const mode of ['init','change'])for(const v of fin[section(mode).key]||[])out[paymentId(mode,v.id)]=(costAmount(v,mode)-payment(fin,'firstPay',mode,v.id)-payment(fin,'secondPay',mode,v.id))/100;return out;}

  function cents(v){
    const s=String(v??'').trim();
    if(!/^\d+(?:\.\d{1,2})?$/.test(s))throw Error('单价请填写非负金额，最多两位小数');
    const [a,b='']=s.split('.'),n=Number(a)*100+Number(b.padEnd(2,'0'));
    if(!Number.isSafeInteger(n)||n>10000000000)throw Error('单价超出允许范围');
    return n;
  }
  function quantity(v){const s=String(v??'').trim();if(!/^\d*$/.test(s)||Number(s)>1000000)throw Error('数量请填写 0—1000000 的整数');return Number(s||0);}
  function costBasis(v){
    if(v.costBasis===undefined)return null;
    const b=v.costBasis,n=quantity(b?.quantity);if(!n)throw Error('导入成本的原始数量无效');
    const amount=cents(b.amount);
    if(cents(v.costPrice)!==Math.round(amount/n))throw Error('成本单价与导入合计不一致，请重新填写单价');
    return {quantity:n,amount:amount/100};
  }
  function costAmount(v,mode='init'){
    const n=itemQuantity(v.quantity,mode),b=costBasis(v);
    // Preserve the imported line total even when it cannot be divided into whole cents.
    if(b){const divisor=BigInt(b.quantity),scaled=BigInt(cents(b.amount))*BigInt(n);const sign=scaled<0n?-1n:1n;return Number(sign*((sign*scaled*2n+divisor)/(divisor*2n)));}
    return cents(v.costPrice)*n;
  }
  function normalize(items,mode='init'){
    if(!Array.isArray(items)||items.length>500)throw Error('设备明细格式无效或超过 500 项');
    const ids=new Set();return items.map((v,i)=>{
      if(!v||typeof v!=='object'||typeof v.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(v.id)||ids.has(v.id))throw Error('设备编号无效或重复');ids.add(v.id);
      const name=String(v.name??'').trim(),supplier=String(v.supplier??'').trim();
      if(!name||name.length>200||supplier.length>300)throw Error('第 '+(i+1)+' 项请填写有效设备名称和供应商');
      if(String(v.costPrice??'').trim()==='')throw Error(name+'：请补充成本单价');
      if(String(v.quotePrice??'').trim()==='')throw Error(name+'：请补充报价单价');
      const basis=costBasis(v);return {id:v.id,name,supplier,costPrice:cents(v.costPrice)/100,quotePrice:cents(v.quotePrice)/100,quantity:itemQuantity(v.quantity,mode),...(basis?{costBasis:basis}:{})};
    });
  }
  function totals(items,mode='init'){let cost=0,quote=0;for(const v of items){const n=itemQuantity(v.quantity,mode);cost+=costAmount(v,mode);quote+=cents(v.quotePrice)*n;}if(!Number.isSafeInteger(cost)||!Number.isSafeInteger(quote))throw Error('设备合计金额超出允许范围');return {cost:cost/100,quote:quote/100};}
  function apply(fin,items,mode='init'){const cfg=section(mode),rows=normalize(items,mode),t=totals(rows,mode);fin[cfg.key]=rows;fin[cfg.cost]={...fin[cfg.cost],[column]:t.cost};fin[cfg.quote]={...fin[cfg.quote],[column]:t.quote};return fin;}
  function project(items,cost,quote){return items.map(v=>({id:v.id,name:v.name,supplier:v.supplier,quantity:v.quantity,...(cost?{costPrice:v.costPrice,...(v.costBasis?{costBasis:copy(v.costBasis)}:{})}:{}),...(quote?{quotePrice:v.quotePrice}:{})}));}
  function sheet(stores,cost=true,quote=true,mode='init',access={firstPay:true,secondPay:true,unpaid:true}){
    const cfg=section(mode),headers=['门店标识','门店名称','设备名称','供应商信息','数量',...(cost?['成本单价（元）',cfg.label+'成本金额（元）']:[]),...(quote?['含税报价单价（元）',cfg.label+'报价金额（元）']:[]),...(access.firstPay?['首次结算支付金额（元）']:[]),...(access.secondPay?['后续结算支付金额（元）']:[]),...(access.unpaid?['未支付金额（元，未扣佣金）']:[])],rows=[];
    for(const s of stores)for(const v of s._finance?.[cfg.key]||[]){const fin=s._finance;rows.push([s._syncId,s['门店']||s._permissionFinance?.info?.['门店']||'',v.name,v.supplier,v.quantity,...(cost?[v.costPrice,costAmount(v,mode)/100]:[]),...(quote?[v.quotePrice,cents(v.quotePrice)*v.quantity/100]:[]),...(access.firstPay?[payment(fin,'firstPay',mode,v.id)/100]:[]),...(access.secondPay?[payment(fin,'secondPay',mode,v.id)/100]:[]),...(access.unpaid?[(costAmount(v,mode)-payment(fin,'firstPay',mode,v.id)-payment(fin,'secondPay',mode,v.id))/100]:[])]);}
    return {name:mode==='change'?'设备增减项明细':'设备明细',headers,rows};
  }
  function sheets(stores){return [sheet(stores),...(stores.some(s=>active(s._finance,'change'))?[sheet(stores,true,true,'change')]:[])];}
  return {key,column,copy,active,cents,quantity,costAmount,normalize,totals,apply,project,sheet,sheets,section,itemQuantity,internalKeys,paymentKeys,paymentId,payment,paymentMap,paymentTotal,paymentsActive,derivePayments,reconcile,projectPayments,unpaidMap,locked};
});
