(function(){
 'use strict';
 let state=null,generation=0,timer=null;
 const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
 function button(text,fn){const node=el('button',text);node.type='button';node.className='cl-button';node.onclick=fn;return node;}
 async function api(route,body){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
  try{const response=await (window.SessionAuth?.request||fetch)('/jd-api/construction-links'+route,{method:body?'POST':'GET',cache:'no-store',signal:controller.signal,headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},...(body?{body:JSON.stringify(body)}:{})});
   const result=await response.json();if(!response.ok||!result.success){const error=Error(result.message||'合同关联请求失败');error.status=response.status;throw error;}return result;
  }finally{clearTimeout(timeout);}
 }
 function showError(message){if(state?.error){state.error.textContent=message;state.error.hidden=!message;}}
 function fillContractFields(){
  const s=state;if(!s)return;
  for(const [key,value,source] of [['姓名',s.contract?.customer||'','客户姓名'],['签约日期',s.contract?.signDate||'','客户签约日期']]){
   const item=[...document.querySelectorAll('#basicFieldsContainer .basic-field-item')].find(node=>node.dataset.fieldKey===key);if(!item)continue;
   let input=item.querySelector('input[id]');
   if(!input){const label=item.querySelector('.basic-field-label');item.replaceChildren(label);input=el('input');input.id='bf_'+item.dataset.fieldId;input.type='text';input.style.cssText='width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #d0d0d0;border-radius:6px;font-size:14px;';item.append(input);}
   input.value=value;input.readOnly=true;input.dataset.contractDerived='1';input.style.background='#f5f7fa';input.placeholder=s.contract?'所选合同未填写'+source:'选择合同后自动带入'+source;
   let hint=item.querySelector('.cl-source-note');if(!hint){hint=el('small');hint.className='cl-source-note';hint.style.cssText='display:block;margin-top:5px;color:#64748b;font-size:12px;';item.append(hint);}
   hint.textContent=s.contract?(value?'来自签约信息明细的'+source+'，随所选合同自动关联':'所选合同的'+source+'为空，请在签约信息明细中补充'):'选择合同后自动带入，无需手动填写';
  }
 }
 function showSelection(){
  const s=state;if(!s)return;
  s.selected.replaceChildren();s.targets.replaceChildren();
  if(!s.contract){s.selected.textContent=s.original._contractLink?'正在读取关联合同…':s.original._syncId?'历史门店尚未关联。选择合同后建立关联；未选择时保留历史记录。':'请选择已保存的合同';return;}
  fillContractFields();
  s.selected.append(el('strong','合同：'+s.contract.number),el('span','客户姓名：'+(s.contract.customer||'未填写')),el('span','客户签约日期：'+(s.contract.signDate||'未填写')));
  if(s.original._contractLink){
   s.targets.append(el('div','已关联门店明细：'+(s.currentRow?.name||'门店名称待填写')+' · 序号 '+(s.currentRow?.sequence||'待手动填写')));
   s.targets.append(el('small','更换合同后，只更新这条明细的合同编号和客户姓名，其余信息保留。'));
   return;
  }
  function option(text,target,disabled=false){const label=el('label'),input=el('input');input.type='radio';input.name='construction-row-target';input.disabled=disabled;input.checked=!!s.target&&target.kind===s.target.kind&&(target.kind==='new'||target.id===s.target.id);input.onchange=()=>{s.target=target;showError('');};label.append(input,el('span',text));s.targets.append(label);}
  option('新建一条门店信息明细（带入门店名称、合同编号、客户姓名，序号手动填写）',{kind:'new'});
  for(const row of s.rows)option('关联已有：'+(row.name||'门店名称待填写')+' · 序号 '+(row.sequence||'待填写')+(row.linked?'（已关联其他筹建门店）':''),{kind:'existing',id:row.id,version:row.version},row.linked);
  if(s.rows.some(r=>!r.linked))s.targets.append(el('small','这个合同已有门店明细，请选择关联已有记录或新建。'));
  else s.targets.append(el('small','保存门店后生成明细，带入门店名称、合同编号和客户姓名，序号不自动生成。'));
 }
 async function choose(contract){
  const s=state,stamp=generation,selection=++s.selectionSerial;++s.searchSerial;s.loading=true;showError('');
  try{const result=await api('/contracts/'+encodeURIComponent(contract.id)+'/stores');if(state!==s||stamp!==generation||selection!==s.selectionSerial)return;s.contract=result.contract;s.rows=result.rows;s.target=s.rows.some(r=>!r.linked)?null:{kind:'new'};s.query.value='';s.results.replaceChildren();showSelection();}
  catch(e){if(state===s&&selection===s.selectionSerial)showError(e.message);}
  finally{if(state===s&&selection===s.selectionSerial)s.loading=false;}
 }
 function mount(store){
  const root=document.getElementById('seContractLink');if(!root)return;
  generation++;clearTimeout(timer);
  if(window.PermissionUI&&!PermissionUI.can('construction','link')){state=null;root.textContent='当前账号未开通合同关联修改权限，原关联会保留。';return;}
  const s=state={root,original:JSON.parse(JSON.stringify(store)),storeId:store._syncId||syncUUID(),contract:null,rows:[],target:null,pending:null,loading:false,currentRow:null,searchSerial:0,selectionSerial:0};
  root.innerHTML=`<style>
    #seContractLink{padding:12px;border:1px solid #b7d7ff;border-radius:8px;background:#f7fbff;}
    #seContractLink .cl-search{width:100%;box-sizing:border-box;padding:10px;border:1px solid #bacce1;border-radius:6px;font-size:14px;background:#fff;}
    #seContractLink .cl-results{display:flex;flex-direction:column;max-height:220px;overflow:auto;gap:6px;margin-top:8px;}
    #seContractLink .cl-button{text-align:left;padding:9px 10px;border:1px solid #d3e3f4;border-radius:5px;background:#fff;color:#245785;cursor:pointer;font-size:13px;}
    #seContractLink .cl-selected{display:flex;flex-direction:column;gap:5px;font-size:13px;color:#345c84;margin:10px 0;}
    #seContractLink .cl-targets{display:flex;flex-direction:column;gap:9px;font-size:13px;line-height:1.6;}
    #seContractLink .cl-targets label{display:flex;align-items:flex-start;gap:7px;cursor:pointer;}
    #seContractLink .cl-targets input{margin-top:4px;flex-shrink:0;}
    #seContractLink small{display:block;color:#64748b;font-size:12px;}
    #seContractLink .cl-error{background:#fff1f0;color:#a8071a;padding:9px;border-radius:5px;margin-top:9px;font-size:13px;}
  </style>`;
  s.query=el('input');s.query.type='search';s.query.className='cl-search';s.query.placeholder='搜索合同编号或客户姓名';s.query.setAttribute('aria-label','搜索筹建门店合同');
  s.results=el('div');s.results.className='cl-results';s.results.setAttribute('aria-live','polite');
  s.selected=el('div');s.selected.className='cl-selected';
  s.targets=el('div');s.targets.className='cl-targets';s.targets.setAttribute('role','group');s.targets.setAttribute('aria-label','门店明细关联方式');
  s.error=el('div');s.error.className='cl-error';s.error.setAttribute('role','alert');s.error.hidden=true;
  root.append(s.query,s.results,s.selected,s.targets,s.error);
  s.query.oninput=()=>{
   clearTimeout(timer);const searchSerial=++s.searchSerial,q=s.query.value.trim();s.results.replaceChildren();if(!q)return;
   timer=setTimeout(async()=>{try{const result=await api('/contracts?q='+encodeURIComponent(q));if(state!==s||searchSerial!==s.searchSerial)return;
    s.results.replaceChildren();for(const contract of result.items)s.results.append(button(contract.number+' · '+(contract.customer||'客户姓名未填写'),()=>choose(contract)));
    if(!result.items.length)s.results.textContent='未找到合同，请先在签约信息明细中保存合同';else if(result.more)s.results.append(el('small','匹配较多，请输入更完整的合同编号或姓名'));
   }catch(e){if(state===s&&searchSerial===s.searchSerial)showError(e.message);}},250);
  };
  showSelection();
  if(!store._syncId)fillContractFields();
  if(store._contractLink){
   async function loadCurrent(){s.loading=true;s.query.disabled=true;showError('');try{const result=await api('/stores/'+encodeURIComponent(store._syncId));if(state!==s)return;if(!result.link)throw Error('关联已被解除，请关闭后重新打开核对');s.contract=result.contract;s.currentRow=result.row;showSelection();s.query.disabled=false;}
    catch(e){if(state===s){showError(e.message);s.results.replaceChildren(button('重新读取关联合同',loadCurrent));}}finally{if(state===s)s.loading=false;}}
   loadCurrent();
  }else if(store['合同编号'])s.selected.append(el('small','历史填写的合同编号：'+store['合同编号']));
 }
 function freeze(locked){
  if(!state)return;for(const input of document.querySelectorAll('#storeEditorBd input,#storeEditorBd select,#storeEditorBd button')){
   if(input.id==='saveStoreBtn')continue;
   if(locked){if(input.dataset.clWasDisabled===undefined)input.dataset.clWasDisabled=input.disabled?'1':'0';input.disabled=true;}else if(input.dataset.clWasDisabled!==undefined){input.disabled=input.dataset.clWasDisabled==='1';delete input.dataset.clWasDisabled;}
  }
 }
 async function save(values){
  const s=state;if(!s)throw Error('合同选择框尚未加载，请关闭后重试');
  try{
   if(s.loading)throw Error('正在读取合同信息，请稍后再保存');
   if(!s.contract)throw Error('请先搜索并选择合同');
   if(!s.contract.customer.trim())throw Error('所选合同尚未填写客户姓名，请先在签约信息明细中补齐');
   if(!s.original._contractLink&&!s.target)throw Error('请选择关联已有门店明细或新建一条明细');
   if(!s.pending){
    if(!_syncBase)throw Error('门店资料尚未加载，请稍后重试');
    const base=SyncCore.clone(_syncBase),local=SyncCore.clone(base),isNew=!s.original._syncId;
    if(isNew)local.stores.push({...values,_syncId:s.storeId,_finance:{}});
    else{const row=local.stores.find(r=>r._syncId===s.storeId);if(!row)throw Error('门店已不存在，请刷新核对');Object.assign(row,values);}
    s.pending={mode:isNew?'create':'edit',requestId:syncUUID(),storeId:s.storeId,baseRevision:base._sync.revision,changes:SyncCore.diff(base,local).filter(op=>op.section==='stores'&&op.id===s.storeId),contractId:s.contract.id,contractVersion:s.contract.version,target:s.target,expectedLink:s.original._contractLink||null};
   }
   ++s.searchSerial;freeze(true);showError('');const result=await saveLinkedConstructionRequest(s.pending,body=>api('/save',body));
   if(result.linkResult?.created)window.IndependentUI?.revealGeneratedStore(result.linkResult.rowId);
   s.pending=null;freeze(false);return {...result,storeId:s.storeId};
  }catch(e){
   if([400,401,403,404,409,422].includes(e.status)){s.pending=null;freeze(false);}
   if(s.pending){freeze(true);showError(e.message+'。保存结果待确认，请再次点击“保存门店”重试确认；系统不会重复新增明细。');}
   else showError(e.message);
   e.syncHandled=true;throw e;
  }
 }
 window.ConstructionLinksUI={mount,save,hasSelection:()=>!!state?.contract,
  canClose:()=>{if(state?.pending){showError('保存结果尚未确认，请先点击“保存门店”重试确认后再关闭。');return false;}return true;},
  close:()=>{generation++;clearTimeout(timer);state=null;}
 };
})();
