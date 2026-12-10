(function(){
  'use strict';
  const I=EquipmentImport,el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const scriptBase=new URL('.',document.currentScript?.src||location.href);let active=null,library=null;
  const amount=cents=>cents==null?'—':'¥'+(cents/100).toFixed(2);
  function close(){if(!active)return;const old=active;active=null;old.controller.abort();old.overlay.remove();old.focus?.focus?.();}
  function exportUnmatched(report){const url=URL.createObjectURL(new Blob([I.csv(report)],{type:'text/csv;charset=utf-8'})),a=el('a');a.href=url;a.download='设备清单-未导入项目.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function table(headers,rows){const wrap=el('div',undefined,'eq-import-table-wrap'),t=el('table',undefined,'eq-import-table'),thead=el('thead'),head=el('tr');for(const h of headers)head.append(el('th',h));thead.append(head);const body=el('tbody');for(const row of rows){const tr=el('tr');for(const cell of row){const td=el('td');if(cell?.nodeType)td.append(cell);else td.textContent=String(cell??'');tr.append(td);}body.append(tr);}t.append(thead,body);wrap.append(t);return wrap;}
  function validateFile(file){
    if(!/\.(pdf|xlsx)$/i.test(file?.name||''))throw Error('只支持 PDF 或 Excel（.xlsx）设备清单');
    if(!file.size)throw Error('文件为空或尚未下载完成，请下载后重试');
    const excel=/\.xlsx$/i.test(file.name),limit=excel?50:20;
    if(file.size>limit*1024*1024)throw Error('文件超过 '+limit+' MB，请使用更小的'+(excel?' Excel':' PDF'));
    return excel;
  }
  async function readFile(file,signal,onProgress){
    const excel=validateFile(file);
    if(excel){const bytes=new Uint8Array(await file.arrayBuffer());if(signal.aborted)throw Error('已取消读取');return EquipmentExcel.read(bytes,XLSX);}
    if(!library)library=import(new URL('vendor/pdfjs/pdf.min.mjs',scriptBase).href).catch(()=>{library=null;throw Error('PDF 读取组件加载失败，请刷新页面后重试');});
    const pdfjs=await library;if(signal.aborted)throw Error('已取消读取');pdfjs.GlobalWorkerOptions.workerSrc=new URL('vendor/pdfjs/pdf.worker.min.mjs',scriptBase).href;
    return EquipmentPDF.read(new Uint8Array(await file.arrayBuffer()),pdfjs,{signal,cMapUrl:new URL('vendor/pdfjs/cmaps/',scriptBase).href,onProgress});
  }
  async function open({file,items,storeName,onApply,report:savedReport}){
    close();const focus=document.activeElement,overlay=el('div',undefined,'eq-overlay eq-import-overlay'),dialog=el('section',undefined,'eq-dialog eq-import-dialog'),controller=new AbortController();
    dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label',savedReport?'设备清单导入结果':'设备清单导入预览');
    const head=el('header',undefined,'eq-head'),closeButton=el('button','关闭预览');closeButton.type='button';closeButton.onclick=close;head.append(el('h2',savedReport?'设备清单导入结果':'设备清单导入预览'),closeButton);
    const body=el('div',undefined,'eq-import-body'),foot=el('footer',undefined,'eq-foot'),error=el('p','','eq-error'),actions=el('div',undefined,'eq-actions');error.setAttribute('role','alert');foot.append(error,actions);dialog.append(head,body,foot);overlay.append(dialog);document.body.append(overlay);const session={overlay,controller,focus};active=session;closeButton.focus();
    overlay.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const nodes=[...dialog.querySelectorAll('button,input,select')].filter(n=>!n.disabled);if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0]?.focus();}}};
    const cancel=el('button',savedReport?'返回设备明细':'取消导入');cancel.type='button';cancel.onclick=close;actions.append(cancel);
    const progress=el('p','正在读取清单…','eq-note');progress.setAttribute('role','status');body.append(progress);
    try{
      let report=savedReport;
      if(!report){
        const parsed=await window.EquipmentImportUI.readFile(file,controller.signal,(n,total)=>{progress.textContent='正在读取第 '+n+' / '+total+' 页…';});
        report={...I.match(parsed,items),fileName:file.name};
      }
      if(active!==session)return;
      if(savedReport)report={...I.match(savedReport,items),fileName:savedReport.fileName};
      const excel=report.sourceKind==='xlsx',place=r=>r.sheet?r.sheet+' · 第 '+r.row+' 行':'第 '+r.page+' 页';
      const prices={},selected=new Set();let updateApply=()=>{};
      body.replaceChildren();
      body.append(el('p','文件：'+report.fileName+'　｜　当前门店：'+storeName,'eq-note'));
      body.append(el('p','识别 '+report.rows.length+' 项；可匹配 '+report.matched.length+' 项 → '+report.targetCount+' 个设备；未导入 '+report.unmatched.length+' 项；价格差异 '+report.differences.length+' 项。','eq-import-summary'));
      body.append(el('p','数量直接采用清单数量，不需要选择。价格不同的项目请选择报价；新设备勾选“导入”即可。收银系统每 1 套对应收银机 1 台、收银配件 1 套。','eq-note'));
      if(excel)body.append(el('p','仅导入筛选后可见且 G 列数量大于 0 的项目。成本采用 N 列成本合计，已识别有效成本：'+amount(report.costSumCents)+'（含尚未勾选的新设备）。','eq-note'));
      if(report.totalCents!==null)body.append(el('p','文件合计：'+amount(report.totalCents)+'。此金额包含未导入项目，不直接回填设备总额。','eq-note'));
      for(const warning of report.warnings)body.append(el('p',warning,'eq-import-warning'));
      if(report.fullList)body.append(el('p','本次按整店完整清单导入：确认后，未导入的原设备数量将清零。'+(report.retained.length?'涉及：'+report.retained.map(t=>t.name+' × '+t.quantity).join('、')+'。':'')+'数量不明确或成本缺失的项目，请在下方核对。','eq-import-warning'));
      else if(report.retained.length)body.append(el('p','以下设备未匹配到，保留已有数量：'+report.retained.map(t=>t.name+' × '+t.quantity).join('、'),'eq-import-warning'));
      const normalizeStore=s=>I.nameKey(s).replace(/[()（）]/g,'');const source=normalizeStore(report.documentName),target=normalizeStore(storeName);let acknowledged=null;
      if(source&&target&&!target.includes(source)&&!source.includes(target)){
        const label=el('label',undefined,'eq-import-warning eq-import-confirm-store');acknowledged=el('input');acknowledged.type='checkbox';acknowledged.setAttribute('aria-label','确认导入到当前门店');label.append(acknowledged,el('span','清单标题为“'+report.documentName+'”，与当前门店不同。我已核对，确认导入到当前门店。'));body.append(label);
      }
      body.append(el('h3','已匹配项目（'+report.matched.length+' 项）'));
      body.append(table(['清单设备 / 位置','导入数量',...(excel?['N 列成本合计']:[]),'清单含税合计','现有报价合计','价格确认'],report.matched.map(r=>{
        let control='价格一致';
        if(r.priceDifference){
          control=el('div',undefined,'eq-price-choice');const label=el('span','价格不同，请选择：'),select=el('select');select.setAttribute('aria-label',r.name+' 报价选择');
          const current=r.targets.reduce((n,t)=>n+EquipmentCore.cents(t.quotePrice),0),unit=I.sourceUnit(r);
          for(const [value,text,disabled] of [['current','保留现有价格 '+amount(current)+(r.targets.length>1?' / 套':' / 件'),false],['file','采用清单价格 '+amount(unit)+(r.targets.length>1?' / 套':' / 件'),unit===null]]){const option=el('option',text);option.value=value;option.disabled=disabled;select.append(option);}
          prices[r.index]='current';select.onchange=()=>prices[r.index]=select.value;control.append(label,select);
          if(r.targets.length>1)control.append(el('small','采用清单整套价时，按现有两项报价比例分配，合计保持一致。'));
        }else if(r.amountCents===null)control='清单未提供报价，保留现有价格';else if(r.targets.length>1)control='收银系统已拆分，价格一致';
        return [r.name+' / '+place(r),r.targets.map(t=>t.name+' × '+r.quantity).join('；'),...(excel?[amount(r.costTotalCents)]:[]),amount(r.amountCents),amount(r.quoteCents),control];
      })));
      body.append(el('h3','未导入项目（'+report.unmatched.length+' 项）'));
      body.append(el('p','需要的设备勾选“导入”。清单未提供的供应商或单价会留空，可在原设备明细中补充。','eq-note'));
      if(report.unmatched.length){
        body.append(table(['清单设备 / 位置','清单数量',...(excel?['N 列成本合计']:[]),'含税合计','采购类型','是否导入'],report.unmatched.map(r=>{
          const choice=el('div',undefined,'eq-extra-choice');
          if(I.canSelect(r,items)){const label=el('label'),checkbox=el('input');checkbox.type='checkbox';checkbox.setAttribute('aria-label',r.name+' 是否导入');checkbox.onchange=()=>{if(checkbox.checked)selected.add(r.index);else selected.delete(r.index);updateApply();};label.append(checkbox,el('span','导入'));choice.append(label);if(r.costMissing)choice.append(el('small','成本待补充'));}
          else choice.append(el('span',r.quantity===null?'清单数量不明确，暂不能自动导入':r.reason||'请在设备明细中核对'));
          return [r.name+' / '+place(r),r.quantityText||'空白',...(excel?[amount(r.costTotalCents)]:[]),amount(r.amountCents),r.purchase,choice];
        })));
        const download=el('button','导出未导入项目');download.type='button';download.onclick=()=>exportUnmatched(report);actions.prepend(download);
      }
      const apply=el('button','确认导入','eq-primary');apply.type='button';updateApply=()=>{apply.disabled=(!report.matched.length&&!selected.size)||!!acknowledged&&!acknowledged.checked;};updateApply();if(acknowledged)acknowledged.onchange=updateApply;
      apply.onclick=()=>{try{
        if(apply.disabled)return;
        const result=I.applySelection(items,report,prices,[...selected],()=> 'import-'+(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2)));
        onApply(result.items,{...report,addedCount:result.added,importedCount:report.targetCount+result.added+result.updated});close();
      }catch(e){error.textContent=e.message;}};actions.append(apply);
    }catch(e){if(active===session){body.replaceChildren(el('p',e.message,'eq-error'));}}
  }
  window.EquipmentImportUI={open,close,readFile,validateFile};
})();
