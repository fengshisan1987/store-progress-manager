/* Local test integration. Requires SyncCore and the application's existing globals. */
let _syncBase=null,_syncQueue=Promise.resolve(),_syncPending=null,_syncConflict=null;
let _syncEpoch=0,_syncBusy=0,_syncPollBusy=false,_syncTimer=null,_syncFailure=false;
let _syncOwner=null;
let _syncRetryScope=null;
const SYNC_INTERVAL=5000;
function syncUUID(){if(crypto.randomUUID)return crypto.randomUUID();const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
const _syncEditors=['storeEditorPanel','nodeEditorPanel','basicFieldSettingsPanel','maintenanceEditorPanel','financeEditPanel','detailPanel'];
function syncSnapshot() {
  const d={stores:STORES,basicFields:BASIC_FIELDS,storePhases:PHASES,suppliers:SUPPLIERS,maintenanceRecords:MAINTENANCE_RECORDS};
  SyncCore.normalize(d,()=>syncUUID());return SyncCore.clone(d);
}
function syncDirty(){return !!_syncBase&&SyncCore.diff(_syncBase,syncSnapshot()).length>0;}
function syncEditing(includeFocus=true){return !!window.EquipmentUI?.isEditing()||_syncEditors.some(id=>document.getElementById(id)?.classList.contains('open'))||['datePickerOverlay','stopWorkOverlay'].some(id=>document.getElementById(id)?.classList.contains('show'))||!!document.getElementById('acceptanceConfirmDialog')||!!document.getElementById('materialPlanDialog')||!!document.getElementById('supplierModalOverlay')||!!document.getElementById('syncConflictDialog')||includeFocus&&['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);}
let _syncStatusTimer=null;
function syncStatus(message,error=false,persistent=false) {
  if(_syncStatusTimer!==null){clearTimeout(_syncStatusTimer);_syncStatusTimer=null;}
  let bar=document.getElementById('syncStatusBar');
  if(!bar){bar=document.createElement('div');bar.id='syncStatusBar';bar.style.cssText='position:fixed;bottom:28px;right:12px;max-width:min(440px,calc(100vw - 24px));box-sizing:border-box;flex-wrap:wrap;z-index:2147483645;padding:9px 12px;border-radius:6px;background:#e6f4ff;color:#16365d;font-size:13px;display:flex;gap:12px;align-items:center';document.body.appendChild(bar);}
  bar.style.display='flex';bar.style.pointerEvents=error?'auto':'none';
  bar.setAttribute('role',error?'alert':'status');
  bar.replaceChildren();bar.style.background=error?'#fff1f0':'#e6f4ff';
  const text=document.createElement('span');text.textContent=message;bar.appendChild(text);
  if(error){const button=document.createElement('button');button.textContent=_syncConflict?'核对冲突':'重试保存';button.onclick=()=>_syncConflict?showSyncConflict():saveStoresToServer(_syncRetryScope).catch(()=>{});bar.appendChild(button);}
  if(!error&&!persistent)_syncStatusTimer=setTimeout(()=>{bar.style.display='none';_syncStatusTimer=null;},3000);
}
function syncKeepDraft(owner){try {
  // A failed initial load must not replace an existing recoverable draft.
  if(!_syncBase)return false;
  const local=syncSnapshot();
  if(!_syncPending&&!SyncCore.diff(_syncBase,local).length){sessionStorage.removeItem('jd-sync-draft');return false;}
  owner=owner||_syncOwner||JSON.parse(localStorage.getItem('auth_current_user')||'null');
  sessionStorage.setItem('jd-sync-draft',JSON.stringify({owner:owner?.username,permissionRevision:owner?.permissionRevision,base:_syncBase,local,pending:_syncPending,scope:_syncRetryScope}));
  return true;
}catch(e){syncStatus('草稿未能写入浏览器缓存，请保持页面打开。',true);return false;}}
function syncChangesAlreadySaved(remote,changes){
  const merged=SyncCore.apply(remote,changes);
  return !merged.conflicts.length&&!SyncCore.diff(remote,merged.data).length;
}
function syncReviewDraft(draft,remote){
  // Keep an uncertain request (including its original requestId) until it can
  // be retried. A response may have been lost after the server wrote it.
  if(draft.pending&&syncChangesAlreadySaved(remote,draft.pending.body.changes)){
    draft={...draft,base:{...draft.pending.snapshot,_sync:SyncCore.clone(remote._sync)},pending:null};
  }
  const changes=SyncCore.diff(draft.base,draft.local);
  if(!draft.pending&&syncChangesAlreadySaved(remote,changes))return null;
  return {draft,changes:changes.length?changes:draft.pending.body.changes};
}
function syncDraftPrompt(review){
  const {draft,changes}=review;
  const names={stores:'门店记录',suppliers:'供应商',maintenanceRecords:'维保记录',basicFields:'基本信息字段设置',storePhases:'筹建节点设置',_finance:'工程结算',initQuote:'初始报价金额',initCost:'初始成本金额',changeQuote:'增减项报价金额',changeCost:'增减项成本金额',commissionAmount:'佣金金额',firstPay:'首次结算支付金额',secondPay:'后续结算支付金额',_suppliers:'供应商选择',_remarks:'金额备注',_equipmentItems:'设备明细',_equipmentChanges:'设备增减项明细',_equipmentFirstPay:'设备首次付款',_equipmentSecondPay:'设备后续付款',_contractLink:'合同关联',name:'名称',storeName:'门店',storeArea:'区域',content:'内容',extraCost:'额外费用',contactPhone:'联系电话'};
  const short=value=>String(value).replace(/\s+/g,' ').slice(0,60);
  const lines=changes.slice(0,8).map(op=>{
    if(op.kind==='setting')return '• '+names[op.section]+'：已调整';
    const row=draft.local[op.section]?.find(r=>r._syncId===op.id)||draft.base[op.section]?.find(r=>r._syncId===op.id);
    const label=short(row?.['门店']||row?.storeName||row?.name||names[op.section]);
    if(op.kind!=='set')return '• '+label+'：'+(op.kind==='add'?'新增记录':'删除记录');
    const field=op.path.map(k=>names[k]||k).join(' / '),after=op.after;
    const value=!after.exists?'已清空':after.value===null||after.value===''?'未填写':typeof after.value==='object'?'内容已调整':short(after.value);
    return '• '+label+'：'+short(field)+' → '+value;
  });
  return '检测到尚未保存或尚未确认保存结果的草稿，共 '+changes.length+' 处：\n\n'+lines.join('\n')+(changes.length>8?'\n…另有 '+(changes.length-8)+' 处，恢复后可核对。':'')+'\n\n确定：恢复草稿，核对后仍需保存。\n取消：放弃本地草稿，使用线上已保存的数据。\n如与他人修改冲突，保存时会再次提示核对。';
}
function syncInstall(data,render=false) {
  STORES=SyncCore.clone(data.stores);BASIC_FIELDS=SyncCore.clone(data.basicFields);PHASES=SyncCore.clone(data.storePhases);
  SUPPLIERS=SyncCore.clone(data.suppliers);MAINTENANCE_RECORDS=SyncCore.clone(data.maintenanceRecords);
  ALL_STEPS=[].concat.apply([],PHASES.map(p=>p.steps.map(s=>({step:s.name,phase:p,requireDate:s.requireDate}))));
  _syncBase=SyncCore.clone(data);
  for(const [key,value] of [['storeData',STORES],['basicFields',BASIC_FIELDS],['storePhases',PHASES],['storeSuppliers',SUPPLIERS],['maintenanceRecords',MAINTENANCE_RECORDS]])localStorage.setItem(key,JSON.stringify(value));
  if(render){for(const fn of ['render','renderOverview','renderDetail','updateStats','renderMaintenanceList','renderSupplierList','renderFinanceStoreList']){try{if(typeof window[fn]==='function')window[fn]();}catch(e){console.error('刷新显示失败',fn,e);}}}
}
async function syncFetch(url,options={}) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{return await (window.SessionAuth?.request||fetch)(url,{...options,cache:'no-store',signal:controller.signal});}finally{clearTimeout(timer);}
}
async function loadStoresFromServer() {
  try {
    const r=await syncFetch(`${API_BASE}/data`);if(!r.ok)throw Error('无法加载服务器数据');
    const d=await r.json();if(d._sync?.protocol!==2)throw Error('服务版本不匹配，请刷新或联系维护人员');
    syncInstall(d);dataLoaded=true;_syncOwner=JSON.parse(localStorage.getItem('auth_current_user')||'null');
    const saved=sessionStorage.getItem('jd-sync-draft');let review=null,unreadable=false;
    if(saved){
      try{
        const draft=JSON.parse(saved),owner=_syncOwner;
        if(draft.owner&&draft.owner!==owner?.username||draft.permissionRevision&&draft.permissionRevision!==owner?.permissionRevision){sessionStorage.setItem('jd-sync-draft-archived',saved);}
        else review=syncReviewDraft(draft,d);
      }catch(e){
        // Older versions could cache a null baseline during an initial-load
        // failure. Preserve the original instead of blocking every refresh.
        sessionStorage.setItem('jd-sync-draft-archived-'+Date.now(),saved);unreadable=true;
      }
    }
    if(review&&confirm(syncDraftPrompt(review))){
      const draft=review.draft;SyncCore.normalize(draft.local,()=>syncUUID());
      syncInstall(draft.local);_syncBase=draft.base;_syncPending=draft.pending||null;_syncRetryScope=draft.scope||null;_syncFailure=true;syncStatus('已恢复草稿，请核对后保存。',true);
      syncKeepDraft();
    } else {_syncPending=null;_syncConflict=null;_syncRetryScope=null;_syncFailure=false;sessionStorage.removeItem('jd-sync-draft');syncStatus(unreadable?'旧草稿无法读取，已保留本地副本；当前显示线上已保存的数据。':'数据已加载，多人编辑保护已启用',false,unreadable);}
    return true;
  } catch(e){_syncFailure=true;syncStatus('加载失败：'+e.message+'。为防止覆盖，暂时不能保存。',true);return false;}
}
async function syncSendPending() {
  const pending=_syncPending;
  const r=await syncFetch(`${API_BASE}/data`,{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:JSON.stringify(pending.body)});
  const result=await r.json();
  if(!r.ok||!result.success){
    if(r.status===409){_syncConflict={remote:result.data,conflicts:result.conflicts||[],scope:pending.scope||null};_syncPending=null;}
    const error=Error(result.message||'服务器未确认保存成功');error.status=r.status;throw error;
  }
  // Keep current array order and later local edits intact. Remote changes are installed by a safe poll.
  _syncBase=SyncCore.clone(pending.snapshot);_syncBase._sync=result.data._sync;_syncPending=null;
}
function syncSelectChanges(changes,scope){return scope?changes.filter(op=>op.section==='stores'&&op.kind==='set'&&op.id===scope.id&&op.path.length===1&&scope.fields.includes(op.path[0])):changes;}
// Copy only the confirmed node fields; unrelated drafts keep their original baseline.
function syncCopyScope(target,source,scope){
  const to=target.stores.find(s=>s._syncId===scope.id),from=source.stores.find(s=>s._syncId===scope.id);
  if(!to||!from)throw Error('此门店已被删除，请保留草稿并重新核对');
  for(const field of scope.fields){if(Object.prototype.hasOwnProperty.call(from,field))to[field]=SyncCore.clone(from[field]);else delete to[field];}
  if(source._sync)target._sync=SyncCore.clone(source._sync);
  return target;
}
function saveConstructionNode(storeIdx,fields){
  const row=STORES[storeIdx];if(!row?._syncId)return Promise.reject(Error('门店尚未加载，请稍后重试'));
  if(!_syncBase?.stores.some(store=>store._syncId===row._syncId))return Promise.reject(Error('请先保存门店记录，再修改节点'));
  return saveStoresToServer({id:row._syncId,fields:[...new Set(fields)]});
}
function saveStoresToServer(scope=null) {
  _syncEpoch++;_syncBusy++;
  const task=_syncQueue.catch(()=>{}).then(async()=>{
    try {
      if(!_syncBase)throw Error('数据尚未加载，请刷新后再编辑');
      if(_syncConflict)throw Error('请先核对保存冲突');
      _syncRetryScope=scope;
      syncStatus('正在保存，请稍候…',false,true);
      if(_syncPending){
        const previous=_syncPending;
        try{await syncSendPending();}catch(e){
          // A 403 confirms that this request wrote nothing. Keep its local inputs,
          // but do not let a rejected finance draft block a separate node save.
          if(!scope||e.status!==403||!previous.body.changes.some(op=>op.section==='stores'&&op.kind==='set'&&op.path[0]==='_finance'))throw e;
          _syncPending=null;
        }
      }
      const local=syncSnapshot(),changes=syncSelectChanges(SyncCore.diff(_syncBase,local),scope);
      const snapshot=scope&&changes.length?syncCopyScope(SyncCore.clone(_syncBase),local,scope):local;
      if(changes.length){_syncPending={snapshot,scope,body:{protocol:2,requestId:syncUUID(),baseRevision:_syncBase._sync.revision,changes,...(!scope&&window.permissionWriteIntent?{intent:window.permissionWriteIntent}:{})}};syncKeepDraft();await syncSendPending();}
      _syncFailure=false;
      if(syncDirty())syncKeepDraft();else sessionStorage.removeItem('jd-sync-draft');
      syncStatus(syncDirty()?(scope?'当前节点已保存；其他未保存内容仍保留在草稿中':'已保存提交内容，仍有后续修改未保存'):'服务器已确认保存成功',false,syncDirty());
      return true;
    } catch(e){_syncFailure=true;e.syncHandled=true;syncKeepDraft();syncStatus(e.message+'；你的修改已保留。',true);if(_syncConflict)showSyncConflict();throw e;}
    finally{_syncBusy--;_syncEpoch++;}
  });
  _syncQueue=task;return task;
}
async function saveStores(){return await saveStoresToServer();}
// Settings stay in their own draft until the server acknowledges this section.
// No store records or other settings are included in this request.
function saveBasicFieldsDraft(fields, expected, attempt) {
  const next=SyncCore.clone(fields), before=SyncCore.clone(expected);
  _syncEpoch++;_syncBusy++;
  const task=_syncQueue.catch(()=>{}).then(async()=>{
    try {
      if(!_syncBase)throw Error('数据尚未加载，请稍后重试');
      if(_syncPending||_syncConflict||_syncFailure)throw Error('请先处理页面上其他尚未完成的保存');
      if(!SyncCore.equal(BASIC_FIELDS,before)||!SyncCore.equal(_syncBase.basicFields,before))throw Error('字段配置已变化，请先导出草稿，再重新打开基本信息设置核对');
      if(attempt.body&&!SyncCore.equal(attempt.body.changes[0].after,next))throw Error('上次保存结果尚未确认，请先重试原设置');
      if(!attempt.body&&SyncCore.equal(before,next))return true;
      if(!attempt.body)attempt.body={protocol:2,requestId:syncUUID(),baseRevision:_syncBase._sync.revision,changes:[{kind:'setting',section:'basicFields',before,after:next}]};
      const r=await syncFetch(`${API_BASE}/data`,{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:JSON.stringify(attempt.body)});
      const result=await r.json();
      if(!r.ok||!result.success){
        if(r.status===409){delete attempt.body;throw Error('其他人已修改字段配置，请先导出草稿，关闭设置并等待同步后重新核对');}
        throw Error(result.message||'服务器未确认保存结果');
      }
      if(result.data?._sync?.protocol!==2||!Array.isArray(result.data.basicFields))throw Error('服务器返回的配置确认无效');
      // A replay may include a newer configuration saved after our first request.
      BASIC_FIELDS=SyncCore.clone(result.data.basicFields);
      _syncBase.basicFields=SyncCore.clone(result.data.basicFields);
      _syncBase._sync=SyncCore.clone(result.data._sync);
      delete attempt.body;
      try{localStorage.setItem('basicFields',JSON.stringify(BASIC_FIELDS));}catch(e){/* Server remains the source of truth. */}
      if(syncDirty())syncKeepDraft();else sessionStorage.removeItem('jd-sync-draft');
      return true;
    } finally {_syncBusy--;_syncEpoch++;}
  });
  _syncQueue=task;return task;
}
async function syncFromServer(){
  if(!_syncBase||_syncBusy||_syncFailure||_syncPollBusy||syncEditing()||syncDirty())return;
  const epoch=_syncEpoch;_syncPollBusy=true;
  try{
    const r=await syncFetch(`${API_BASE}/data`);if(!r.ok)return;const d=await r.json();
    if(epoch!==_syncEpoch||_syncBusy||_syncFailure||syncEditing()||syncDirty())return;
    if(d._sync?.protocol===2&&d._sync.revision!==_syncBase._sync.revision){syncInstall(d,true);syncStatus('已同步其他人的更新');}
    // Same revision can still contain merged remote fields absent from our save baseline.
    else if(d._sync?.protocol===2&&!SyncCore.equal({...d,_sync:null},{..._syncBase,_sync:null}))syncInstall(d,true);
  }catch(e){/* Keep current data; a later poll retries. */}finally{_syncPollBusy=false;}
}
function startSyncPolling(){stopSyncPolling();_syncTimer=setInterval(syncFromServer,SYNC_INTERVAL);}
function stopSyncPolling(){if(_syncTimer)clearInterval(_syncTimer);_syncTimer=null;}
function syncDisplayValue(value){if(value&&typeof value.exists==='boolean')value=value.exists?value.value:'（未填写）';return typeof value==='string'?value:JSON.stringify(value,null,2);}
function showSyncConflict(){
  if(!_syncConflict||document.getElementById('syncConflictDialog'))return;
  const scope=_syncConflict.scope,local=syncSnapshot(),ops=syncSelectChanges(SyncCore.diff(_syncBase,local),scope),remote=_syncConflict.remote;
  if(!remote){syncStatus('无法获得冲突详情，请保留草稿并稍后重试。',true);return;}
  const conflict=SyncCore.apply(remote,ops).conflicts;
  const overlay=document.createElement('div');overlay.id='syncConflictDialog';overlay.style.cssText='position:fixed;inset:0;background:#0007;z-index:2147483646;display:flex;align-items:center;justify-content:center';
  const panel=document.createElement('div');panel.style.cssText='background:white;padding:24px;border-radius:12px;max-width:850px;width:90%;max-height:85vh;overflow:auto;color:#222';overlay.appendChild(panel);
  const title=document.createElement('h2');title.textContent='内容发生冲突，请核对';panel.appendChild(title);
  const info=document.createElement('p');info.textContent='本次修改尚未保存。请选择冲突项的处理方式；其他修改会保留。处理后重新核对页面，再点击保存。';panel.appendChild(info);
  const choices=new Map();
  for(const c of conflict){
    const op=ops[c.index],box=document.createElement('div');box.style.cssText='padding:12px;border:1px solid #ddd;margin:10px 0';
    const row=local[c.section]?.find?.(r=>r._syncId===c.id)||remote[c.section]?.find?.(r=>r._syncId===c.id);
    const label=document.createElement('strong');label.textContent=(row?.['门店']||row?.name||row?.storeName||c.section)+' / '+(c.path.join(' → ')||'整条记录')+'：'+c.reason;box.appendChild(label);
    const pre=document.createElement('pre');pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';pre.textContent='线上内容：'+syncDisplayValue(c.remote)+'\n我的修改：'+syncDisplayValue(op.after??'(删除记录)');box.appendChild(pre);
    const select=document.createElement('select');select.add(new Option('保留线上内容','remote'));if(c.reason!=='记录已被其他人删除'&&c.reason!=='父字段类型已变化'&&c.reason!=='此编号已存在')select.add(new Option('使用我的修改（下次保存仍检查冲突）','mine'));choices.set(c.index,select);box.appendChild(select);panel.appendChild(box);
  }
  const apply=document.createElement('button');apply.textContent='应用选择，保留草稿';apply.onclick=()=>{
    const selected=ops.filter((o,i)=>!choices.has(i)||choices.get(i).value==='mine');
    const merged=SyncCore.apply(remote,selected,true);if(merged.conflicts.length){alert('记录结构已改变，请先保留线上内容。');return;}
    for(const id of _syncEditors)document.getElementById(id)?.classList.remove('open');
    document.getElementById('supplierModalOverlay')?.remove();document.getElementById('overlay')?.classList.remove('show');
    if(typeof closeAcceptanceConfirmation==='function')closeAcceptanceConfirmation();
    if(typeof closeMaterialPlan==='function')closeMaterialPlan(true);
    if(scope){
      let base=SyncCore.clone(_syncBase),next=syncSnapshot();
      if(remote.stores.some(row=>row._syncId===scope.id)){
        base=syncCopyScope(base,remote,scope);next=syncCopyScope(next,merged.data,scope);
      }else{
        // The user chose the remote deletion. Keep the removed row recoverable locally.
        sessionStorage.setItem('jd-sync-deleted-store-draft',JSON.stringify({owner:_syncOwner?.username,row:next.stores.find(row=>row._syncId===scope.id)}));
        for(const data of [base,next]){data.stores=data.stores.filter(row=>row._syncId!==scope.id);data._sync=SyncCore.clone(remote._sync);}
      }
      overlay.remove();syncInstall(next,true);_syncBase=base;
    }else{overlay.remove();syncInstall(merged.data,true);_syncBase=SyncCore.clone(remote);}
    _syncConflict=null;_syncPending=null;_syncRetryScope=scope||null;_syncFailure=syncDirty();_syncEpoch++;syncKeepDraft();syncStatus('冲突已整理，请核对草稿并点击重试保存。',true);
  };panel.appendChild(apply);
  const close=document.createElement('button');close.textContent='暂不处理，保留输入';close.style.marginLeft='12px';close.onclick=()=>overlay.remove();panel.appendChild(close);document.body.appendChild(overlay);
}
window.addEventListener('beforeunload',e=>{
  const unsaved=!!_syncPending||syncDirty();
  syncKeepDraft();
  // Editors can contain form inputs not yet copied into the data snapshot.
  // Keep their leave-page protection; focus in a search/filter is not a draft.
  if(_syncBusy||unsaved||syncEditing(false)){e.preventDefault();e.returnValue='';}
});
window.addEventListener('unhandledrejection',e=>{if(e.reason?.syncHandled)e.preventDefault();});

// Install only this form's confirmed row; preserve unrelated local edits and ordering.
function saveLinkedConstructionRequest(body,send) {
  _syncEpoch++;_syncBusy++;
  const task=_syncQueue.catch(()=>{}).then(async()=>{
    try{
      if(!_syncBase||_syncPending||_syncConflict||_syncFailure){const e=Error('请先处理页面上尚未完成的保存，再提交合同关联');e.status=409;throw e;}
      const result=await send(body),row=result.data?.stores?.find(r=>r._syncId===body.storeId);
      if(!row||result.data?._sync?.protocol!==2)throw Error('服务器尚未返回完整的关联保存结果');
      for(const rows of [STORES,_syncBase.stores]){const index=rows.findIndex(r=>r._syncId===body.storeId);if(index<0)rows.push(SyncCore.clone(row));else rows[index]=SyncCore.clone(row);}
      _syncBase._sync=SyncCore.clone(result.data._sync);
      if(syncDirty())syncKeepDraft();else sessionStorage.removeItem('jd-sync-draft');
      return result;
    }finally{_syncBusy--;_syncEpoch++;}
  });
  _syncQueue=task;return task;
}

const _linkedDeletePending=new Map();
function deleteLinkedConstructionStore(storeId) {
  _syncEpoch++;_syncBusy++;
  const task=_syncQueue.catch(()=>{}).then(async()=>{
    try{
      if(!_syncBase||_syncPending||_syncConflict||_syncFailure)throw Error('请先处理页面上尚未完成的保存');
      let body=_linkedDeletePending.get(storeId);
      if(!body){const row=_syncBase.stores.find(r=>r._syncId===storeId);if(!row)throw Error('门店已不存在，请刷新核对');body={protocol:2,requestId:syncUUID(),baseRevision:_syncBase._sync.revision,changes:[{kind:'remove',section:'stores',id:storeId,before:SyncCore.clone(row)}]};_linkedDeletePending.set(storeId,body);}
      const response=await syncFetch(`${API_BASE}/data`,{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:JSON.stringify(body)});
      const result=await response.json();
      if(!response.ok||!result.success){if([400,401,403,404,409].includes(response.status))_linkedDeletePending.delete(storeId);throw Error(result.message||'删除结果待确认，请重试');}
      if(result.data?._sync?.protocol!==2)throw Error('服务器未确认删除，请重试');
      STORES=STORES.filter(r=>r._syncId!==storeId);_syncBase.stores=_syncBase.stores.filter(r=>r._syncId!==storeId);_syncBase._sync=SyncCore.clone(result.data._sync);_linkedDeletePending.delete(storeId);
      if(syncDirty())syncKeepDraft();else sessionStorage.removeItem('jd-sync-draft');
    }finally{_syncBusy--;_syncEpoch++;}
  });
  _syncQueue=task;return task;
}
