'use strict';
const assert=require('assert/strict'),fs=require('fs'),path=require('path'),os=require('os'),vm=require('vm'),crypto=require('crypto'),{spawn,spawnSync}=require('child_process');
const root=path.resolve(__dirname,'..'),C=require('../independent-core'),P=require('../permissions-core');
const {parseHTML}=require(process.env.TEST_LINKEDOM||'/Users/fengshisan/Documents/Codex/2026-09-14/zhe/work/material-test-deps/node_modules/linkedom');
let passed=0;const pass=name=>{passed++;console.log('PASS '+name);};
const col=(id,label)=>({id,label,type:'text',options:[]});
const columns=[col('E','客户签约日期'),col('I','客户职业'),col('K','客户签约店型模式'),{...col('AD','客户状态'),derived:true,manualAllowed:true},col('Q','客户线索来源')];
const row=(id,date,source,mode='日配店',status='在选址',occupation='职业加盟商')=>({id:String(id),version:1,values:{E:date,I:occupation,K:mode,Q:source},contractSummary:{status,issues:[]}});
const table={columns,rows:[row(1,'2023-01-01','400渠道'),row(2,'2024-02-29',' 同事介绍 ','轻享店','在营业'),row(3,'2025-03-01','多店','渠道店','在筹建'),row(4,'2026-04-01','400渠道','日配店','在营业'),row(5,'2026-12-01','','轻享店','已闭店'),row(6,'2025-06-01','同事介绍'),row(7,'2026-01-01','400渠道','日配店','在营业',' 店长改制 '),row(8,'2025-02-29','多店'),row(9,'2027-01-01','同事介绍'),row(10,'',undefined),row(11,'2024-08-01','<img onerror=bad()>','轻享店','在营业')]};table.rows[1].values.AD=' 已解约 ';
const matches=(choice,value,kind)=>Array.isArray(choice)?choice.includes(value):choice==='all'||kind==='mode'&&choice==='nonChannel'&&value!=='渠道店'||choice===kind+':'+value;
function expected(mode='nonChannel',status='all',source='all'){
 // Valid counted records are listed explicitly: manager-conversion, invalid dates and outside years are excluded.
 const records=[{year:2023,month:1,mode:'日配店',status:'在选址',source:'400渠道'},{year:2024,month:2,mode:'轻享店',status:'已解约',source:'同事介绍'},{year:2025,month:3,mode:'渠道店',status:'在筹建',source:'多店'},{year:2026,month:4,mode:'日配店',status:'在营业',source:'400渠道'},{year:2026,month:12,mode:'轻享店',status:'已闭店',source:''},{year:2025,month:6,mode:'日配店',status:'在选址',source:'同事介绍'},{year:2024,month:8,mode:'轻享店',status:'在营业',source:'<img onerror=bad()>'}];
 const series=[2023,2024,2025,2026].map(year=>({year,months:Array(12).fill(0),total:0}));for(const r of records)if(matches(mode,r.mode,'mode')&&matches(status,r.status,'status')&&matches(source,r.source,'source')){const y=series[r.year-2023];y.total++;y.months[r.month-1]++;}return {series,total:series.reduce((n,r)=>n+r.total,0)};
}
const original=JSON.stringify(table),defaults=C.monthlyContracts(table);assert.equal(defaults.total,6);assert.equal(defaults.sources.find(s=>s.source==='400渠道').count,2);assert.equal(defaults.sources.find(s=>s.source==='同事介绍').count,2);assert.equal(defaults.sources.find(s=>s.source==='').count,1);assert.equal(defaults.statuses.find(s=>s.status==='已解约').count,1);pass('默认全部来源，非渠道店和排除店长改制的口径保留，已解约仍计入');
let combinations=0;
for(const mode of ['nonChannel','all',[],['日配店','轻享店'],['渠道店'],'mode:轻享店'])for(const status of ['all',[],['在营业','已解约'],['在选址'],'status:已解约'])for(const source of ['all',[],['400渠道'],['同事介绍','400渠道'],[''],['不存在'],'source:同事介绍']){
 const actual=C.monthlyContracts(table,mode,status,source),oracle=expected(mode,status,source);assert.deepEqual(actual.series,oracle.series);assert.equal(actual.total,oracle.total);assert.equal(actual.allSourceCount,expected(mode,status,'all').total);assert.equal(actual.allCount,expected('all',status,source).total);assert.equal(actual.nonChannelCount,expected('nonChannel',status,source).total);assert.equal(actual.allStatusCount,expected(mode,'all',source).total);
 for(const o of actual.sources)assert.equal(o.count,expected(mode,status,[o.source]).total);for(const o of actual.modes)assert.equal(o.count,expected([o.mode],status,source).total);for(const o of actual.statuses)assert.equal(o.count,expected(mode,[o.status],source).total);combinations++;
}
assert.equal(JSON.stringify(table),original);pass(combinations+' 组交叉筛选，年度/月度和三个筛选的选项数量核对一致');
assert.equal(C.monthlyContracts(table,'all','all',['多店']).invalidDate,1);assert.equal(C.monthlyContracts(table,'all','all',['同事介绍']).outsideYears,1);assert.equal(C.monthlyContracts(table,'all','all',['400渠道','400渠道']).total,2);assert.equal(C.monthlyContracts({...table,columns:columns.filter(c=>c.id!=='Q')}).total,6);pass('空值、重复选择、无效日期、跨年和缺来源列兼容正常');
const tick=()=>new Promise(r=>setImmediate(r));
async function waitFor(fn){for(let n=0;n<100;n++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('Timed out waiting for UI');}
async function domTest(){
 let dataset={revision:1,associationRevision:1,tables:{contracts:table,stores:{columns:[],rows:[]}}},interval;
 const {document,window}=parseHTML('<html><body><div id="tab-contract" class="active"><div id="contract-subtab-detail-panel" style="display:none"></div><div id="contract-subtab-dashboard-panel" style="display:block"></div></div><div id="tab-storeinfo"><div id="storeinfo-subtab-detail-panel"></div></div></body></html>');
 Object.defineProperty(window.HTMLElement.prototype,'open',{configurable:true,get(){return this.hasAttribute('open');},set(v){if(v)this.setAttribute('open','');else this.removeAttribute('open');}});
 const storage=new Map(),charts=[],requests=[];
 const auth={isAuthenticated:()=>true,request:async(url,options={})=>{requests.push({url,options});if(url==='/jd-api/independent')return {ok:true,json:async()=>({data:C.copy(dataset),role:'superadmin'})};assert.equal(url,'/jd-api/permissions/monthly');const q=JSON.parse(options.body);return {ok:true,json:async()=>({stats:C.monthlyContracts(dataset.tables.contracts,q.mode,q.status,q.source)})};}};
 window.SessionAuth=auth;window.PermissionUI={can:()=>true};window.echarts={init(){const c={setOption(o){this.options=o;},resize(){},dispose(){}};charts.push(c);return c;}};
 const ctx=vm.createContext({IndependentCore:C,document,window,SessionAuth:auth,PermissionUI:window.PermissionUI,console,crypto:crypto.webcrypto,setInterval(fn){interval=fn;},sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
 vm.runInContext(fs.readFileSync(root+'/independent-ui.js','utf8'),ctx);window.IndependentUI.openContractDashboard();await waitFor(()=>document.querySelector('#im-monthly-source input'));
 const panel=document.getElementById('contract-subtab-dashboard-panel'),picker=k=>panel.querySelector('#im-monthly-'+k),summary=()=>panel.querySelector('.im-monthly-summary').textContent;
 const boxes=k=>[...picker(k).querySelectorAll('input')],checked=k=>boxes(k).filter(x=>x.checked).map(x=>x.value);
 async function action(k,text){[...picker(k).querySelectorAll('button')].find(b=>b.textContent===text).onclick();await tick();}
 async function check(k,value,on=true){const box=boxes(k).find(b=>b.value===value);assert(box);box.checked=on;box.onchange();await tick();return box;}
 assert.equal(panel.querySelector('.im-monthly-controls').firstElementChild.id,'im-monthly-source');assert(summary().includes('全部来源'));assert(checked('source').includes(''));assert(!panel.querySelector('img'));assert.equal(picker('source').querySelectorAll('.im-monthly-option-count').length,5);pass('新增来源筛选位于店型之前，显示全部来源、未填写和数量，特殊文字安全显示');
 assert(panel.querySelector('.im-monthly-analysis-list').textContent.includes('共 6 单'));assert(panel.querySelector('.im-monthly-analysis-scope').textContent.includes('全部来源'));
 const sourcePicker=picker('source');sourcePicker.open=true;const list=sourcePicker.querySelector('.im-monthly-filter-options');list.scrollTop=20;
 await action('source','清空');await check('source','400渠道');const box=await check('source','同事介绍');assert(summary().includes('四年合计 4 单'));assert.equal(picker('source'),sourcePicker);assert(sourcePicker.open);assert.equal(list.scrollTop,20);assert.equal(boxes('source').find(b=>b.value==='同事介绍'),box);
 await action('status','清空');await check('status','在营业');await check('status','已解约');assert(summary().includes('四年合计 2 单'));assert.equal(charts[0].options.series[1].data[1],1);assert.equal(charts[0].options.series[3].data[3],1);assert.equal(panel.querySelectorAll('tfoot td')[1].textContent,'1');assert.equal(panel.querySelectorAll('tfoot td')[3].textContent,'1');
 assert(panel.querySelector('.im-monthly-analysis-list').textContent.includes('共 2 单'));assert(panel.querySelector('.im-monthly-analysis-scope').textContent.includes('400渠道'));assert(panel.querySelector('.im-monthly-analysis-scope').textContent.includes('已解约'));
 const count=value=>[...picker('source').querySelectorAll('label')].find(l=>l.querySelector('input').value===value).querySelector('.im-monthly-option-count').textContent;assert.equal(count('同事介绍'),'1 单');pass('来源与店型、客户状态联动，图表和明细一致；连续勾选保留展开及滚动位置');
 [...panel.querySelectorAll('button')].find(b=>b.textContent==='刷新').onclick();await tick();await tick();assert.deepEqual(checked('source').sort(),['400渠道','同事介绍'].sort());
 dataset=C.copy(dataset);dataset.tables.contracts.rows.push(row(20,'2026-12-01','新来源','日配店','在营业'));dataset.revision++;await interval();await tick();assert(!checked('source').includes('新来源'));assert(summary().includes('四年合计 2 单'));await action('source','全选');assert(checked('source').includes('新来源'));assert(summary().includes('四年合计 4 单'));await action('source','清空');assert(summary().includes('四年合计 0 单'));pass('刷新与自动同步保留选择，全选纳入新增来源，清空显示零');
 assert(panel.querySelector('.im-monthly-analysis-list').textContent.includes('当前筛选下没有可统计的签约记录'));
 window.IndependentUI.reset();window.IndependentUI.openContractDashboard();await waitFor(()=>panel.querySelector('#im-monthly-source input'));assert(summary().includes('全部来源'));assert(summary().includes('全部状态'));assert(!checked('mode').includes('渠道店'));assert(requests.every(r=>r.url==='/jd-api/permissions/monthly'||!r.options.method||r.options.method==='GET'));pass('重新登录恢复全部来源默认值，统计请求不写业务记录');
}
async function httpTest(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'jd-monthly-source-')),fixture=tmp+'/app',env={...process.env,TEST_FIXTURE_DIR:fixture};
 const created=spawnSync(process.execPath,[root+'/tests/permissions.test.cjs'],{env,encoding:'utf8'});assert.equal(created.status,0,created.stderr);
 const file=fixture+'/backend/independent-data.json',i=JSON.parse(fs.readFileSync(file));i.tables.contracts.columns.push(col('Q','客户线索来源'));i.tables.contracts.rows[0].values.Q='400渠道';i.tables.contracts.rows[1].values.Q='范围外独有来源';fs.writeFileSync(file,JSON.stringify(i));
 let dataBefore,businessBefore;
 const port=Number(process.env.TEST_PORT||41947);const child=spawn(process.execPath,[fixture+'/backend/server.js'],{env:{...process.env,PORT:String(port),NODE_PATH:process.env.TEST_NODE_PATH||'/Users/fengshisan/Documents/Codex/2026-09-14/zhe/outputs/筹建系统测试版/node_modules'},stdio:['ignore','pipe','pipe']});let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 async function api(route,cookie,body){const r=await fetch('http://127.0.0.1:'+port+'/jd-api/'+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const login=async username=>(await api('auth/login',null,{username,password:'test-only-123'})).cookie;
 try{
  await waitFor(()=>log.includes('服务器运行在端口'));dataBefore=fs.readFileSync(file);businessBefore=fs.readFileSync(fixture+'/backend/data.json');const owner=await login('owner'),visitor=await login('visitor');assert.equal((await api('permissions/monthly',null,{source:'all'})).status,401);assert.equal((await api('permissions/monthly',visitor,{source:'all'})).status,403);
  const q={mode:'all',status:'all',source:['400渠道']};assert.equal((await api('permissions/monthly',owner,q)).data.stats.total,1);assert.equal((await api('permissions/monthly',owner,{...q,source:['400渠道','范围外独有来源']})).data.stats.total,2);assert.equal((await api('permissions/monthly',owner,{...q,source:[]})).data.stats.total,0);
  const grant=P.empty();grant.scope={mode:'stores',regions:[],stores:['c:building-0001']};grant.modules.contracts.actions=['dashboard'];const overview=(await api('permissions',owner)).data;
  assert.equal((await api('permissions',owner,{action:'accountSave',create:true,username:'source-dashboard',password:'test-only-123',permissions:grant,revision:overview.revision})).status,200);const scoped=await login('source-dashboard');
  const restricted=await api('permissions/monthly',scoped,{...q,source:'all'});assert.equal(restricted.status,200);assert.equal(restricted.data.stats.total,1);assert(!JSON.stringify(restricted.data).includes('范围外独有来源'));assert(!JSON.stringify(restricted.data).includes('SECRET'));assert.equal((await api('permissions/monthly',scoped,{...q,source:['范围外独有来源']})).data.stats.total,0);assert.equal((await api('independent',scoped)).data.data.tables.contracts.rows.length,0);
  assert(fs.readFileSync(file).equals(dataBefore));assert(fs.readFileSync(fixture+'/backend/data.json').equals(businessBefore));pass('真实接口接收来源多选；无权限拒绝、仅看板可用、门店范围隔离且业务数据未写入');
 }finally{child.kill();await new Promise(r=>child.once('exit',r));fs.rmSync(tmp,{recursive:true,force:true});}
}
(async()=>{await domTest();await httpTest();console.log('SUCCESS '+passed+' checks; '+combinations+' filter combinations');})().catch(e=>{console.error(e);process.exitCode=1;});
