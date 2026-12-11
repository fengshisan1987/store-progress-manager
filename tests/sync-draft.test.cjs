'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict'),crypto=require('crypto');
const C=require('../sync-core'),source=fs.readFileSync(path.join(__dirname,'../sync-client.js'),'utf8');
const initial={stores:[{_syncId:'building-0001',门店:'甲门店',门店已验收:'',_finance:{initQuote:{设备费用:100}}},{_syncId:'building-0002',门店:'乙门店',最新进展内容:'原进展'}],suppliers:[],maintenanceRecords:[],basicFields:[],storePhases:[],_sync:{protocol:2,revision:1}};
const owner={username:'owner',permissionRevision:1};
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),entries:()=>Array.from(m)};};
function cached(local,base=initial,extra={}){return JSON.stringify({owner:owner.username,permissionRevision:1,base:C.clone(base),local:C.clone(local),pending:null,scope:null,...extra});}
function edit(fn,data=initial){const d=C.clone(data);fn(d);return d;}
function client({saved,remote=initial,accept=true,user=owner,offline=false}={}){
  const localStorage=storage(),sessionStorage=storage(),events={},prompts=[],messages=[],requests=[],open=new Set();
  let server=C.clone(remote),fail=offline,dropResponse=false;
  localStorage.setItem('auth_current_user',JSON.stringify(user));if(saved)sessionStorage.setItem('jd-sync-draft',saved);
  const document={activeElement:null,getElementById:id=>open.has(id)?{classList:{contains:()=>true}}:null};
  const ctx=vm.createContext({SyncCore:C,crypto:crypto.webcrypto,Uint8Array,AbortController,setTimeout,clearTimeout,setInterval,clearInterval,console,localStorage,sessionStorage,document,API_BASE:'/jd-api',STORES:[],SUPPLIERS:[],MAINTENANCE_RECORDS:[],BASIC_FIELDS:[],PHASES:[],ALL_STEPS:[],dataLoaded:false,addEventListener:(k,f)=>events[k]=f,confirm:s=>{prompts.push(s);return accept;}});ctx.window=ctx;
  ctx.fetch=async(url,options={})=>{
    if(fail)throw Error('offline');
    if(options.method==='POST'){
      const body=JSON.parse(options.body);requests.push(body);
      const applied=C.apply(server,body.changes);
      if(applied.conflicts.length)return {ok:false,status:409,json:async()=>({success:false,message:'内容冲突',data:C.clone(server),conflicts:applied.conflicts})};
      server=applied.data;server._sync.revision++;
      if(dropResponse){dropResponse=false;throw Error('response lost');}
      return {ok:true,status:200,json:async()=>({success:true,data:C.clone(server)})};
    }
    return {ok:true,json:async()=>C.clone(server)};
  };
  const run=s=>vm.runInContext(s,ctx);run(source);ctx.messages=messages;run('syncStatus=(m)=>messages.push(m);showSyncConflict=()=>{}');
  return {ctx,run,prompts,messages,requests,open,load:()=>run('loadStoresFromServer()'),saved:()=>sessionStorage.getItem('jd-sync-draft'),offline:v=>fail=v,loseResponse:()=>dropResponse=true,remote:()=>C.clone(server),updateRemote:d=>server=C.clone(d),unload:()=>{const e={prevented:false,preventDefault(){this.prevented=true;}};events.beforeunload(e);return e;}};
}
let count=0;const pass=s=>{count++;console.log('PASS '+s);};
(async()=>{
  const clean=client();assert(await clean.load());clean.ctx.document.activeElement={tagName:'INPUT'};
  assert(!clean.unload().prevented);assert.equal(clean.saved(),null);assert(clean.run('syncEditing()'));
  const updated=edit(d=>d.stores[1].最新进展内容='线上新进展');updated._sync.revision=2;clean.updateRemote(updated);
  await clean.run('syncFromServer()');assert.equal(clean.ctx.STORES[1].最新进展内容,'原进展');
  clean.ctx.document.activeElement=null;await clean.run('syncFromServer()');assert.equal(clean.ctx.STORES[1].最新进展内容,'线上新进展');
  pass('搜索框聚焦不生成草稿或离开提醒，输入期间仍暂停后台覆盖');

  clean.open.add('storeEditorPanel');assert(clean.unload().prevented);assert.equal(clean.saved(),null);clean.open.clear();assert(!clean.unload().prevented);
  const unopened=client({saved:clean.saved()});assert(await unopened.load());assert.equal(unopened.prompts.length,0);
  pass('打开编辑窗口不生成空草稿，表单离开保护保留');

  for(const remote of [initial,updated]){
    const x=client({saved:cached(initial),remote});assert(await x.load());assert.equal(x.prompts.length,0);assert.equal(x.saved(),null);assert.deepEqual(x.remote(),remote);
  }
  pass('旧版无改动草稿自动清理，线上后来新增的变化不会被误判成草稿');

  const revert=client();await revert.load();revert.ctx.STORES[0].门店已验收='2026-12-11';assert(revert.unload().prevented);assert(revert.saved());
  revert.ctx.STORES[0].门店已验收='';revert.run('_syncFailure=true');assert(!revert.unload().prevented);assert.equal(revert.saved(),null);
  pass('修改后改回原值、无数据变化的失败状态不再留下草稿');

  const changed=edit(d=>{d.stores[0].门店已验收='2026-12-11';d.stores[1].最新进展内容='待保存进展';});
  const restored=client({saved:cached(changed)});assert(await restored.load());assert.equal(restored.prompts.length,1);
  assert.match(restored.prompts[0],/甲门店：门店已验收 → 2026-12-11/);assert.match(restored.prompts[0],/乙门店：最新进展内容 → 待保存进展/);
  assert.match(restored.prompts[0],/取消：放弃本地草稿/);assert.equal(restored.requests.length,0);assert(restored.saved());assert(restored.run('syncDirty()'));
  await restored.run('saveStores()');assert.equal(restored.saved(),null);assert(!restored.unload().prevented);
  const refreshed=client({saved:restored.saved(),remote:restored.remote()});await refreshed.load();assert.equal(refreshed.prompts.length,0);
  pass('真正的未保存修改显示门店、字段和内容；恢复不写服务器，保存后刷新不再提示');

  const canceled=client({saved:cached(changed),accept:false});await canceled.load();assert.equal(canceled.prompts.length,1);assert.equal(canceled.saved(),null);
  assert.equal(canceled.ctx.STORES[0].门店已验收,'');assert.equal(canceled.requests.length,0);assert.deepEqual(canceled.remote(),initial);
  pass('放弃草稿只清理本地缓存，保留线上数据');

  const already=client({saved:cached(changed),remote:edit(d=>{d.stores[0].门店已验收='2026-12-11';d.stores[1].最新进展内容='待保存进展';d.stores[0].区域='线上新区域';})});
  await already.load();assert.equal(already.prompts.length,0);assert.equal(already.saved(),null);assert.equal(already.ctx.STORES[0].区域,'线上新区域');
  pass('草稿内容已在线上保存时自动清理，并保留其他人的新数据');

  const competing=edit(d=>d.stores[0].门店已验收='2026-12-12');const conflict=client({saved:cached(changed),remote:competing});await conflict.load();
  assert.equal(conflict.prompts.length,1);assert(conflict.saved());await assert.rejects(conflict.run('saveStores()'),e=>e.status===409);assert(conflict.saved());assert.deepEqual(conflict.remote(),competing);
  pass('真实冲突草稿不会被清理，保存仍受并发冲突保护');

  const lost=client();await lost.load();lost.ctx.STORES[0].门店已验收='2026-12-13';lost.loseResponse();await assert.rejects(lost.run('saveStores()'));
  assert(lost.saved());const acknowledged=client({saved:lost.saved(),remote:lost.remote()});await acknowledged.load();
  assert.equal(acknowledged.prompts.length,0);assert.equal(acknowledged.saved(),null);assert.equal(acknowledged.requests.length,0);
  pass('服务器已写入但响应丢失，刷新核对后不重复恢复或重复提交');

  lost.ctx.STORES[0].门店已验收='';lost.run('syncKeepDraft()');const undoAfterSend=client({saved:lost.saved(),remote:lost.remote()});await undoAfterSend.load();
  assert.equal(undoAfterSend.prompts.length,1);assert(undoAfterSend.run('syncDirty()'));assert.equal(undoAfterSend.ctx.STORES[0].门店已验收,'');
  await undoAfterSend.run('saveStores()');assert.equal(undoAfterSend.remote().stores[0].门店已验收,'');
  pass('请求发出后又改回原值的修改仍可恢复，不能误当成空草稿');

  const failed=client();await failed.load();failed.ctx.STORES[0].门店已验收='2026-12-14';failed.offline(true);await assert.rejects(failed.run('saveStores()'));
  const pending=JSON.parse(failed.saved()).pending,offlineRestored=client({saved:failed.saved()});await offlineRestored.load();assert.equal(offlineRestored.prompts.length,1);
  await offlineRestored.run('saveStores()');assert.equal(offlineRestored.requests[0].requestId,pending.body.requestId);assert.equal(offlineRestored.remote().stores[0].门店已验收,'2026-12-14');
  pass('未写入服务器的失败请求保留原请求编号，恢复后可重试');

  const revertedPending=JSON.parse(failed.saved());revertedPending.local=C.clone(initial);
  const uncertain=client({saved:JSON.stringify(revertedPending)});await uncertain.load();assert.equal(uncertain.prompts.length,1);assert(uncertain.saved());
  await uncertain.run('saveStores()');assert.equal(uncertain.requests[0].requestId,pending.body.requestId);assert.equal(uncertain.remote().stores[0].门店已验收,'');
  pass('本地已改回但旧请求结果不确定时仍保留重试保护');

  const scoped=client({saved:cached(changed)});await scoped.load();scoped.ctx.STORES[0]._finance.initQuote.设备费用=888;
  await scoped.run("saveConstructionNode(0,['门店已验收'])");assert.equal(scoped.requests[0].changes.length,1);assert.equal(scoped.requests[0].changes[0].path[0],'门店已验收');assert(scoped.saved());
  const remaining=client({saved:scoped.saved(),remote:scoped.remote()});await remaining.load();assert.match(remaining.prompts[0],/工程结算 \/ 初始报价金额 \/ 设备费用 → 888/);assert(!remaining.prompts[0].includes('甲门店：门店已验收'));
  pass('单节点保存后只提示剩余草稿，工程费用使用中文字段名');

  for(const user of [{username:'another',permissionRevision:1},{username:'owner',permissionRevision:2}]){
    const other=client({saved:cached(changed),user});await other.load();assert.equal(other.prompts.length,0);assert.equal(other.saved(),null);assert(other.ctx.sessionStorage.getItem('jd-sync-draft-archived'));
  }
  pass('换账号或权限改变仍隔离旧草稿，不向其他账号恢复');

  const unavailable=client({saved:cached(changed),offline:true});assert.equal(await unavailable.load(),false);unavailable.unload();assert.equal(unavailable.saved(),cached(changed));
  unavailable.offline(false);assert(await unavailable.load());assert.equal(unavailable.prompts.length,1);
  pass('初次加载失败不会用空数据覆盖已有草稿，重试加载仍可恢复');

  for(const saved of ['{broken',cached(changed,null)]){
    const legacy=client({saved});assert(await legacy.load());assert.equal(legacy.prompts.length,0);assert.equal(legacy.saved(),null);
    assert(legacy.ctx.sessionStorage.entries().some(([key,value])=>key.startsWith('jd-sync-draft-archived-')&&value===saved));assert(legacy.messages.at(-1).includes('已保留本地副本'));
  }
  pass('旧版无基准或损坏草稿保留原文副本，不再阻断正常页面加载');

  const types=edit(d=>{d.stores.shift();d.stores.push({_syncId:'building-0003',门店:'新门店'});d.basicFields=[{name:'新字段'}];});const typed=client({saved:cached(types)});await typed.load();
  assert.match(typed.prompts[0],/甲门店：删除记录/);assert.match(typed.prompts[0],/新门店：新增记录/);assert.match(typed.prompts[0],/基本信息字段设置：已调整/);
  const many=edit(d=>{for(let i=0;i<12;i++)d.stores[0]['字段'+i]='修改';});const bounded=client({saved:cached(many)});await bounded.load();assert.match(bounded.prompts[0],/另有 4 处/);
  pass('新增、删除、设置变更有明确说明，多处变更摘要限制长度');
  console.log('SUCCESS '+count+' draft checks');
})().catch(e=>{console.error(e);process.exitCode=1;});
