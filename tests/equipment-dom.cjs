'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict'),crypto=require('crypto'),C=require('../sync-core');
const {parseHTML}=require('../../material-test-deps/node_modules/linkedom'),root=path.resolve(__dirname,'..');
module.exports=async function({base,owner,editor,quoteOnly,api,pass}){
  async function page(cookie){
    const html=fs.readFileSync(path.join(root,'进度管理系统.html'),'utf8'),{document,window:dom}=parseHTML(html),storage=new Map(),user=(await api('auth/session',cookie)).data.user;
    storage.set('auth_current_user',JSON.stringify(user));let baseline=(await api('data',cookie)).data;
    const c={document,console,URL,AbortController,Blob,crypto:crypto.webcrypto,STORES:C.clone(baseline.stores),PHASES:baseline.storePhases,SUPPLIERS:[],MAINTENANCE_RECORDS:[],BASIC_FIELDS:[],
      localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},SessionAuth:{request:(url,opt={})=>fetch(base+url,{...opt,headers:{...opt.headers,cookie}})},
      setTimeout,clearTimeout,MutationObserver:class{observe(){}},requestAnimationFrame:f=>f(),getComputedStyle:()=>({}),
      alert:s=>{c.alerted=s;},confirm:()=>true,showToast:s=>{c.toast=s;},getSuppliersByCategory:()=>[],renderFinanceStoreList(){},
      canEditFinance:()=>c.PermissionUI.can('finance','edit'),renderMaintenanceList(){},renderSupplierList(){},
      syncFromServer:async()=>{baseline=(await api('data',cookie)).data;c.STORES=C.clone(baseline.stores);},_finScrollLeft:0,
      saveStores:async()=>{const next={...baseline,stores:C.clone(c.STORES)},r=await api('data',cookie,{protocol:2,requestId:crypto.randomUUID(),baseRevision:baseline._sync.revision,changes:C.diff(baseline,next)});if(r.status!==200)throw Error(r.data.message);baseline=r.data.data;c.STORES=C.clone(baseline.stores);},
      XLSX:require('../xlsx.min.js'),location:{reload(){},pathname:'/jd/',origin:base,href:base+'/jd/'},Option:function(text,val){const o=document.createElement('option');o.textContent=text;o.value=val;return o;}
    };c.window=c;c.globalThis=c;const ctx=vm.createContext(c),run=f=>vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx,{filename:f});
    function chunk(a,b){const start=html.indexOf(a),end=html.indexOf(b,start);assert(start>=0&&end>start);vm.runInContext(html.slice(start,end),ctx);}
    run('permissions-core.js');run('permissions-ui.js');run('equipment-core.js');run('equipment-import.js');run('equipment-excel.js');run('equipment-pdf.js');run('equipment-import-ui.js');run('equipment-ui.js');
    chunk('const FINANCE_COLUMNS =','// 切换工程结算相关子tab');chunk('function renderFinanceTable(storeIdx,','// 数据看板功能');
    document.dispatchEvent(new dom.Event('DOMContentLoaded'));
    const button=(label,selector='.eq-dialog')=>[...document.querySelectorAll(selector+' button')].find(b=>b.textContent===label);
    const set=(id,key,v)=>{const i=document.querySelector(`[data-item-id="${id}"] [data-field="${key}"]`);assert(i);i.value=String(v);i.oninput();};
    return {c,ctx,document,button,set};
  }
  const p=await page(owner),idx=1,before=JSON.stringify(p.c.STORES[idx]);p.c.openFinanceEdit(idx);assert(p.document.querySelector('#financeEditBd .eq-entry').textContent.includes('录入'));
  await p.c.EquipmentUI.open(idx);assert.equal(p.document.querySelectorAll('.eq-table tbody tr').length,14);p.set('catalog-1','quantity',2);assert(p.document.querySelector('.eq-summary').textContent.includes('34000.00'));assert.equal(JSON.stringify(p.c.STORES[idx]),before);p.button('取消').onclick();assert.equal(JSON.stringify(p.c.STORES[idx]),before);pass('实际弹窗加载 14 项，数量实时计算，取消不会修改门店或回填');
  await p.c.EquipmentUI.open(idx);p.set('catalog-5','quantity',3);p.set('catalog-11','quantity',2);p.button('确认并回填').onclick();assert(!p.document.querySelector('.eq-dialog'));assert.equal(p.c.getStoreFinance(idx).initCost.设备费用,1917.8);assert.equal(p.document.querySelector('[data-row="initQuote"][data-col="设备费用"]').value,'2185.00');assert(p.document.querySelector('[data-equipment-calculated]'));assert.equal(JSON.stringify(p.c.STORES[idx]),before);p.c.closeFinanceEdit();assert.equal(JSON.stringify(p.c.STORES[idx]),before);pass('确认只回填草稿并锁定初始总额，外层取消可完整放弃');
  p.c.openFinanceEdit(idx);await p.c.EquipmentUI.open(idx);p.set('catalog-1','quantity',1.5);p.button('确认并回填').onclick();assert(p.document.querySelector('.eq-error').textContent.includes('整数'));assert(p.document.querySelector('.eq-dialog'));p.set('catalog-1','quantity',1);p.set('catalog-1','costPrice','16500.50');p.button('＋ 新增设备').onclick();const id=p.document.querySelector('.eq-table tbody tr:last-child').dataset.itemId;p.set(id,'name','测试设备 <img onerror=alert(1)>');p.set(id,'supplier','测试供应商');p.set(id,'costPrice','0.10');p.set(id,'quotePrice','0.30');p.set(id,'quantity',3);assert(!p.document.querySelector('.eq-dialog img'));p.button('确认并回填').onclick();await p.c.saveFinanceData(idx);assert(!p.c.EquipmentUI.isEditing());assert.equal(p.c.STORES[idx]._finance.initCost.设备费用,16500.8);assert.equal(p.c.STORES[idx]._finance.initQuote.设备费用,22000.9);p.c.openFinanceEdit(idx);await p.c.EquipmentUI.open(idx);assert.equal(p.document.querySelectorAll('.eq-table tbody tr').length,15);assert.equal(p.document.querySelector('[data-item-id="catalog-1"] [data-field="costPrice"]').value,'16500.5');p.button('取消').onclick();p.c.closeFinanceEdit();pass('新增设备、单价修改、非法输入校验、外层保存及再次打开完整还原');
  const importPage=await page(owner);importPage.c.openFinanceEdit(1);await importPage.c.EquipmentUI.open(1);
  assert(importPage.button('导入设备清单'));const importBefore=JSON.stringify(importPage.c.STORES[1]),qtyBefore=importPage.document.querySelector('[data-item-id="catalog-4"] [data-field="quantity"]').value;
  const I=require('../equipment-import'),fixture={rows:[{name:'收银系统',quantity:2,quantityText:'2',amountCents:519000,amountText:'5190',page:1,purchase:'集采'},{name:'厨师机',quantity:1,quantityText:'1',amountCents:205000,amountText:'2050',page:2,purchase:'集采'},{name:'交换机',quantity:1,quantityText:'1',amountCents:5500,amountText:'55',page:1,purchase:'集采'}],warnings:[],documentName:'清单中的另一个门店',pages:2,totalCents:729500};
  importPage.c.EquipmentImportUI.readFile=async()=>fixture;
  const file=importPage.document.querySelector('input[type=file]');Object.defineProperty(file,'files',{value:[{name:'设备清单.pdf',size:123}],configurable:true});await file.onchange();
  assert(importPage.document.querySelector('.eq-import-body').textContent.includes('价格不同，请选择'));
  assert(importPage.document.querySelector('.eq-import-body').textContent.includes('交换机'));assert(importPage.button('确认导入','.eq-import-dialog').disabled);
  importPage.button('取消导入','.eq-import-dialog').onclick();assert.equal(importPage.document.querySelector('[data-item-id="catalog-4"] [data-field="quantity"]').value,qtyBefore);assert.equal(JSON.stringify(importPage.c.STORES[1]),importBefore);
  const dropOverlay=importPage.document.querySelector('.eq-overlay'),dropzone=importPage.document.querySelector('.eq-dropzone');
  const drag=transfer=>({dataTransfer:transfer,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;}});
  const fileTransfer={types:['Files'],files:[{name:'设备清单.PDF',size:123}]};let event=drag(fileTransfer);dropOverlay.ondragenter(event);assert(dropzone.classList.contains('eq-dragging'));dropOverlay.ondragover(event);assert(event.prevented&&event.stopped);assert.equal(fileTransfer.dropEffect,'copy');dropOverlay.ondragleave(event);assert(!dropzone.classList.contains('eq-dragging'));
  for(const [transfer,message] of [[{files:[],types:['text/uri-list']},'下载'],[{files:[{name:'设备清单.pdf',size:0}]},'下载'],[{files:[{name:'设备清单.png',size:12}]},'只支持 PDF'],[{files:[{name:'a.pdf',size:1},{name:'b.pdf',size:1}]},'每次'],[{files:[{name:'a.pdf',size:21*1024*1024}]},'20 MB']]){
    const e=drag(transfer);await dropOverlay.ondrop(e);assert(e.prevented&&e.stopped);assert(importPage.document.querySelector('.eq-drop-message').textContent.includes(message));assert(!importPage.document.querySelector('.eq-import-dialog'));assert.equal(JSON.stringify(importPage.c.STORES[1]),importBefore);
  }
  await dropOverlay.ondrop(drag(fileTransfer));assert(importPage.document.querySelector('.eq-import-dialog'));importPage.button('取消导入','.eq-import-dialog').onclick();
  await dropOverlay.ondrop(drag({files:[],items:[{kind:'file',getAsFile:()=>({name:'企微设备清单.pdf',size:123})}]}));
  pass('拖放高亮和文件两种传递方式可进入预览；链接、空文件、多文件、超限及非 PDF 不改数据');
  const ack=importPage.document.querySelector('.eq-import-confirm-store input');ack.checked=true;ack.onchange();
  assert.equal(importPage.document.querySelectorAll('.eq-import-dialog select').length,1);assert.equal(importPage.document.querySelectorAll('.eq-import-dialog input[type=number]').length,0);assert(!importPage.document.querySelector('.eq-import-dialog').textContent.includes('关联已有设备'));assert(!importPage.document.querySelector('.eq-import-dialog').textContent.includes('撤销本次全部处理'));
  const price=importPage.document.querySelector('[aria-label="厨师机 报价选择"]');for(const o of price.querySelectorAll('option'))o.removeAttribute('selected');price.querySelector('option[value="file"]').selected=true;price.onchange();
  const addSwitch=importPage.document.querySelector('[aria-label="交换机 是否导入"]');addSwitch.checked=true;addSwitch.onchange();importPage.button('确认导入','.eq-import-dialog').onclick();
  assert(!importPage.document.querySelector('.eq-import-dialog'));assert.equal(importPage.document.querySelectorAll('.eq-table tbody tr').length,16);assert.equal(importPage.document.querySelector('[data-item-id="catalog-4"] [data-field="quantity"]').value,'2');assert.equal(importPage.document.querySelector('[data-item-id="catalog-5"] [data-field="quantity"]').value,'2');assert.equal(importPage.document.querySelector('[data-item-id="catalog-12"] [data-field="quantity"]').value,'1');assert.equal(importPage.document.querySelector('[data-item-id="catalog-12"] [data-field="quotePrice"]').value,'2050');assert.equal(JSON.stringify(importPage.c.STORES[1]),importBefore);
  const switchRow=[...importPage.document.querySelectorAll('.eq-table tbody tr')].find(tr=>tr.querySelector('[data-field=name]').value==='交换机'),switchId=switchRow.dataset.itemId;assert.equal(switchRow.querySelector('[data-field=costPrice]').value,'');assert.equal(switchRow.querySelector('[data-field=quotePrice]').value,'55');assert(importPage.document.querySelector('.eq-summary').textContent.includes('待补充'));
  await importPage.button('查看导入结果').onclick();assert(importPage.document.querySelector('.eq-import-dialog'));assert(!importPage.document.querySelector('[aria-label="交换机 是否导入"]'));const ack2=importPage.document.querySelector('.eq-import-confirm-store input');if(ack2){ack2.checked=true;ack2.onchange();}importPage.button('确认导入','.eq-import-dialog').onclick();assert.equal(importPage.document.querySelectorAll('.eq-table tbody tr').length,16);
  importPage.button('确认并回填').onclick();assert(importPage.document.querySelector('.eq-dialog'));assert(importPage.document.querySelector('.eq-error').textContent.includes('交换机：请补充成本单价'));importPage.set(switchId,'supplier','深圳市恒利创优科技有限公司');importPage.set(switchId,'costPrice',40);importPage.button('确认并回填').onclick();await importPage.c.saveFinanceData(1);
  assert.equal(importPage.c.STORES[1]._finance._equipmentItems.find(t=>t.id==='catalog-4').quantity,2);assert.equal(importPage.c.STORES[1]._finance._equipmentItems.find(t=>t.id==='catalog-12').quotePrice,2050);const savedSwitch=importPage.c.STORES[1]._finance._equipmentItems.find(t=>t.name==='交换机');assert.equal(savedSwitch.costPrice,40);assert.equal(savedSwitch.quotePrice,55);assert.equal(savedSwitch.supplier,'深圳市恒利创优科技有限公司');assert.equal(savedSwitch.quantity,1);
  importPage.c.openFinanceEdit(1);await importPage.c.EquipmentUI.open(1);assert.equal(importPage.document.querySelectorAll('.eq-table tbody tr').length,16);importPage.button('取消').onclick();importPage.c.closeFinanceEdit();
  pass('精简界面仅价格差异选择和新设备导入勾选；数量直接采用清单，重复导入不新增重复设备');
  pass('缺失成本保留空白，原明细补齐后保存重开；名称、供应商、报价、数量完整保留');
  const excel=await page(owner);excel.c.openFinanceEdit(1);await excel.c.EquipmentUI.open(1);
  const X=excel.c.XLSX,wb=X.utils.book_new(),sheet=X.utils.aoa_to_sheet([
    ['','乙门店-设备清单'],['','设备名称','','','','','数量','成本单价（元）','含税单价（元）','含税合计（元）','采购类型','','','成本合计（元）'],
    ['','厨师机','','','','',3,9999,2050,6150,'集采','','',100.01],
    ['','Excel 新设备','','','','',2,9999,20,40,'集采','','',30],
    ['','自采无成本','','','','',1,'',100,'','自采','','',''],
    ['','隐藏设备','','','','',8,9999,100,800,'集采','','',30]
  ]);sheet['!rows']=[];sheet['!rows'][5]={hidden:true};X.utils.book_append_sheet(wb,sheet,'Sheet2');const bytes=X.write(wb,{type:'array',bookType:'xlsx'});
  const overlay=excel.document.querySelector('.eq-overlay');await overlay.ondrop(drag({files:[{name:'清单.XLSX',size:31*1024*1024,arrayBuffer:async()=>bytes}]}));
  assert(excel.document.querySelector('.eq-import-dialog'));assert(excel.document.querySelector('.eq-import-dialog').textContent.includes('N 列成本合计'));assert(excel.document.querySelector('.eq-import-dialog').textContent.includes('清零'));assert(!excel.document.querySelector('.eq-import-dialog').textContent.includes('隐藏设备'));
  assert.equal(excel.document.querySelectorAll('.eq-import-dialog input[type=number]').length,0);
  const extra=excel.document.querySelector('[aria-label="Excel新设备 是否导入"]');assert(extra);extra.checked=true;extra.onchange();excel.button('确认导入','.eq-import-dialog').onclick();
  assert(excel.document.querySelector('.eq-summary').textContent.includes('130.01'));assert(excel.document.querySelector('.eq-summary').textContent.includes('6190.00'));assert.equal(excel.document.querySelector('[data-item-id="catalog-1"] [data-field=quantity]').value,'0');
  excel.set('catalog-12','quantity',4);assert(excel.document.querySelector('.eq-summary').textContent.includes('163.35'));excel.set('catalog-12','quantity',3);
  excel.set('catalog-12','costPrice','33.34');assert(excel.document.querySelector('.eq-summary').textContent.includes('130.02'));
  await excel.button('查看导入结果').onclick();excel.button('确认导入','.eq-import-dialog').onclick();assert(excel.document.querySelector('.eq-summary').textContent.includes('130.01'));
  excel.button('确认并回填').onclick();await excel.c.saveFinanceData(1);const excelSaved=(await api('data',owner)).data.stores[1]._finance;
  assert.equal(excelSaved.initCost.设备费用,130.01);assert.equal(excelSaved._equipmentItems.find(t=>t.id==='catalog-12').costBasis.amount,100.01);
  const quoteData=(await api('data',quoteOnly)).data;assert(!JSON.stringify(quoteData).includes('costBasis'));assert(!JSON.stringify(quoteData).includes('100.01'));
  excel.c.openFinanceEdit(1);await excel.c.EquipmentUI.open(1);assert(excel.document.querySelector('.eq-summary').textContent.includes('130.01'));excel.button('取消').onclick();excel.c.closeFinanceEdit();
  pass('Excel 拖放真实读取、筛选跳过、成本精度、清零提示、重导、手改单价、后端保存重开和权限隔离全部通过');
  const q=await page(quoteOnly);await q.c.EquipmentUI.open(0,true);assert(!q.document.querySelector('.eq-dialog').textContent.includes('成本'));assert(!q.document.querySelector('.eq-dialog input'));assert(!q.button('确认并回填'));q.button('关闭明细').onclick();pass('实际只读弹窗仅显示授权报价，无法看到成本或修改明细');
  const r=await page(editor);r.c.openFinanceEdit(0);assert(r.document.querySelector('.pm-dialog'));await r.c.EquipmentUI.open(0);r.set('catalog-2','quantity',3);r.button('确认并回填').onclick();assert(r.document.querySelector('.pm-dialog'));assert.equal(r.c.getStoreFinance(0).initQuote.设备费用,25685);const save=[...r.document.querySelectorAll('.pm-foot button')].find(b=>b.textContent==='保存');await save.onclick();assert(!r.document.querySelector('.pm-error')?.textContent);assert.equal((await api('data',owner)).data.stores[0]._finance.initQuote.设备费用,25685);pass('受限权限结算编辑页面同样支持弹窗、回填及保存');
  await require('./equipment-payments.cjs')({api,pass,page,owner,editor,quoteOnly});
};
