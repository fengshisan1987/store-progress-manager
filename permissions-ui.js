(function(){
 'use strict';
 const P=PermissionCore,el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const current=()=>{try{return JSON.parse(localStorage.getItem('auth_current_user')||'null');}catch(e){return null;}};
 const can=(m,a='view')=>P.can(current(),m,a),level=(m,k)=>P.level(current(),m,k),field=(m,k,edit=false)=>P.field(current(),m,k,edit);
 function deny(){window.showToast?.('当前账号没有此操作权限','error');return false;}
 function guard(m,a){return can(m,a)||deny();}
 function ensureHome(){const active=document.querySelector('.tab-item.active')?.dataset.tab,map={detail:'construction',contract:'contracts',storeinfo:'stores',finance:'finance',maintenance:'maintenance',promotion:'promotion'};if(!map[active]||can(map[active],'view')||can(map[active],'dashboard')||active==='finance'&&can('suppliers','view'))return;const first=Object.entries(map).find(([,m])=>can(m,'view')||can(m,'dashboard'));window.switchTab?.(first?first[0]:can('suppliers','view')?'finance':'settings');}
 function btn(text,fn,cls){const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;}
 let panel=null,state=null,dirty=false,financeEditing=false;
 async function api(body){const r=await SessionAuth.request('/jd-api/permissions',{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Error(d.message||'请求失败');return d;}
 function close(force=false){if(dirty&&!force&&!confirm('编辑内容尚未保存，确定放弃修改？'))return;if(financeEditing)window.EquipmentUI?.cancelFinance();financeEditing=false;panel?.remove();panel=null;dirty=false;}
 function frame(title){
   if(panel)panel.remove();panel=el('div',undefined,'pm-overlay');const dialog=el('section',undefined,'pm-dialog');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label',title);
   const head=el('div',undefined,'pm-head'),body=el('div',undefined,'pm-body'),foot=el('div',undefined,'pm-foot'),error=el('div','', 'pm-error');error.setAttribute('role','alert');head.append(el('h2',title),btn('关闭',()=>close()));foot.append(error);dialog.append(head,body,foot);panel.append(dialog);document.body.append(panel);
   panel.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const xs=[...dialog.querySelectorAll('button,input,select')].filter(x=>!x.disabled&&x.getClientRects().length);if(e.shiftKey&&document.activeElement===xs[0]){e.preventDefault();xs.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===xs.at(-1)){e.preventDefault();xs[0]?.focus();}}};head.querySelector('button').focus();return {body,foot,error};
 }
 async function open(){if(current()?.role!=='superadmin')return deny();const f=frame('账号与权限管理');f.body.textContent='正在读取账号和权限清单…';try{state=await api();home();}catch(e){f.error.textContent=e.message;}}
 function home(tab='accounts'){
   dirty=false;const f=frame('账号与权限管理');f.body.append(el('p','模板是授权起点。修改或删除模板不会改变现有账号；账号权限保存后后台立即生效，已打开的页面会自动更新。','pm-note'));
   const bar=el('div',undefined,'pm-toolbar');for(const [id,name] of [['accounts','账号权限'],['templates','快捷模板'],['audit','修改记录']])bar.append(btn(name,()=>home(id),tab===id?'pm-primary':''));bar.append(btn('刷新',open));f.body.append(bar);
   if(tab==='audit'){
     for(const row of state.audit){const d=el('details'),summary=el('summary',new Date(row.at).toLocaleString('zh-CN')+' · '+row.actor+' · '+({accountSave:'保存账号权限',accountDelete:'删除账号',templateSave:'保存模板',templateDelete:'删除模板'}[row.action]||row.action)+' · '+(row.username||row.template||''));d.append(summary);
       const before=row.before?.permissions||row.before,after=row.after?.permissions||row.after,lines=[];
       if(before?.modules||after?.modules)for(const [m,def] of Object.entries(state.catalog.modules)){
         for(const a of def.actions){const x=!!before?.modules?.[m]?.actions?.includes(a),y=!!after?.modules?.[m]?.actions?.includes(a);if(x!==y)lines.push(def.label+' / '+P.actions[a]+'：'+(y?'开通':'关闭'));}
         for(const c of def.fields){const x=before?.modules?.[m]?.fields?.[c.key]||0,y=after?.modules?.[m]?.fields?.[c.key]||0;if(x!==y)lines.push(def.label+' / '+c.label+'：'+['不可见','仅查看','可编辑'][x]+' → '+['不可见','仅查看','可编辑'][y]);}
       }
       if(JSON.stringify(before?.scope)!==JSON.stringify(after?.scope))lines.push('数据范围：'+JSON.stringify(after?.scope||before?.scope||{}));d.append(el('div',lines.join('\n')||'创建或删除模板 / 账号','pm-audit'));f.body.append(d);
     }return;
   }
   bar.append(btn(tab==='accounts'?'新增账号':'新增模板',()=>edit(tab,null),'pm-primary'));
   const table=el('table',undefined,'pm-list'),head=el('tr');for(const name of tab==='accounts'?['账号','权限来源','操作']:['模板名称','说明','操作'])head.append(el('th',name));table.append(head);
   for(const item of tab==='accounts'?state.accounts:state.templates){const tr=el('tr'),ops=el('td');tr.append(el('td',item.username||item.name),el('td',tab==='accounts'?(item.role==='superadmin'?'全部权限（保留）':item.templateName||P.roleNames[item.role]||'自定义'):'可套用后单独调整'),ops);
     if(item.role!=='superadmin'){ops.append(btn('查看 / 调整权限',()=>edit(tab,item)),btn('复制',()=>edit(tab,{...item,username:'',id:undefined,name:(item.name||item.username)+'副本'},true)));
       ops.append(btn('删除',async()=>{if(!confirm(tab==='accounts'?'确认删除账号“'+item.username+'”？该账号将无法继续登录，业务数据保留。':'确认删除模板“'+item.name+'”？现有账号权限保持不变。'))return;try{state=await api({action:tab==='accounts'?'accountDelete':'templateDelete',username:item.username,id:item.id,revision:state.revision});home(tab);}catch(e){f.error.textContent=e.message;}},'pm-danger'));}
     table.append(tr);
   }f.body.append(table);
 }
 function edit(kind,item,copy=false){
   dirty=false;const creating=!item||copy,template=kind==='templates',f=frame((creating?'新增':'调整')+(template?'快捷模板':'账号权限'));
   let permissions=P.copy(item?.permissions||P.empty()),source=item?.templateName||'自定义';
   const basics=el('div',undefined,'pm-account-fields'),name=el('input'),password=el('input');name.value=template?(item?.name||''):(item?.username||'');name.disabled=!template&&!creating;name.maxLength=template?50:80;
   const nameLabel=el('label',template?'模板名称':'账号');nameLabel.append(name);basics.append(nameLabel);
   if(!template&&creating){const lab=el('label','初始密码（至少 6 位）');password.type='password';password.autocomplete='new-password';lab.append(password);basics.append(lab);}
   const picker=el('select');picker.append(new Option('选择快捷模板（或从空白配置）',''));for(const t of state.templates)picker.append(new Option(t.name,t.id));const use=btn('套用模板',()=>{const t=state.templates.find(t=>t.id===picker.value);if(dirty&&!confirm('套用模板会替换当前尚未保存的权限勾选，继续吗？'))return;permissions=P.copy(t?.permissions||P.empty());source=t?.name||'自定义';renderPermissions();dirty=true;});basics.append(picker,use);f.body.append(basics);
   const note=el('p',template?'保存模板只影响以后套用该模板的操作，不会批量修改现有账号。':'修改某个字段，需要同时开通本模块的“修改”和该字段的“可编辑”。新增筹建门店还需开通关联合同。未关联获授权门店的签约记录，在受限范围下不可见；供应商独立授权，自动计算列不能直接编辑。','pm-note');f.body.append(note);
   const area=el('div');f.body.append(area);f.body.oninput=()=>dirty=true;f.body.onchange=()=>dirty=true;
   function renderPermissions(){
     area.replaceChildren();const scope=el('details');scope.open=true;scope.append(el('summary','可查看的数据范围'));const mode=el('select');mode.setAttribute('aria-label','数据范围');for(const [k,v] of [['all','全部门店'],['regions','指定区域'],['stores','指定门店']])mode.append(new Option(v,k));mode.value=permissions.scope.mode;
     const list=el('div',undefined,'pm-scope-list'),search=el('input');search.placeholder='查找区域或门店';search.setAttribute('aria-label','查找授权范围');scope.append(mode,search,list);
     function scopeList(){list.replaceChildren();const k=permissions.scope.mode;if(k==='all'){list.textContent='此账号可访问所有门店，以及尚未关联门店的签约记录。';return;}const options=k==='regions'?state.catalog.regions.map(r=>({id:r,name:r})):state.catalog.stores;
       for(const op of options.filter(x=>(x.name+' '+(x.region||'')).includes(search.value.trim()))){const lab=el('label'),input=el('input');input.type='checkbox';input.checked=permissions.scope[k].includes(op.id);input.onchange=()=>{permissions.scope[k]=input.checked?[...new Set([...permissions.scope[k],op.id])]:permissions.scope[k].filter(v=>v!==op.id);};lab.append(input,document.createTextNode(op.name+(op.region?' · '+op.region:'')));list.append(lab);}}
     mode.onchange=()=>{permissions.scope.mode=mode.value;scopeList();};search.oninput=scopeList;scopeList();area.append(scope);
     const find=el('input');find.placeholder='查找权限，例如：验收、配送费、合同';find.setAttribute('aria-label','查找权限项');find.style.width='100%';area.append(find);const moduleNodes=[];
     for(const [m,def] of Object.entries(state.catalog.modules)){
       const box=el('details'),summary=el('summary',def.label+(def.pending?'（开发中，暂不可开通）':''));box.append(summary);moduleNodes.push(box);
       const grants=permissions.modules[m]||(permissions.modules[m]={actions:[],fields:{}}),checks=el('div',undefined,'pm-actions');
       for(const a of def.actions){const label=el('label'),cb=el('input');cb.type='checkbox';cb.checked=grants.actions.includes(a);cb.onchange=()=>{grants.actions=cb.checked?[...new Set([...grants.actions,a])]:grants.actions.filter(x=>x!==a);};label.append(cb,document.createTextNode(P.actions[a]));checks.append(label);}box.append(checks);
       const groups=new Map();for(const c of def.fields){if(!groups.has(c.group))groups.set(c.group,[]);groups.get(c.group).push(c);}
       for(const [group,fields] of groups){const sub=el('details');sub.append(el('summary',group+'（'+fields.length+' 项）'));const all=el('select');all.append(new Option('整组设置…',''));for(const [i,v] of ['不可见','仅查看','可编辑'].entries())all.append(new Option(v,String(i)));all.setAttribute('aria-label',def.label+' '+group+' 整组权限');const bar=el('div',undefined,'pm-group-bar');bar.append(el('span','可逐项调整'),all);sub.append(bar);const grid=el('div',undefined,'pm-fields'),selectors=[];
         for(const c of fields){const lab=el('label',undefined,'pm-field'),select=el('select');lab.dataset.permissionText=def.label+' '+group+' '+c.label;for(const [i,v] of ['不可见','仅查看','可编辑'].entries())if(!c.readonly||i<2)select.append(new Option(v,String(i)));select.value=String(Math.min(c.readonly?1:2,grants.fields[c.key]||0));select.setAttribute('aria-label',def.label+' '+c.label);select.onchange=()=>grants.fields[c.key]=Number(select.value);selectors.push({c,select});lab.append(el('span',c.label+(c.readonly?'（自动）':'')),select);grid.append(lab);}
         all.onchange=()=>{if(all.value==='')return;for(const {c,select} of selectors){select.value=String(Math.min(c.readonly?1:2,Number(all.value)));grants.fields[c.key]=Number(select.value);}all.value='';};sub.append(grid);box.append(sub);
       }area.append(box);
     }
     find.oninput=()=>{const q=find.value.trim();for(const box of moduleNodes){let found=false;for(const row of box.querySelectorAll('[data-permission-text]')){row.hidden=!!q&&!row.dataset.permissionText.includes(q);if(!row.hidden){found=true;if(q)row.closest('details').open=true;}}const match=box.querySelector('summary').textContent.includes(q);box.hidden=!!q&&!found&&!match;if(q&&!box.hidden)box.open=true;}};
   }
   renderPermissions();f.foot.append(btn('返回列表',()=>{if(!dirty||confirm('放弃未保存的修改？'))home(kind);}),btn('保存'+(template?'模板':'账号权限'),async()=>{
     const controls=[...panel.querySelectorAll('button')];controls.forEach(b=>b.disabled=true);f.error.textContent='正在保存…';
     try{state=await api({action:template?'templateSave':'accountSave',id:template&&!creating?item.id:undefined,name:name.value,username:name.value,password:password.value,create:creating,templateName:source,permissions,revision:state.revision});dirty=false;home(kind);}
     catch(e){f.error.textContent=e.message;}finally{controls.forEach(b=>b.disabled=false);}
   },'pm-primary'));
 }
 async function exportCheck(m){const r=await SessionAuth.request('/jd-api/permissions/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({module:m})});if(!r.ok){const d=await r.json();throw Error(d.message||'无导出权限');}return true;}
 function changed(previousUser){
   window.stopSyncPolling?.();
   if(window.syncDirty?.())window.syncKeepDraft?.(previousUser);
   if(window.syncDirty?.()||window.IndependentUI?.hasUnsavedChanges?.()||window.EquipmentUI?.isEditing()){
     if(document.getElementById('permission-change-notice'))return;
     const bar=el('div',undefined,'pm-change-notice');bar.id='permission-change-notice';bar.setAttribute('role','alert');bar.append(el('span','账号权限已更新，后台已按新权限控制保存。本页有未保存内容，请先复制需要保留的内容，再重新加载。'),btn('重新加载权限',()=>{if(confirm('已复制需要保留的内容？重新加载将关闭本页编辑框。'))location.reload();}));document.body.append(bar);return;
   }
   location.reload();
 }
 async function filteredExport(m,name){
   const r=await SessionAuth.request('/jd-api/permissions/export-data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({module:m})}),d=await r.json();if(!r.ok)throw Error(d.message||'导出失败');
   const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet([d.headers,...d.rows]);XLSX.utils.book_append_sheet(wb,ws,P.modules[m]);if(d.equipment)XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([d.equipment.headers,...d.equipment.rows]),d.equipment.name);XLSX.writeFile(wb,name||P.modules[m]+'.xlsx');window.closeExportModal?.();
 }
 function limitedFinance(){return current()?.role!=='superadmin'&&(!can('construction','view')||!level('construction','门店')||typeof FINANCE_ROWS!=='undefined'&&FINANCE_ROWS.some(r=>[...FINANCE_COLUMNS.map(c=>c.key),'设备费用'].some(c=>level('finance',r.rowId+'.'+c)===0)));}
 function partialView(m){return !can(m,'view')||Object.values(current()?.permissions?.modules[m]?.fields||{}).some(n=>!n);}
 function financeTable(storeIdx,editable=false){
   const store=STORES[storeIdx],fin=window.EquipmentUI?.financeFor(store)||store._finance||{},info=store._permissionFinance?.info||{},fields=current()?.permissions?.modules.finance?.fields||{},table=el('table',undefined,'pm-list'),inputs=[];
   const head=el('tr');for(const title of ['费用明细','项目','数值 / 内容'])head.append(el('th',title));table.append(head);
   for(const [key,n] of Object.entries(fields)){if(!n||key.startsWith('store.'))continue;const [row,col]=key.split('.');if(!col)continue;const title=row==='_suppliers'?'供应商':FINANCE_ROWS.find(r=>r.rowId===row)?.detail||row;
     const tr=el('tr'),cell=el('td');tr.append(el('td',title),el('td',col==='_remark'?'金额备注':col),cell);
     let value=row==='_suppliers'||col==='_remark'?fin[row]?.[col]||'':fin[row]?.[col]??store._permissionFinance?.values[key]??'';
     if(col==='设备费用'&&level('finance','initCost.设备费用')&&level('finance','initQuote.设备费用')&&typeof calcFinanceValue==='function')value=calcFinanceValue(storeIdx,row,col);
     if(editable&&n===2&&can('finance','edit')){const input=el('input');input.value=String(value);input.setAttribute('aria-label',title+' '+col);if(row!=='_suppliers'&&col!=='_remark'){input.type='number';input.step='0.01';}input.readOnly=col==='设备费用'&&['initCost','initQuote'].includes(row)&&window.EquipmentCore?.active(fin);input.oninput=()=>{if(input.readOnly)return;const f=EquipmentUI.financeFor(store);f[row]||={};f[row][col]=row==='_suppliers'||col==='_remark'?input.value:input.value===''?'':Number(input.value);dirty=true;};cell.append(input);inputs.push({row,col,input,value});}else cell.textContent=typeof value==='number'?(row==='grossMargin'?(value*100).toFixed(2)+'%':value.toFixed(2)):String(value||'—');table.append(tr);
   }const html=window.EquipmentUI?.buttonHtml(storeIdx,!editable);if(html){const tr=el('tr'),cell=el('td');cell.colSpan=3;cell.innerHTML=html;tr.append(cell);table.append(tr);}return {table,inputs,info};
 }
 function editFinance(storeIdx){if(!guard('finance','edit'))return;const f=frame('编辑授权结算字段');financeEditing=true;EquipmentUI.beginFinance(storeIdx,()=>{dirty=true;render();});function render(){const {table,info}=financeTable(storeIdx,true);f.body.replaceChildren(el('p',(info['门店']||'门店名称未授权')+' · 仅显示此账号获授权的费用项目。','pm-note'),table);}render();f.body.oninput=()=>dirty=true;
   f.foot.append(btn('保存',async()=>{try{EquipmentUI.prepareSave(storeIdx);await saveStores();dirty=false;close(true);await window.syncFromServer?.();financeList();}catch(e){f.error.textContent=e.message;}},'pm-primary'));
 }
 function financeList(){const root=document.getElementById('finance-store-list');if(!root)return;root.replaceChildren();root.append(el('p','当前只展示获授权的门店和费用项目；计算结果由服务器按完整数据计算。','pm-note'));const query=el('input');query.placeholder='搜索门店';query.setAttribute('aria-label','搜索授权结算门店');root.append(query);const list=el('div');root.append(list);
   const render=()=>{list.replaceChildren();STORES.map((s,idx)=>({s,idx})).reverse().filter(({s})=>Object.values(s._permissionFinance?.info||{}).join(' ').includes(query.value)).forEach(({s,idx})=>{const d=el('details'),summary=el('summary',(s._permissionFinance?.info?.['门店']||'门店名称未授权')+' · '+(s._permissionFinance?.info?.['区域']||''));d.append(summary);let loaded=false;d.ontoggle=()=>{if(d.open&&!loaded){loaded=true;d.append(financeTable(idx).table);if(can('finance','edit'))d.append(btn('编辑授权费用',()=>editFinance(idx)));}};list.append(d);});};query.oninput=render;render();
 }
 async function serverDashboard(m,target){
   if(!guard(m,'dashboard'))return;const root=target||frame(P.modules[m]+'看板').body;root.replaceChildren(el('p','正在统计授权范围内的数据…'));
   try{const r=await SessionAuth.request('/jd-api/permissions/dashboard/'+m),d=await r.json();if(!r.ok)throw Error(d.message);root.replaceChildren(el('p','授权范围内共 '+d.stats.total+' 条。','pm-note'));const table=el('table',undefined,'pm-list');for(const [label,count] of Object.entries(d.stats.groups)){const tr=el('tr');tr.append(el('td',label),el('td',String(count)));table.append(tr);}root.append(table);}catch(e){root.textContent=e.message;}
 }
 const nav={tabPromotionNav:'promotion',tabContractNav:'contracts',tabStoreInfoNav:'stores',tabFinanceNav:'finance',tabMaintenanceNav:'maintenance'};
 const maintenanceFields={'maint-store-input':'storeName','maint-store':'storeName','maint-area-select':'storeArea','maint-store-type':'storeType','maint-store-type-input':'storeType','maint-opening-date':'openingDate','maint-type':'maintenanceType','maint-supplier-input':'supplier','maint-supplier':'supplier','maint-content':'content','maint-warranty':'isUnderWarranty','maint-cost':'extraCost','maint-report-date':'reportDate','maint-complete-date':'completeDate','maint-duration':'durationDays','maint-remark':'remark'};
 function lockInput(input,m,k){if(!input)return;const n=level(m,k);input.disabled=n<2||!can(m,'edit')&&!can(m,'create');if(n===0){input.closest('.basic-field-item,.pm-field')?.setAttribute('hidden','');if(!input.closest('.basic-field-item,.pm-field'))input.style.visibility='hidden';}input.title=n<2?'此字段为只读或未授权':'';}
 function apply(){
   if(!current())return;
   for(const [id,m] of Object.entries(nav)){const n=document.getElementById(id);if(n)n.style.display=can(m,'view')||can(m,'dashboard')||m==='finance'&&can('suppliers','view')?'':'none';}
   for(const [prefix,m] of [['contract','contracts'],['storeinfo','stores'],['maintenance','maintenance'],['fin','finance']])for(const [suffix,a] of [['detail','view'],['finance','view'],['dashboard','dashboard']]){const n=document.getElementById(prefix+'-subtab-'+suffix);if(n)n.hidden=!can(m,a);}
   const supplierTab=document.getElementById('fin-subtab-supplier');if(supplierTab)supplierTab.hidden=!can('suppliers','view');
   const constructionNav=document.querySelector('[data-tab="detail"]');if(constructionNav)constructionNav.hidden=!can('construction','view')&&!can('construction','dashboard');
   for(const [id,m,a] of [['maint-subtab-records','maintenance','view'],['maint-subtab-dashboard','maintenance','dashboard'],['detail-subtab-progress','construction','view'],['detail-subtab-dashboard','construction','dashboard']]){const n=document.getElementById(id);if(n)n.hidden=!can(m,a);}
   for(const input of document.querySelectorAll('#basicFieldsContainer .basic-field-item input,#basicFieldsContainer .basic-field-item select'))lockInput(input,'construction',input.closest('[data-field-key]')?.dataset.fieldKey);
   for(const [id,key] of Object.entries({seName:'门店',sePerson:'姓名',seRegion:'区域',seRegionNew:'区域',seStatus:'门店状态'}))lockInput(document.getElementById(id),'construction',key);
   for(const [id,key] of Object.entries(maintenanceFields))lockInput(document.getElementById(id),'maintenance',key);
   for(const input of document.querySelectorAll('#supplierModalOverlay [id^="sup-"]'))lockInput(input,'suppliers',input.id.slice(4));
   for(const input of document.querySelectorAll('#supplierModalOverlay [name="sup-cat"]'))lockInput(input,'suppliers','categories');
   for(const input of document.querySelectorAll('#financeEditBd [data-row][data-col]'))lockInput(input,'finance',input.dataset.row+'.'+input.dataset.col);
   for(const input of document.querySelectorAll('[onchange]')){const code=input.getAttribute('onchange')||'',match=code.match(/saveStoreField\([^,]+,\s*'([^']+)'/);if(match)lockInput(input,'construction',match[1]);const supplier=code.match(/updateFinanceSupplier\([^,]+,\s*'([^']+)'/);if(supplier)lockInput(input,'finance','_suppliers.'+supplier[1]);}
   const controls={openSupplierAddModal:['suppliers','create'],openSupplierEditModal:['suppliers','edit'],deleteSupplierNew:['suppliers','delete'],addSupplier:['suppliers','create'],deleteSupplier:['suppliers','delete'],deleteMaintenanceRecord:['maintenance','delete'],openBannerEditor:['settings','banner'],openDashboardPanel:['construction','dashboard']};
   for(const n of document.querySelectorAll('[onclick]')){const fn=(n.getAttribute('onclick')||'').match(/^\s*([A-Za-z]+)\(/)?.[1];if(controls[fn])n.hidden=!can(...controls[fn]);}
 }
 function install(){
   function wrap(name,check,after){const old=window[name];if(typeof old!=='function')return;window[name]=function(...args){if(check&&!check(...args))return;const result=old.apply(this,args);if(after){if(result?.then)return result.then(r=>{after(...args);return r;});after(...args);}return result;};}
   for(const [name,m,a] of [['openSupplierAddModal','suppliers','create'],['openSupplierEditModal','suppliers','edit'],['deleteSupplierNew','suppliers','delete'],['addSupplier','suppliers','create'],['deleteSupplier','suppliers','delete'],['openSupplierManager','suppliers','view'],['deleteMaintenanceRecord','maintenance','delete'],['openBannerEditor','settings','banner'],['openDashboardPanel','construction','dashboard'],['openFinanceRemarkEditor','finance','edit']])wrap(name,()=>guard(m,a),apply);
   wrap('openMaintenanceEditor',idx=>guard('maintenance',idx===null||idx===undefined||idx<0?'create':'edit'),apply);
   for(const name of ['renderStoreEditorContent','renderMaintenanceList','renderSupplierList','renderSecuritySettings','updateUserRoleDisplay','renderFinanceEditForm','render','renderDetail'])wrap(name,null,apply);
   wrap('initPageContent',null,()=>{apply();ensureHome();});
   const tabs={contract:'contracts',storeinfo:'stores',promotion:'promotion',finance:'finance',maintenance:'maintenance',construction:'construction',overview:'construction',detail:'construction'};
   wrap('switchTab',tab=>!tabs[tab]||can(tabs[tab],'view')||can(tabs[tab],'dashboard')||tab==='finance'&&can('suppliers','view')||deny(),tab=>{apply();const shortcuts={contract:['contracts','switchContractSubTab'],storeinfo:['stores','switchStoreInfoSubTab'],detail:['construction','switchDetailSubTab'],maintenance:['maintenance','switchMaintenanceSubTab'],finance:['finance','switchFinanceSubTab']};const entry=shortcuts[tab];if(entry&&!can(entry[0],'view')){if(can(entry[0],'dashboard'))window[entry[1]]?.('dashboard');else if(tab==='finance'&&can('suppliers','view'))window.switchFinanceSubTab?.('supplier');}});
   for(const [fn,m] of [['switchContractSubTab','contracts'],['switchStoreInfoSubTab','stores'],['switchMaintenanceSubTab','maintenance']])wrap(fn,tab=>guard(m,tab==='dashboard'?'dashboard':'view'),apply);
   wrap('switchFinanceSubTab',tab=>guard(tab==='supplier'?'suppliers':'finance',tab==='dashboard'?'dashboard':'view'),apply);
   wrap('switchDetailSubTab',tab=>guard('construction',tab==='progress'?'view':'dashboard'),tab=>{if(tab==='dashboard'&&partialView('construction'))serverDashboard('construction',document.getElementById('detail-subtab-dashboard-content'));apply();});
   wrap('switchStoreInfoSubTab',null,tab=>{if(tab==='dashboard'&&current()?.role!=='superadmin')serverDashboard('stores',document.getElementById('storeinfo-subtab-dashboard-panel'));});
   wrap('renderFinanceStoreList',()=>{if(!can('finance','view')){const n=document.getElementById('finance-store-list');if(n)n.textContent='当前账号未开通工程结算明细';return false;}if(limitedFinance()){financeList();return false;}return true;},apply);
   wrap('openFinanceEdit',idx=>{if(limitedFinance()){editFinance(idx);return false;}return guard('finance','edit');},apply);
   const oldDash=window.openDashboardPanel;if(oldDash)window.openDashboardPanel=function(){if(!can('construction','view'))return serverDashboard('construction');return oldDash();};
   wrap('switchFinanceSubTab',null,tab=>{if(tab==='dashboard'&&(!can('finance','view')||limitedFinance()))serverDashboard('finance',document.getElementById('finance-dashboard-panel'));});
   wrap('switchMaintenanceSubTab',null,tab=>{if(tab==='dashboard'&&partialView('maintenance'))serverDashboard('maintenance',document.getElementById('maintenance-subtab-dashboard'));});
   const exports={exportFinanceData:'finance',exportSuppliersData:'suppliers',exportMaintenanceData:'maintenance',exportSupplierDimensionData:'finance',exportCycleStatsData:'construction'};
   for(const [name,m] of Object.entries(exports)){const old=window[name];if(old)window[name]=async function(...args){try{if(current()?.role!=='superadmin')return await filteredExport(m,args[0]);await exportCheck(m);return old.apply(this,args);}catch(e){alert(e.message);}};}
   const imageExport=window.exportCompactProgressImage;if(imageExport)window.exportCompactProgressImage=async function(...args){try{await exportCheck('construction');return imageExport.apply(this,args);}catch(e){alert(e.message);}};
   const oldExport=window.confirmExport;if(oldExport)window.confirmExport=async function(...args){const type=document.getElementById('exportType')?.value,m=type==='maintenance'?'maintenance':type==='suppliers'?'suppliers':['finance','supplierDimension'].includes(type)?'finance':'construction';try{if(current()?.role!=='superadmin')return await filteredExport(m,document.getElementById('exportFileName')?.value);await exportCheck(m);return oldExport.apply(this,args);}catch(e){alert(e.message);}};
   const importer=window.confirmImport;if(importer)window.confirmImport=async function(...args){const type=document.getElementById('importType')?.value,m=['finance','suppliers','maintenance'].includes(type)?type:'construction';if(!guard(m,'import'))return;window.permissionWriteIntent='import';try{return await importer.apply(this,args);}finally{delete window.permissionWriteIntent;}};
   apply();new MutationObserver(()=>{if(!panel)apply();}).observe(document.getElementById('mainContent')||document.body,{childList:true,subtree:true});
 }
 window.PermissionUI={open,can,level,field,guard,exportCheck,changed,current,apply,limitedFinance,financeList};
 document.addEventListener('DOMContentLoaded',install);
})();
