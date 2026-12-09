(function(){
  'use strict';
  const E=EquipmentCore,el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const rights=()=>({cost:PermissionUI.field('finance','initCost.设备费用'),quote:PermissionUI.field('finance','initQuote.设备费用'),edit:PermissionUI.field('finance','initCost.设备费用',true)&&PermissionUI.field('finance','initQuote.设备费用',true)});
  let draft=null,popup=null,change=null;
  function beginFinance(idx,onChange){closePopup();const s=STORES[idx];draft={id:s._syncId,finance:E.copy(s._finance||{})};change=onChange||null;}
  function financeFor(store){return draft?.id===store._syncId?(draft.submitted?store._finance:draft.finance):null;}
  function cancelFinance(){closePopup();draft=null;change=null;}
  function prepareSave(idx){if(draft?.id!==STORES[idx]._syncId)throw Error('编辑门店已变化，请重新打开结算明细');if(!draft.submitted){STORES[idx]._finance=E.copy(draft.finance);draft.submitted=true;}}
  function closePopup(){if(typeof EquipmentImportUI!=='undefined')EquipmentImportUI.close();if(!popup)return;const old=popup;popup=null;old.overlay.remove();old.focus?.focus?.();}
  function buttonHtml(idx,readonly=false){const r=rights();if(!r.cost&&!r.quote)return '';const fin=financeFor(STORES[idx])||STORES[idx]._finance||{};if(!E.active(fin)&&(readonly||!r.edit))return '';return `<button type="button" class="eq-entry" onclick="EquipmentUI.open(${idx},${!!readonly})">${E.active(fin)?(readonly||!r.edit?'查看设备明细':'编辑设备明细'):'录入设备明细'}</button>`;}
  function refresh(idx){
    if(change){change();return;}
    const bd=document.getElementById('financeEditBd');if(!bd)return;
    const x=bd.scrollLeft,y=bd.scrollTop;bd.innerHTML=renderFinanceEditForm(idx);PermissionUI.apply();bd.scrollLeft=x;bd.scrollTop=y;
  }
  async function open(idx,readonly=false){
    const r=rights(),store=STORES[idx];if(!store||!r.cost&&!r.quote)return;
    const fin=financeFor(store)||store._finance||{},editable=!readonly&&r.edit&&draft?.id===store._syncId;
    if(!E.active(fin)&&!editable)return;
    closePopup();const focus=document.activeElement,overlay=el('div',undefined,'eq-overlay'),dialog=el('section',undefined,'eq-dialog');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','设备明细');
    const head=el('header',undefined,'eq-head'),title=el('h2',(store['门店']||store._permissionFinance?.info?.['门店']||'当前门店')+' · 设备明细'),close=el('button','关闭');close.type='button';close.onclick=closePopup;head.append(title,close);
    const body=el('div',undefined,'eq-body'),foot=el('footer',undefined,'eq-foot'),error=el('p','', 'eq-error');error.setAttribute('role','alert');dialog.append(head,body,foot);overlay.append(dialog);document.body.append(overlay);const session={overlay,focus};popup=session;close.focus();
    overlay.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();closePopup();}if(e.key==='Tab'){const nodes=[...dialog.querySelectorAll('button,input')].filter(x=>!x.disabled);if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes[nodes.length-1]?.focus();}else if(!e.shiftKey&&document.activeElement===nodes[nodes.length-1]){e.preventDefault();nodes[0]?.focus();}}};
    let items;
    try{
      if(E.active(fin))items=E.copy(fin[E.key]);else{
        body.textContent='正在读取设备清单…';const resp=await SessionAuth.request('/jd-api/permissions/equipment-template');const data=await resp.json();if(!resp.ok)throw Error(data.message||'读取设备清单失败');items=data.items;
      }
      if(popup!==session)return;
    }catch(e){if(popup===session)body.textContent=e.message;return;}
    body.replaceChildren();body.append(el('p',editable?'填写数量后自动计算，数量为 0 或空白的项目不计费。单价调整只影响当前门店。确认回填后，请在结算页面点击“保存”。':'以下为该门店已保存的设备明细，仅展示你有权查看的金额。','eq-note'));
    if(editable&&!E.active(fin)){const parts=[];if(r.cost)parts.push('初始成本 ¥'+Number(fin.initCost?.设备费用||0).toFixed(2));if(r.quote)parts.push('初始报价 ¥'+Number(fin.initQuote?.设备费用||0).toFixed(2));body.append(el('p','当前设备总额：'+parts.join('，')+'。确认后将替换为本次明细合计。','eq-note'));}
    let importReport=null;
    if(editable){
      const toolbar=el('div',undefined,'eq-import-toolbar'),choose=el('button','导入设备清单 PDF'),input=el('input'),status=el('span','','eq-note'),view=el('button','查看导入结果');
      const dropzone=el('div',undefined,'eq-dropzone'),copy=el('div',undefined,'eq-drop-copy'),dropMessage=el('p','','eq-drop-message');
      dropzone.setAttribute('role','region');dropzone.setAttribute('aria-label','设备清单 PDF 拖放区');dropMessage.setAttribute('role','alert');status.setAttribute('role','status');
      copy.append(el('strong','将设备清单 PDF 拖到这里'),el('span','支持拖入已下载的微信 / 企业微信文件，或点击右侧选择文件。每次 1 份，不超过 20 MB。'));
      choose.type=view.type='button';input.type='file';input.accept='.pdf,application/pdf';input.hidden=true;input.setAttribute('aria-label','设备清单 PDF 文件');view.hidden=true;
      choose.onclick=()=>{input.value='';input.click();};let reading=false,dragDepth=0;
      const importOptions=()=>({items:E.copy(items),storeName:store['门店']||store._permissionFinance?.info?.['门店']||'当前门店',onApply:(next,report)=>{
        if(popup!==session||draft?.id!==store._syncId||!rights().edit)throw Error('结算编辑或权限已变化，请重新打开设备明细');
        items=next;importReport=report;renderRows();status.textContent='已导入 '+report.importedCount+' 个设备，其中新增 '+report.addedCount+' 个。请核对明细后回填保存。';view.hidden=false;
      }});
      async function importFiles(files){
        dropMessage.textContent='';
        if(reading)return;
        if(files.length!==1){dropMessage.textContent=files.length?'每次请只拖入 1 份设备清单 PDF，避免混入其他门店。':'没有收到可读取的文件。请先在微信或企业微信中下载 PDF，再拖入；也可以保存到桌面后拖入或点击选择文件。';return;}
        const file=files[0];
        if(!/\.pdf$/i.test(file.name||'')){dropMessage.textContent='目前只支持 PDF 文件，请拖入设备清单 PDF。';return;}
        if(!file.size){dropMessage.textContent='文件为空或尚未下载完成，请先下载 PDF 后重新拖入。';return;}
        if(file.size>20*1024*1024){dropMessage.textContent='文件超过 20 MB，请使用更小的 PDF。';return;}
        if(popup!==session||draft?.id!==store._syncId||!rights().edit){dropMessage.textContent='结算编辑或权限已变化，请重新打开设备明细。';return;}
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
    for(const t of ['设备名称','供应商信息',...(r.cost?['成本单价（元）']:[]),...(r.quote?['含税报价单价（元）']:[]),'数量',...(r.cost?['初始成本金额（元）']:[]),...(r.quote?['初始报价金额（元）']:[])])tr.append(el('th',t));thead.append(tr);const tbody=el('tbody');table.append(thead,tbody);wrap.append(table);body.append(wrap);
    const summary=el('div',undefined,'eq-summary');foot.append(summary,error);let fields=[];
    function renderRows(){tbody.replaceChildren();fields=[];for(const item of items){
      const row=el('tr');row.dataset.itemId=item.id;const entry={item,inputs:{},cost:null,quote:null};
      for(const key of ['name','supplier',...(r.cost?['costPrice']:[]),...(r.quote?['quotePrice']:[]),'quantity']){
        const td=el('td');if(editable){const input=el('input');input.value=String(item[key]??'');input.dataset.field=key;input.setAttribute('aria-label',item.name+' '+({name:'设备名称',supplier:'供应商',costPrice:'成本单价',quotePrice:'报价单价',quantity:'数量'}[key]));
          if(['costPrice','quotePrice','quantity'].includes(key)){input.type='number';input.min='0';input.step=key==='quantity'?'1':'0.01';input.max=key==='quantity'?'1000000':'100000000';}else input.maxLength=key==='name'?200:300;
          input.oninput=()=>{item[key]=input.value;recalculate();};entry.inputs[key]=input;td.append(input);
        }else td.textContent=['costPrice','quotePrice'].includes(key)?Number(item[key]).toFixed(2):String(item[key]??'');row.append(td);
      }
      for(const k of ['cost','quote'])if(r[k]){entry[k]=el('td','0.00','eq-money');row.append(entry[k]);}fields.push(entry);tbody.append(row);
    }recalculate();}
    function recalculate(){
      error.textContent='';let cost=0,quote=0,valid=true;const ready={cost:true,quote:true};
      for(const e of fields){let n;try{n=E.quantity(e.item.quantity);}catch(err){error.textContent=e.item.name+'：'+err.message;valid=false;ready.cost=ready.quote=false;}
        for(const k of ['cost','quote'])if(r[k]){try{if(n===undefined)throw Error('数量无效');if(String(e.item[k+'Price']??'').trim()==='')throw Error('请补充'+(k==='cost'?'成本':'报价')+'单价');const amount=E.cents(e.item[k+'Price'])*n;if(!Number.isSafeInteger(amount))throw Error('金额过大');e[k].textContent=(amount/100).toFixed(2);if(k==='cost')cost+=amount;else quote+=amount;}catch(err){e[k].textContent='待补充';error.textContent=e.item.name+'：'+err.message;valid=false;ready[k]=false;}}
      }
      summary.textContent=[...(r.cost?['初始成本合计：'+(ready.cost?'¥'+(cost/100).toFixed(2):'待补充')]:[]),...(r.quote?['初始报价合计：'+(ready.quote?'¥'+(quote/100).toFixed(2):'待补充')]:[])].join('　　');return valid;
    }
    if(editable){const add=el('button','＋ 新增设备');add.type='button';add.onclick=()=>{if(items.length>=500){error.textContent='最多可录入 500 项';return;}items.push({id:'custom-'+(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2)),name:'新增设备',supplier:'',costPrice:0,quotePrice:0,quantity:0});renderRows();fields[fields.length-1].inputs.name.focus();};body.append(add);}
    const actions=el('div',undefined,'eq-actions'),cancel=el('button',editable?'取消':'关闭明细');cancel.type='button';cancel.onclick=closePopup;actions.append(cancel);
    if(editable){const confirm=el('button','确认并回填','eq-primary');confirm.type='button';confirm.onclick=()=>{try{
      if(!rights().edit)throw Error('设备费用编辑权限已变更，请重新登录后核对');
      if(draft?.id!==store._syncId)throw Error('结算编辑已关闭，请重新打开');
      const next=E.copy(financeFor(STORES[idx]));E.apply(next,items);if(draft.submitted)STORES[idx]._finance=next;else draft.finance=next;closePopup();refresh(idx);
    }catch(e){error.textContent=e.message;}};actions.append(confirm);}
    foot.append(actions);renderRows();
  }
  function appendSheet(book,stores){const r=rights();if(!r.cost&&!r.quote)return;const s=E.sheet(stores,r.cost,r.quote);XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([s.headers,...s.rows]),s.name);}
  window.EquipmentUI={isEditing:()=>!!draft,beginFinance,financeFor,cancelFinance,prepareSave,buttonHtml,open,appendSheet};
})();
