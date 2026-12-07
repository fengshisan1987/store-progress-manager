'use strict';
// Real application DOM handlers backed by the isolated HTTP fixture.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert/strict'), crypto = require('crypto');
const {parseHTML} = require(process.env.TEST_LINKEDOM || '../../material-test-deps/node_modules/linkedom');
const root = path.resolve(__dirname, '..');
const storage = () => {const map = new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};};
const tick = () => new Promise(resolve=>setTimeout(resolve,5));
async function waitFor(check){for(let i=0;i<150;i++){if(check())return;await tick();}assert(check(),'DOM state did not settle');}
module.exports = async function(base, ownerCookie, pass){
  async function page(cookie){
    const {window:dom,document} = parseHTML(fs.readFileSync(path.join(root,'进度管理系统.html'),'utf8'));
    Object.defineProperty(dom.HTMLSelectElement.prototype,'value',{configurable:true,get(){return this._value??this.querySelector('option')?.getAttribute('value')??''},set(v){this._value=String(v)}});
    const context = {document,localStorage:storage(),sessionStorage:storage(),console,crypto:crypto.webcrypto,Uint8Array,AbortController,URL,URLSearchParams,TextEncoder,Blob,
      setTimeout,clearTimeout,setInterval:()=>0,clearInterval(){},requestAnimationFrame:fn=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout,
      MutationObserver:class{observe(){}disconnect(){}},ResizeObserver:class{observe(){}disconnect(){}},
      Option:function(text,value){const o=document.createElement('option');o.textContent=text;o.value=value;return o;},
      addEventListener:dom.addEventListener.bind(dom),removeEventListener:dom.removeEventListener.bind(dom),
      getComputedStyle:()=>({width:'150px',fontSize:'14px',paddingLeft:'0',paddingRight:'0'}),
      scrollTo(){},alert:message=>{context.lastAlert=message;},confirm:()=>true,location:{reload:()=>context.reloaded=true,pathname:'/jd/',origin:base},
      fetch:(url,opts={})=>fetch(new URL(url,base),{...opts,headers:{...opts.headers,cookie}}),
      echarts:{getInstanceByDom:()=>null,init:()=>({setOption(){},resize(){},dispose(){},on(){}})},
      XLSX:{utils:{book_new:()=>({}),aoa_to_sheet:rows=>rows,book_append_sheet:(book,rows)=>{book.rows=rows;}},writeFile:book=>{context.exported=book.rows;}}
    };
    context.window=context;context.globalThis=context;const ctx=vm.createContext(context);
    const session=await (await context.fetch('/jd-api/auth/session')).json();context.localStorage.setItem('auth_current_user',JSON.stringify(session.user));
    function run(name){vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),ctx,{filename:name});}
    run('permissions-core.js');run('auth-client.js');run('independent-core.js');run('independent-ui.js');
    // Load the production navigation functions, without unrelated chart/render bootstrapping.
    const html=fs.readFileSync(path.join(root,'进度管理系统.html'),'utf8');
    function functions(from,to){const start=html.indexOf(from),end=html.indexOf(to,start);assert(start>=0&&end>start);vm.runInContext(html.slice(start,end),ctx);}
    functions('function switchTab(tabName)', '// ── 切换单个区域折叠状态');
    functions('function switchFinanceSubTab(tab)', '// 渲染财务结算门店列表');
    functions('async function importMaintenanceData(', 'function exportData()');
    const business=await (await context.fetch('/jd-api/data')).json();
    Object.assign(context,{STORES:business.stores,MAINTENANCE_RECORDS:[],saveStoresToServer:async()=>{},closeImportModal(){},PHASES:business.storePhases,FINANCE_COLUMNS:[{key:'工程硬装'}],FINANCE_ROWS:[{rowId:'initQuote',detail:'初始报价金额'},{rowId:'initCost',detail:'初始成本金额'}],
      renderFinanceStoreList(){},renderMaintenanceList(){},renderSupplierList(){},renderSettingsCards(){},initDashboard(){},updateStats(){},
      renderMaintenanceDashboard(){},renderMaintenanceTrendChart(){},renderNewStoreMaintenanceRate(){},renderMaintenanceResponseEfficiency(){},
      openFinanceEdit(){},exportFinanceData(){},exportMaintenanceData(){},exportSuppliersData(){},exportSupplierDimensionData(){},confirmExport(){},
      openDashboardPanel(){},showToast:message=>{context.lastAlert=message;},
      stopSyncPolling(){},syncDirty:()=>false});
    run('permissions-ui.js');document.dispatchEvent(new dom.Event('DOMContentLoaded'));
    await context.SessionAuth.restore();
    return {ctx,document,context,findButton:(label,scope=document)=>[...scope.querySelectorAll('button')].find(b=>b.textContent===label)};
  }
  const p=await page(ownerCookie);
  const headers=['报修门店','区域','维保内容','额外费用','报修日期','完成日期'];await p.context.importMaintenanceData([headers,['导入测试门店','一区','保留维修内容',125,'2026-12-01','2026-12-03']],headers);
  assert.equal(p.context.MAINTENANCE_RECORDS[0].content,'保留维修内容');assert.equal(p.context.MAINTENANCE_RECORDS[0].extraCost,125);assert.equal(p.context.MAINTENANCE_RECORDS[0].durationDays,2);pass('原维保导入处理器保留新记录的全部已填内容');
  await p.context.PermissionUI.open();
  assert(p.document.querySelector('.pm-dialog').textContent.includes('账号与权限管理'));
  p.findButton('快捷模板').onclick();p.findButton('新增模板').onclick();
  p.document.querySelector('.pm-account-fields input').value='界面测试模板';
  const picker=p.document.querySelector('.pm-account-fields select');picker.value='visitor';p.findButton('套用模板').onclick();
  let field=p.document.querySelector('[aria-label="筹建门店进度 门店已验收"]');assert(field);assert.equal(field.value,'1');field.value='2';field.onchange();
  const module=[...p.document.querySelectorAll('.pm-body details')].find(d=>d.firstElementChild.textContent==='筹建门店进度');
  const edit=[...module.querySelectorAll('.pm-actions label')].find(l=>l.textContent==='修改').querySelector('input');edit.checked=true;edit.onchange();
  await p.findButton('保存模板').onclick();assert(p.document.querySelector('.pm-list').textContent.includes('界面测试模板'));
  p.findButton('账号权限').onclick();p.findButton('新增账号').onclick();
  p.document.querySelector('.pm-account-fields input').value='ui-account';p.document.querySelector('.pm-account-fields input[type="password"]').value='test-only-123';
  const saved=await (await p.context.fetch('/jd-api/permissions')).json(),template=saved.templates.find(t=>t.name==='界面测试模板');
  p.document.querySelector('.pm-account-fields select').value=template.id;p.findButton('套用模板').onclick();
  field=p.document.querySelector('[aria-label="筹建门店进度 门店已验收"]');assert.equal(field.value,'2');field.value='1';field.onchange();
  await p.findButton('保存账号权限').onclick();assert(!p.document.querySelector('.pm-error')?.textContent,p.document.querySelector('.pm-error')?.textContent);
  let overview=await (await p.context.fetch('/jd-api/permissions')).json();assert.equal(overview.accounts.find(a=>a.username==='ui-account').permissions.modules.construction.fields['门店已验收'],1);assert.equal(overview.templates.find(t=>t.id===template.id).permissions.modules.construction.fields['门店已验收'],2);
  pass('实际权限面板：新增模板、套用创建账号、逐项调整互不影响');
  p.findButton('快捷模板').onclick();let row=[...p.document.querySelectorAll('.pm-list tr')].find(r=>r.firstChild.textContent==='界面测试模板');p.findButton('查看 / 调整权限',row).onclick();
  p.document.querySelector('.pm-account-fields input').value='界面模板已修改';await p.findButton('保存模板').onclick();
  row=[...p.document.querySelectorAll('.pm-list tr')].find(r=>r.firstChild.textContent==='界面模板已修改');await p.findButton('删除',row).onclick();
  overview=await (await p.context.fetch('/jd-api/permissions')).json();assert(!overview.templates.some(t=>t.id===template.id));assert(overview.accounts.some(a=>a.username==='ui-account'));p.findButton('修改记录').onclick();assert(p.document.querySelector('.pm-dialog').textContent.includes('门店已验收'));
  pass('实际权限面板：模板编辑删除及可读修改记录');
  const login=await p.context.fetch('/jd-api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'scoped',password:'test-only-123'})}),scopedCookie=login.headers.get('set-cookie').split(';')[0];
  const s=await page(scopedCookie);s.context.switchTab('contract');await waitFor(()=>s.document.querySelector('#contract-subtab-detail-panel .im-table'));
  assert(!s.document.getElementById('contract-subtab-detail-panel').textContent.includes('客户电话'));
  s.findButton('编辑',s.document.getElementById('contract-subtab-detail-panel')).onclick();
  assert(s.document.querySelector('[data-column-id="C"] input').readOnly);assert(!s.document.querySelector('[data-column-id="B"] input').readOnly);assert(!s.document.querySelector('[data-column-id="D"]'));
  pass('实际明细编辑：隐藏列不渲染，只读与可编辑列区分');
  await s.context.exportFinanceData('test.xlsx');assert(s.context.lastAlert.includes('导出'));
  s.context.switchTab('finance');assert(s.document.getElementById('finance-store-list').textContent.includes('授权'));
  const details=s.document.querySelector('#finance-store-list details');details.open=true;details.ontoggle();assert(!details.textContent.includes('初始成本金额'));assert(details.textContent.includes('100.00'));
  pass('实际工程结算页面只显示获授权费用，未授权导出被拦截');
  const dashLogin=await p.context.fetch('/jd-api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'dashboard',password:'test-only-123'})});
  const d=await page(dashLogin.headers.get('set-cookie').split(';')[0]);d.context.switchTab('contract');await waitFor(()=>d.document.querySelector('.im-monthly-card'));
  assert.equal(d.document.getElementById('contract-subtab-detail-panel').style.display,'none');assert.equal(d.document.getElementById('contract-subtab-dashboard-panel').style.display,'block');
  pass('仅看板账号可直接进入月度签约看板，明细入口隐藏');
};
