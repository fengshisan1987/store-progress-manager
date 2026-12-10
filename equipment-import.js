(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./equipment-core'));else root.EquipmentImport=factory(root.EquipmentCore);})(typeof globalThis!=='undefined'?globalThis:this,function(E){
  'use strict';
  const compact=s=>String(s??'').normalize('NFKC').replace(/\s+/g,'').trim();
  const nameKey=s=>compact(s).toLowerCase();
  function quantity(s){const t=compact(s);if(!/^\d+(?:\.0+)?(?:台|个|套|件|只|盏|组)?$/.test(t))return null;const n=Number(t.replace(/(?:台|个|套|件|只|盏|组)$/,''));return Number.isSafeInteger(n)&&n<=1000000?n:null;}
  function money(s){const t=compact(s).replace(/[¥￥,]/g,'');if(!t)return null;try{return E.cents(t);}catch(_){return null;}}
  function lines(items){
    const result=[];for(const item of [...items].sort((a,b)=>a.y-b.y||a.x-b.x)){
      let line=result[result.length-1];if(!line||Math.abs(line.y-item.y)>Math.max(1,item.h*.4)){line={y:item.y,h:item.h,items:[]};result.push(line);}line.items.push(item);
    }
    return result.map(l=>({...l,text:l.items.sort((a,b)=>a.x-b.x).map(i=>i.text).join('')}));
  }
  function parsePages(pages){
    if(!Array.isArray(pages)||!pages.length||pages.length>30)throw Error('请使用 1—30 页的设备清单 PDF');
    const rows=[],warnings=[];let layout=null,documentName='',totalCents=null,anyText=false;
    for(let p=0;p<pages.length;p++){
      const page=pages[p],items=page.items.filter(i=>compact(i.text));if(items.length>20000)throw Error('文件内容过多，请拆分后导入');if(items.length)anyText=true;
      const centers=i=>(i.x+i.w/2)/page.width;
      const nameHeader=items.find(i=>compact(i.text)==='设备名称'),qtyHeader=items.find(i=>compact(i.text)==='数量');
      let minY=-Infinity;
      if(nameHeader&&qtyHeader){
        const header=items.filter(i=>Math.abs(i.y-nameHeader.y)<nameHeader.h*1.5&&centers(i)>=centers(nameHeader)).sort((a,b)=>centers(a)-centers(b));
        const column=(item)=>{const c=centers(item),before=header.filter(i=>centers(i)<c-.003).pop(),after=header.find(i=>centers(i)>c+.003);return [before?(centers(before)+c)/2:Math.max(0,c-.07),after?(centers(after)+c)/2:Math.min(1,c+.07)];};
        const amount=header.find(i=>/^(含税合计|含税金额|报价合计)/.test(compact(i.text))),purchase=header.find(i=>compact(i.text)==='采购类型');
        // Unit labels on the next line belong to their main header, not separate columns.
        const bands=header.filter(i=>!/^[(（].*[)）]$/.test(compact(i.text)));header.splice(0,header.length,...bands);
        const supplier=header.find(i=>/^(供应商|供应商信息|供应商名称)$/.test(compact(i.text))),costUnit=header.find(i=>/^成本单价/.test(compact(i.text))),quoteUnit=header.find(i=>/^(含税单价|报价单价|含税报价单价)/.test(compact(i.text)));
        layout={supplier:supplier?column(supplier):null,costUnit:costUnit?column(costUnit):null,quoteUnit:quoteUnit?column(quoteUnit):null,name:column(nameHeader),quantity:column(qtyHeader),amount:amount?column(amount):null,purchase:purchase?column(purchase):null};minY=Math.max(...header.map(i=>i.y))+nameHeader.h;
        const title=items.filter(i=>i.y<nameHeader.y-nameHeader.h*2).map(i=>i.text).join('');if(!documentName)documentName=compact(title).replace(/[-—–·]?设备清单.*$/,'');
      }
      if(!layout){if(items.length)warnings.push('第 '+(p+1)+' 页未找到设备名称和数量表头，未导入该页');continue;}
      if(!items.length){warnings.push('第 '+(p+1)+' 页没有可读取文字，未导入该页');continue;}
      const inColumn=(key)=>items.filter(i=>i.y>minY&&layout[key]&&centers(i)>layout[key][0]&&centers(i)<layout[key][1]);
      const names=lines(inColumn('name')),qty=lines(inColumn('quantity')),amounts=lines(inColumn('amount')),purchases=lines(inColumn('purchase')),suppliers=lines(inColumn('supplier')),costUnits=lines(inColumn('costUnit')),quoteUnits=lines(inColumn('quoteUnit'));
      const total=names.find(i=>/^(合计|总计|总金额)$/.test(compact(i.text)));if(total){const a=amounts.find(i=>Math.abs(i.y-total.y)<total.h);if(a)totalCents=money(a.text);}
      const endY=total?total.y-total.h:Infinity;
      const anchors=lines([...qty,...amounts,...purchases].filter(l=>l.y<endY).map(l=>({x:0,w:0,y:l.y,h:l.h,text:l.text}))).map(l=>({y:l.y,h:l.h,parts:[]}));
      const bodyNames=names.filter(n=>n.y<endY&&!/^(设备名称|第\d+页|\d+\/\d+)$/.test(compact(n.text)));
      // An empty quantity must be reported, never inferred from nearby prices or model numbers.
      for(const line of bodyNames){let best=anchors.reduce((a,b)=>!a||Math.abs(b.y-line.y)<Math.abs(a.y-line.y)?b:a,null);if(!best||Math.abs(best.y-line.y)>line.h*2.1){best={y:line.y,h:line.h,parts:[]};anchors.push(best);}best.parts.push(line);}
      for(const a of anchors.sort((x,y)=>x.y-y.y)){
        if(!a.parts.length){warnings.push('第 '+(p+1)+' 页有一行未识别到设备名称，未导入该行');continue;}
        const name=a.parts.sort((x,y)=>x.y-y.y).map(n=>n.text).join(''),pick=arr=>arr.filter(x=>Math.abs(x.y-a.y)<a.h*.9).map(x=>x.text).join('');
        const quantityText=pick(qty),amountText=pick(amounts);rows.push({page:p+1,name:compact(name),quantityText,quantity:quantity(quantityText),amountText,amountCents:money(amountText),purchase:pick(purchases),supplier:pick(suppliers),costUnitCents:money(pick(costUnits)),quoteUnitCents:money(pick(quoteUnits))});
        if(rows.length>500)throw Error('设备清单超过 500 项，请拆分后导入');
      }
    }
    if(!anyText)throw Error('这份 PDF 没有可读取文字，暂不支持扫描件或照片。请使用表格直接导出的 PDF');
    if(!rows.length)throw Error('未能识别设备清单表格，请使用含“设备名称”和“数量”列的 PDF');
    const sumCents=rows.reduce((n,r)=>n+(r.amountCents??0),0);if(totalCents!==null&&sumCents!==totalCents)warnings.push('识别到的金额合计与文件总计不一致，请核对清单后选择要导入的内容');
    return {rows,warnings,documentName,totalCents,sumCents,pages:pages.length};
  }
  function match(parsed,items){
    const byName=new Map();for(const item of items){const k=nameKey(item.name);byName.set(k,[...(byName.get(k)||[]),item]);}
    const candidates=parsed.rows.map((row,index)=>{
      const keys=nameKey(row.name)==='收银系统'?['收银机','收银配件']:[row.name],targets=keys.flatMap(k=>byName.get(nameKey(k))||[]);let reason='';
      if(keys.some(k=>(byName.get(nameKey(k))||[]).length>1))reason='模板中有同名设备，请手动确认';
      else if(targets.length!==keys.length)reason=keys.length===2?'缺少收银机或收银配件，无法拆分':'模板中没有对应项目';
      if(row.quantity===null)reason=(reason?reason+'；':'')+'数量不是明确的整数，请手动填写';
      const needsCost=parsed.sourceKind==='xlsx'&&row.costMissing;
      const fillExisting=needsCost&&!reason&&targets.length===1;
      if(needsCost)reason=(reason?reason+'；':'')+'N 列成本待补充';
      return {...row,index,targets,reason,fillExisting};
    });
    const counts=new Map();for(const row of candidates)for(const t of row.targets)counts.set(t.id,(counts.get(t.id)||0)+1);
    const matched=[],unmatched=[];for(const row of candidates){
      if(row.targets.some(t=>counts.get(t.id)>1)){row.reason='清单中多行对应同一设备，请手动确认，避免重复计数';row.fillExisting=false;}
      if(row.reason){unmatched.push(row);continue;}
      const quoteCents=row.targets.some(t=>money(t.quotePrice)===null)?null:row.targets.reduce((n,t)=>n+E.cents(t.quotePrice),0)*row.quantity;if(quoteCents!==null&&!Number.isSafeInteger(quoteCents))throw Error('设备报价金额超出允许范围');
      matched.push({...row,quoteCents,priceDifference:quoteCents!==null&&row.amountCents!==null&&row.amountCents!==quoteCents});
    }
    const ids=new Set(matched.flatMap(r=>r.targets.map(t=>t.id)));
    return {...parsed,matched,unmatched,targetCount:ids.size,retained:items.filter(t=>!ids.has(t.id)&&Number(t.quantity)>0),differences:matched.filter(r=>r.priceDifference)};
  }
  function apply(items,report){const next=E.copy(items),byId=new Map(next.map(t=>[t.id,t]));for(const row of report.matched)for(const t of row.targets){if(!byId.has(t.id))throw Error('设备列表已变化，请重新导入');byId.get(t.id).quantity=row.quantity;}return E.normalize(next);}
  function sourceUnit(row){
    if(Number.isSafeInteger(row.quoteUnitCents)&&row.quoteUnitCents>=0)return row.quoteUnitCents;
    return row.quantity>0&&Number.isSafeInteger(row.amountCents)&&row.amountCents>=0&&row.amountCents%row.quantity===0?row.amountCents/row.quantity:null;
  }
  function canAdd(row,items){return row.quantity!==null&&!(row.targets||[]).length&&nameKey(row.name)!=='收银系统'&&!items.some(t=>nameKey(t.name)===nameKey(row.name));}
  function canSelect(row,items){return canAdd(row,items)||row.fillExisting===true;}
  function setCost(item,amount,quantity){item.costPrice=Math.round(amount/quantity)/100;item.costBasis={quantity,amount:amount/100};}
  function allocateCost(targets,row){
    if(!Number.isSafeInteger(row.costTotalCents)||row.quantity<=0)throw Error(row.name+'：N 列成本合计无效');
    const weights=targets.map(t=>money(t.costPrice)||0),sum=weights.reduce((a,b)=>a+b,0);let assigned=0;
    targets.forEach((t,n)=>{const cents=n===targets.length-1?row.costTotalCents-assigned:Math.round(row.costTotalCents*(sum?weights[n]/sum:1/targets.length));setCost(t,cents,row.quantity);assigned+=cents;});
  }
  function applySelection(items,report,prices={},selected=[],makeId){
    const next=E.copy(items),byId=new Map(next.map(t=>[t.id,t]));let added=0,updated=0;
    if(report.fullList)for(const t of next)t.quantity=0;
    for(const row of report.matched){
      const targets=row.targets.map(t=>{if(!byId.has(t.id))throw Error('设备列表已变化，请重新导入');return byId.get(t.id);});
      for(const t of targets)t.quantity=row.quantity;
      if(report.sourceKind==='xlsx')allocateCost(targets,row);
      if(prices[row.index]==='file'){
        const unit=sourceUnit(row);if(unit===null)throw Error(row.name+'：清单单价不明确，请在设备明细中补充');
        if(targets.length===1)targets[0].quotePrice=unit/100;
        else {
          // A set remains two inventory lines; preserve the existing price ratio and exact set total.
          const weights=targets.map(t=>E.cents(t.quotePrice)),total=weights.reduce((a,b)=>a+b,0);let assigned=0;
          targets.forEach((t,n)=>{const cents=n===targets.length-1?unit-assigned:Math.round(unit*(total?weights[n]/total:1/targets.length));t.quotePrice=cents/100;assigned+=cents;});
        }
      }
    }
    for(const index of new Set(selected)){
      const row=report.unmatched.find(r=>String(r.index)===String(index));if(!row||!canSelect(row,next))throw Error('所选项目已存在或数量不明确，请重新核对清单');
      const unit=sourceUnit(row);
      if(row.fillExisting){const target=byId.get(row.targets[0].id);if(!target)throw Error('设备列表已变化，请重新导入');target.quantity=row.quantity;target.costPrice='';delete target.costBasis;if(money(target.quotePrice)===null&&unit!==null)target.quotePrice=unit/100;updated++;continue;}
      const item={id:makeId(),name:row.name,supplier:row.supplier||'',quantity:row.quantity,costPrice:Number.isSafeInteger(row.costUnitCents)?row.costUnitCents/100:'',quotePrice:unit===null?'':unit/100};
      if(report.sourceKind==='xlsx'&&Number.isSafeInteger(row.costTotalCents))setCost(item,row.costTotalCents,row.quantity);
      next.push(item);added++;
    }
    if(next.length>500)throw Error('设备明细最多支持 500 项');return {items:next,added,updated};
  }
  function csv(report){const cell=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';const excel=report.sourceKind==='xlsx',rows=[['位置','清单设备名称','数量原文',...(excel?['N 列成本合计（元）']:[]),'清单含税合计（元）','采购类型','未导入原因'],...report.unmatched.map(r=>[r.sheet?r.sheet+' 第 '+r.row+' 行':'第 '+r.page+' 页',r.name,r.quantityText,...(excel?[r.costTotalCents===null?'':r.costTotalCents/100]:[]),r.amountText,r.purchase,r.reason])];return '\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n');}
  return {parsePages,match,apply,quantity,money,csv,nameKey,sourceUnit,canAdd,canSelect,applySelection};
});
