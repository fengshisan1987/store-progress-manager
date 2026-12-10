(function(){
  'use strict';
  const E=EquipmentCore,el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const rights=(mode='init')=>{const cfg=E.section(mode),field=(row,edit=false)=>PermissionUI.field('finance',row+'.设备费用',edit);return {cost:field(cfg.cost),quote:field(cfg.quote),edit:field(cfg.cost,true)&&field(cfg.quote,true),firstPay:field('firstPay'),secondPay:field('secondPay'),unpaid:field('unpaid'),firstEdit:field('firstPay',true),secondEdit:field('secondPay',true)};};
  const anyView=r=>r.cost||r.quote||r.firstPay||r.secondPay||r.unpaid;

  let draft=null,popup=null,change=null;
  function beginFinance(idx,onChange){closePopup();const s=STORES[idx];draft={id:s._syncId,finance:E.copy(s._finance||{})};change=onChange||null;}
  function financeFor(store){return draft?.id===store._syncId?(draft.submitted?store._finance:draft.finance):null;}
  function cancelFinance(){closePopup();draft=null;change=null;}
  function prepareSave(idx){if(draft?.id!==STORES[idx]._syncId)throw Error('编辑门店已变化，请重新打开结算明细');if(!draft.submitted){STORES[idx]._finance=E.copy(draft.finance);draft.submitted=true;}}
  function closePopup(){if(typeof EquipmentImportUI!=='undefined')EquipmentImportUI.close();if(!popup)return;const old=popup;popup=null;old.overlay.remove();old.focus?.focus?.();}
  function buttonHtml(idx,readonly=false,mode='init'){const r=rights(mode);if(!anyView(r))return '';const fin=financeFor(STORES[idx])||STORES[idx]._finance||{};if(!E.active(fin,mode)&&(readonly||!r.edit))return '';const label=mode==='change'?'设备增减项明细':'设备明细';return `<button type="button" class="eq-entry" onclick="EquipmentUI.open(${idx},${!!readonly},'${mode}')">${E.active(fin,mode)?(readonly||!(r.edit||r.firstEdit||r.secondEdit)?'查看':'编辑'):'录入'}${label}</button>`;}

  function refresh(idx){
    if(change){change();return;}
    const bd=document.getElementById('financeEditBd');if(!bd)return;
    const x=bd.scrollLeft,y=bd.scrollTop;bd.innerHTML=renderFinanceEditForm(idx);PermissionUI.apply();bd.scrollLeft=x;bd.scrollTop=y;
  }
  async function open(idx,readonly=false,mode='init'){
    const r=rights(mode),cfg=E.section(mode),store=STORES[idx];if(!store||!anyView(r))return;
    const fin=financeFor(store)||store._finance||{},editable=!readonly&&r.edit&&draft?.id===store._syncId;
    const payEditable=!readonly&&draft?.id===store._syncId,canSubmit=editable||payEditable&&(r.firstEdit||r.secondEdit),paymentDraft=E.copy(fin),paymentChanges=new Set();
    if(!E.active(fin,mode)&&!editable)return;
    closePopup();const focus=document.activeElement,overlay=el('div',undefined,'eq-overlay'),dialog=el('section',undefined,'eq-dialog');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','设备明细');
    const head=el('header',undefined,'eq-head'),title=el('h2',(store['门店']||store._permissionFinance?.info?.['门店']||'当前门店')+(mode==='change'?' · 设备增减项明细':' · 设备明细')),close=el('button','关闭');close.type='button';close.onclick=closePopup;head.append(title,close);
    const body=el('div',undefined,'eq-body'),foot=el('footer',undefined,'eq-foot'),error=el('p','', 'eq-error');error.setAttribute('role','alert');dialog.append(head,body,foot);overlay.append(dialog);document.body.append(overlay);const session={overlay,focus};popup=session;close.focus();
    overlay.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();closePopup();}if(e.key==='Tab'){const nodes=[...dialog.querySelectorAll('button,input')].filter(x=>!x.disabled);if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes[nodes.length-1]?.focus();}else if(!e.shiftKey&&document.activeElement===nodes[nodes.length-1]){e.preventDefault();nodes[0]?.focus();}}};
    let items;
    try{
      if(E.active(fin,mode))items=E.copy(fin[cfg.key]);else{
        body.textContent='正在读取设备清单…';const resp=await SessionAuth.request('/jd-api/permissions/equipment-template?mode='+mode);const data=await resp.json();if(!resp.ok)throw Error(data.message||'读取设备清单失败');items=data.items;
      }
      if(popup!==session)return;
    }catch(e){if(popup===session)body.textContent=e.message;return;}
    body.replaceChildren();body.append(el('p',editable?'填写数量后自动计算，数量为 0 或空白的项目不计费。单价调整只影响当前门店。确认回填后，请在结算页面点击“保存”。':'以下为该门店已保存的设备明细，仅展示你有权查看的金额。','eq-note'));
    if(editable&&!E.active(fin,mode)){const parts=[];if(r.cost)parts.push(cfg.label+'成本 ¥'+Number(fin[cfg.cost]?.设备费用||0).toFixed(2));if(r.quote)parts.push(cfg.label+'报价 ¥'+Number(fin[cfg.quote]?.设备费用||0).toFixed(2));body.append(el('p','当前设备总额：'+parts.join('，')+'。确认后将替换为本次明细合计。','eq-note'));}
    if(mode==='change')body.append(el('p','增项填正数量，减项填负数量；只录入本次增减的设备。增减项成本、报价及付款会与初始设备明细合并到外层结算。','eq-note'));
    if(r.firstPay||r.secondPay||r.unpaid)body.append(el('p','付款填写该行设备的总金额，后续付款填写累计金额。未支付＝本行成本合计－首次付款－后续付款；负数表示超付或待退。佣金仍在外层填写，并从外层未支付合计扣除。','eq-note'));
    function setPayment(row,id,value){const k=E.paymentKeys[row];if(!paymentChanges.has(row))paymentDraft[k]=E.paymentMap(paymentDraft,row);paymentDraft[k][id]=value===''?0:value;paymentChanges.add(row);}
    let importReport=null;
    if(editable){
      const toolbar=el('div',undefined,'eq-import-toolbar'),choose=el('button','导入设备清单'),input=el('input'),status=el('span','','eq-note'),view=el('button','查看导入结果');
      const dropzone=el('div',undefined,'eq-dropzone'),copy=el('div',undefined,'eq-drop-copy'),dropMessage=el('p','','eq-drop-message');
      dropzone.setAttribute('role','region');dropzone.setAttribute('aria-label','设备清单拖放区');dropMessage.setAttribute('role','alert');status.setAttribute('role','status');
      copy.append(el('strong','将设备清单 PDF / Excel 拖到这里'),el('span','支持拖入已下载的微信 / 企业微信文件，或点击右侧选择文件。每次 1 份；PDF 不超过 20 MB，Excel（.xlsx）不超过 50 MB。'));
      choose.type=view.type='button';input.type='file';input.accept='.pdf,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';input.hidden=true;input.setAttribute('aria-label','设备清单文件');view.hidden=true;
      choose.onclick=()=>{input.value='';input.click();};let reading=false,dragDepth=0;
      const importOptions=()=>({items:E.copy(items),storeName:store['门店']||store._permissionFinance?.info?.['门店']||'当前门店',onApply:(next,report)=>{
        if(popup!==session||draft?.id!==store._syncId||!rights(mode).edit)throw Error('结算编辑或权限已变化，请重新打开设备明细');
        items=next;importReport=report;renderRows();status.textContent='已导入 '+report.importedCount+' 个设备，其中新增 '+report.addedCount+' 个。请核对明细后回填保存。';view.hidden=false;
      }});
      async function importFiles(files){
        dropMessage.textContent='';
        if(reading)return;
        if(files.length!==1){dropMessage.textContent=files.length?'每次请只拖入 1 份设备清单，避免混入其他门店。':'没有收到可读取的文件。请先在微信或企业微信中下载文件，再拖入；也可以保存到桌面后拖入或点击选择文件。';return;}
        const file=files[0];
        try{EquipmentImportUI.validateFile(file);}catch(e){dropMessage.textContent=e.message;return;}
        if(popup!==session||draft?.id!==store._syncId||!rights(mode).edit){dropMessage.textContent='结算编辑或权限已变化，请重新打开设备明细。';return;}
        reading=true;choose.disabled=true;
        try{await EquipmentImportUI.open({file,...importOptions()});}catch(e){if(popup===session)dropMessage.textContent=e.message;}finally{reading=false;choose.disabled=false;}
      }
      input.onchange=()=>input.files?.length?importFiles(Array.from(input.files)):undefined;
      const stopDrag=e=>{e.preventDefault();e.stopPropagation();};
      overlay.ondragenter=e=>{stopDrag(e);if(Array.from(e.dataTransfer?.types||[]).includes('Files')){dragDepth++;dropzone.classList.add('eq-dragging');}};
      overlay.ondragover=e=>{stopDrag(e);if(e.dataTransfer)e.dataTransfer.dropEffect='copy';};
      overlay.ondragleave=e=>{stopDrag(e);if(--dragDepth<=0){dragDepth=0;dropzone.classList.remove('eq-dragging');}};
      overlay.ondrop=e=>{
        stopDrag(e);dragDepth=0;dropzone.classList.remove('eq-dragging');
        const transfer=e.dataTransfer;let files=Array.from(transfer?.files||[]);
        if(!files.length)files=Array.from(transfer?.items||[]).filter(item=>item.kind==='file').map(item=>item.getAsFile()).filter(Boolean);
        return importFiles(files);
      };
      view.onclick=()=>EquipmentImportUI.open({report:importReport,...importOptions()});
      dropzone.append(copy,choose,input);toolbar.append(dropzone,dropMessage,view,status);body.append(toolbar);
    }
    const wrap=el('div',undefined,'eq-table-wrap'),table=el('table',undefined,'eq-table'),thead=el('thead'),tr=el('tr');
    table.classList.add('eq-with-payments');if(r.cost)table.classList.add('eq-has-cost');
    const pinnedClass={name:'eq-pin-name',supplier:'eq-pin-supplier',costPrice:'eq-pin-cost'};
    const payLabels={firstPay:'首次结算支付金额',secondPay:'后续结算支付金额',unpaid:'未支付金额'};
    for(const t of ['设备名称','供应商信息',...(r.cost?['成本单价（元）']:[]),...(r.quote?['含税报价单价（元）']:[]),'数量',...(r.cost?[cfg.label+'成本金额（元）']:[]),...(r.quote?[cfg.label+'报价金额（元）']:[]),...Object.keys(payLabels).filter(k=>r[k]).map(k=>payLabels[k]+'（元）')])tr.append(el('th',t,{'设备名称':pinnedClass.name,'供应商信息':pinnedClass.supplier,'成本单价（元）':pinnedClass.costPrice}[t]));thead.append(tr);const tbody=el('tbody');table.append(thead,tbody);wrap.append(table);body.append(wrap);
    const summary=el('div',undefined,'eq-summary');foot.append(summary,error);let fields=[];
    function renderRows(){tbody.replaceChildren();fields=[];for(const item of items){
      const row=el('tr');row.dataset.itemId=item.id;const entry={item,inputs:{}};
      for(const key of ['name','supplier',...(r.cost?['costPrice']:[]),...(r.quote?['quotePrice']:[]),'quantity']){
        const td=el('td',undefined,pinnedClass[key]);if(editable){const input=el('input');input.value=String(item[key]??'');input.dataset.field=key;input.setAttribute('aria-label',item.name+' '+({name:'设备名称',supplier:'供应商',costPrice:'成本单价',quotePrice:'报价单价',quantity:'数量'}[key]));
          if(['costPrice','quotePrice','quantity'].includes(key)){input.type='number';input.min=mode==='change'&&key==='quantity'?'-1000000':'0';input.step=key==='quantity'?'1':'0.01';input.max=key==='quantity'?'1000000':'100000000';}else input.maxLength=key==='name'?200:300;
          input.oninput=()=>{item[key]=input.value;if(key==='costPrice')delete item.costBasis;recalculate();};entry.inputs[key]=input;td.append(input);
        }else td.textContent=['costPrice','quotePrice'].includes(key)?Number(item[key]).toFixed(2):String(item[key]??'');row.append(td);
      }
      for(const k of ['cost','quote'])if(r[k]){entry[k]=el('td','0.00','eq-money');row.append(entry[k]);}
      for(const k of ['firstPay','secondPay'])if(r[k]){const td=el('td'),value=paymentDraft[E.paymentKeys[k]]?.[E.paymentId(mode,item.id)]||0;
        if(payEditable&&r[k==='firstPay'?'firstEdit':'secondEdit']){const input=el('input');input.type='number';input.min='0';input.step='0.01';input.value=String(value);input.dataset.field=k;input.setAttribute('aria-label',item.name+' '+payLabels[k]);input.oninput=()=>{setPayment(k,E.paymentId(mode,item.id),input.value);recalculate();};td.append(input);}else td.textContent=Number(value).toFixed(2);row.append(td);
      }
      if(r.unpaid){entry.unpaid=el('td','0.00','eq-money');row.append(entry.unpaid);}fields.push(entry);tbody.append(row);
    }recalculate();}
    function recalculate(){
      error.textContent='';const sums={cost:0,quote:0,firstPay:0,secondPay:0,unpaid:0},ready={cost:true,quote:true,firstPay:true,secondPay:true,unpaid:true};
      for(const e of fields){let n;try{n=E.itemQuantity(e.item.quantity,mode);}catch(err){error.textContent=e.item.name+'：'+err.message;ready.cost=ready.quote=ready.unpaid=false;}
        for(const k of ['cost','quote'])if(r[k]){try{if(n===undefined)throw Error('数量无效');if(String(e.item[k+'Price']??'').trim()==='')throw Error('请补充'+(k==='cost'?'成本':'报价')+'单价');const amount=k==='cost'?E.costAmount(e.item,mode):E.cents(e.item.quotePrice)*n;if(!Number.isSafeInteger(amount))throw Error('金额过大');e[k].textContent=(amount/100).toFixed(2);sums[k]+=amount;}catch(err){e[k].textContent='待补充';error.textContent=e.item.name+'：'+err.message;ready[k]=false;}}
        for(const k of ['firstPay','secondPay'])if(r[k])try{sums[k]+=E.payment(paymentDraft,k,mode,e.item.id);}catch(err){error.textContent=e.item.name+'：付款金额请填写非负金额，最多两位小数';ready[k]=false;}
        if(r.unpaid)try{let value=r.cost&&r.firstPay&&r.secondPay?(E.costAmount(e.item,mode)-E.payment(paymentDraft,'firstPay',mode,e.item.id)-E.payment(paymentDraft,'secondPay',mode,e.item.id))/100:store._permissionFinance?.equipmentUnpaid?.[E.paymentId(mode,e.item.id)];if(value===undefined)throw Error();if(!(r.cost&&r.firstPay&&r.secondPay)){for(const payRow of ['firstPay','secondPay'])if(r[payRow])value-=(E.payment(paymentDraft,payRow,mode,e.item.id)-E.payment(fin,payRow,mode,e.item.id))/100;const previous=fin[cfg.key]?.find(v=>v.id===e.item.id);if(r.cost&&previous)value+=(E.costAmount(e.item,mode)-E.costAmount(previous,mode))/100;}e.unpaid.textContent=value.toFixed(2);sums.unpaid+=Math.round(value*100);}catch(_){e.unpaid.textContent='待核对';ready.unpaid=false;}
      }
      summary.textContent=Object.keys(sums).filter(k=>r[k]).map(k=>(k==='cost'?cfg.label+'成本合计':k==='quote'?cfg.label+'报价合计':payLabels[k]+'合计')+'：'+(ready[k]?'¥'+(sums[k]/100).toFixed(2):'待补充')).join('　　');
    }
    for(const k of ['firstPay','secondPay'])if(r[k]){
      const unassigned=E.paymentMap(fin,k).unassigned||0;
      if(Number(unassigned)){const label=el('label',undefined,'eq-legacy-payment');label.append(el('span','原汇总付款待分配 · '+payLabels[k]+'：'));
        if(payEditable&&r[k==='firstPay'?'firstEdit':'secondEdit']){const input=el('input');input.type='number';input.min='0';input.step='0.01';input.value=String(unassigned);input.setAttribute('aria-label',payLabels[k]+' 待分配历史金额');input.oninput=()=>{setPayment(k,'unassigned',input.value);recalculate();};label.append(input);}else label.append(el('span','¥'+Number(unassigned).toFixed(2)));
        label.append(el('small','这部分保留计入外层付款合计；分配到设备后请扣减，避免重复计算。'));foot.append(label);
      }
    }
    if(editable){const add=el('button','＋ 新增设备');add.type='button';add.onclick=()=>{if(items.length>=500){error.textContent='最多可录入 500 项';return;}items.push({id:'custom-'+(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2)),name:'新增设备',supplier:'',costPrice:0,quotePrice:0,quantity:0});renderRows();fields[fields.length-1].inputs.name.focus();};body.append(add);}
    const actions=el('div',undefined,'eq-actions'),cancel=el('button',canSubmit?'取消':'关闭明细');cancel.type='button';cancel.onclick=closePopup;actions.append(cancel);
    if(canSubmit){const confirm=el('button','确认并回填','eq-primary');confirm.type='button';confirm.onclick=()=>{try{
      if(editable&&!rights(mode).edit)throw Error('设备费用编辑权限已变更，请重新登录后核对');
      for(const row of paymentChanges)if(!rights(mode)[row==='firstPay'?'firstEdit':'secondEdit'])throw Error('设备付款编辑权限已变更，请重新登录后核对');
      if(draft?.id!==store._syncId)throw Error('结算编辑已关闭，请重新打开');
      const next=E.copy(financeFor(STORES[idx]));if(editable)E.apply(next,items,mode);for(const row of paymentChanges)next[E.paymentKeys[row]]=E.copy(paymentDraft[E.paymentKeys[row]]);E.derivePayments(next);if(draft.submitted)STORES[idx]._finance=next;else draft.finance=next;closePopup();refresh(idx);
    }catch(e){error.textContent=e.message;}};actions.append(confirm);}
    foot.append(actions);renderRows();
  }
  function financeValue(idx,row){
    const store=STORES[idx],fin=financeFor(store)||store._finance||{},base=store._finance||{},value=store._permissionFinance?.values?.[row+'.设备费用'];
    const formulas={initProfit:{initQuote:1,initCost:-1},changeProfit:{changeQuote:1,changeCost:-1},finalPay:{initCost:1,changeCost:1,commissionAmount:-1},unpaid:{initCost:1,changeCost:1,commissionAmount:-1,firstPay:-1,secondPay:-1},finalQuote:{initQuote:1,changeQuote:1},finalProfit:{initQuote:1,changeQuote:1,initCost:-1,changeCost:-1,commissionAmount:1}};
    if(value!==undefined&&formulas[row])return value+Object.entries(formulas[row]).reduce((n,[k,sign])=>n+sign*(Number(fin[k]?.设备费用||0)-Number(base[k]?.设备费用||0)),0);
    return fin[row]?.设备费用??value??0;
  }
  function appendSheet(book,stores){for(const mode of ['init','change']){const r=rights(mode);if(!anyView(r)||mode==='change'&&!stores.some(s=>E.active(s._finance,mode)))continue;const s=E.sheet(stores,r.cost,r.quote,mode,r);XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([s.headers,...s.rows]),s.name);}}

  window.EquipmentUI={isEditing:()=>!!draft,beginFinance,financeFor,cancelFinance,prepareSave,buttonHtml,open,appendSheet,financeValue};
})();
