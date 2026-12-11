'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const P=require('../permissions-core'),C=require('../sync-core'),I=require('../independent-core'),labels=require('../permission-catalog.json');
const fail=(status,message)=>{const e=Error(message);e.status=status;throw e;};
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const meta=new Set(['_syncId','_contractLink','_constructionStartedAt','_constructionStarted','id']);
const Equipment=require('../equipment-core');
module.exports=function(directory,readAuth,services){
  const file=path.join(directory,'auth.json');
  function write(d){const temp=file+'.permissions-'+crypto.randomUUID();let fd;try{fd=fs.openSync(temp,'wx',0o600);fs.writeFileSync(fd,JSON.stringify(d));fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(temp,file);}finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(temp))fs.unlinkSync(temp);}}
  function sources(){return {business:services.sync.get(),independent:services.independent.get()};}
  function catalog(){
    const {business:b,independent:i}=sources(),modules={};
    const baseActions=['view','dashboard','create','edit','delete','batchEdit','batchDelete','export'];
    for(const [key,label] of Object.entries(P.modules))modules[key]={label,actions:[],fields:[]};
    for(const m of ['contracts','stores']){modules[m].actions=[...baseActions,'schema'];modules[m].fields=i.tables[m].columns.map(c=>({key:c.id,label:c.label,group:'明细列',readonly:!!(c.derived&&!c.manualAllowed||['elapsed','customer','sequence'].includes(c.type))}));}
    modules.stores.actions.push('link');
    modules.construction.actions=['view','dashboard','create','edit','delete','import','export','link'];
    const nodes=new Map();for(const ph of b.storePhases||[])for(const s of ph.steps||[])nodes.set(s.name,ph.name);
    const keys=new Set(['门店','区域','姓名','合同编号','门店状态','最新进展内容','最新进展日期','风险情况备注','工程增减项备注','工程物料计划','停工天数','完成时间',...(b.basicFields||[]).map(f=>f.key||f.name),...nodes.keys()]);
    for(const row of b.stores)for(const k of Object.keys(row))if(!k.startsWith('_'))keys.add(k);
    for(const k of keys)modules.construction.fields.push({key:k,label:k,group:nodes.get(k)||(k==='工程物料计划'?'施工阶段':'基本信息与进展')});
    for(const m of ['maintenance','suppliers']){
      modules[m].actions=['view',...(m==='maintenance'?['dashboard']:[]),'create','edit','delete','import','export'];
      const fields={...labels[m]};for(const r of b[m==='maintenance'?'maintenanceRecords':'suppliers'])for(const k of Object.keys(r))if(!meta.has(k)&&!k.startsWith('_')&&!own(fields,k))fields[k]=k;
      modules[m].fields=Object.entries(fields).map(([key,label])=>({key,label,group:'明细列',readonly:key==='durationDays'}));
    }
    modules.finance.actions=['view','dashboard','edit','import','export'];
    const cols=[...labels.financeColumns,'设备费用','工程类费用小计','整体筹建费用总计'];
    for(const key of ['门店','区域','门店类型','装修形式','预估验收日期','门店已验收','已正式开业','门店面积'])modules.finance.fields.push({key:'store.'+key,label:key,group:'门店基础资料',readonly:true});
    for(const [row,title] of Object.entries(labels.financeRows))for(const col of [...cols,'_remark'])modules.finance.fields.push({key:row+'.'+col,label:title+' · '+(col==='_remark'?'金额备注':col),group:title,readonly:['工程类费用小计','整体筹建费用总计'].includes(col)||!['initQuote','initCost','changeQuote','changeCost','commissionAmount','firstPay','secondPay'].includes(row)});
    for(const col of cols)modules.finance.fields.push({key:'_suppliers.'+col,label:col+'供应商',group:'供应商关联'});
    for(const s of b.stores)for(const [row,v] of Object.entries(s._finance||{}))if(!Equipment.internalKeys.includes(row)&&v&&typeof v==='object')for(const col of Object.keys(v))if(!modules.finance.fields.some(f=>f.key===row+'.'+col))modules.finance.fields.push({key:row+'.'+col,label:(labels.financeRows[row]||row)+' · '+col,group:labels.financeRows[row]||'其他费用'});
    modules.settings.actions=['banner','nodes','basicFields'];modules.promotion.pending=true;
    const options=new Map();
    for(const s of b.stores)options.set('c:'+s._syncId,{id:'c:'+s._syncId,name:s['门店']||'未命名筹建门店',region:s['区域']||'',constructionId:s._syncId});
    for(const s of i.tables.stores.rows){const found=s.constructionId&&options.get('c:'+s.constructionId);if(found){found.storeId=s.id;continue;}options.set('s:'+s.id,{id:'s:'+s.id,name:s.values.C||'未命名门店',region:s.values.G||'',storeId:s.id});}
    return {modules,actions:P.actions,regions:[...new Set([...options.values()].map(s=>s.region).filter(Boolean))].sort(),stores:[...options.values()]};
  }
  function init(){
    const d=readAuth();if(d.authorization?.format===1)return;
    const backup=file+'.before-permissions-'+Date.now();fs.copyFileSync(file,backup,fs.constants.COPYFILE_EXCL);fs.chmodSync(backup,0o600);
    const cat=catalog(),templates=Object.entries(P.roleNames).filter(([k])=>k!=='superadmin').map(([id,name])=>({id,name,permissions:P.legacy(id,cat)}));
    for(const a of d.accounts)if(a.role!=='superadmin')a.permissions=P.legacy(a.role==='guest'?'visitor':a.role,cat);
    d.authorization={format:1,revision:1,templates,audit:[{at:new Date().toISOString(),actor:'系统迁移',action:'按原角色生成账号权限快照'}]};write(d);
  }
  function user(account){
    if(!account)return null;const d=readAuth(),a=d.accounts.find(x=>x.username===account.username);if(!a)return null;
    return {username:a.username,role:a.role,permissions:a.role==='superadmin'?null:P.copy(a.permissions||P.empty()),permissionRevision:revision(a)};
  }
  function revision(a){return crypto.createHash('sha256').update(JSON.stringify([a.username,a.role,a.permissions||null])).digest('hex');}
  function requireAction(u,m,a){if(!u)fail(401,'请重新登录');if(!P.can(u,m,a))fail(403,'没有“'+P.modules[m]+' · '+P.actions[a]+'”权限');}
  function validate(p){
    const cat=catalog(),out=P.empty();if(!p||typeof p!=='object')fail(400,'请设置账号权限');
    for(const [m,def] of Object.entries(cat.modules)){
      const g=p.modules?.[m]||{},actions=g.actions||[];if(!Array.isArray(actions)||actions.some(a=>!def.actions.includes(a)))fail(400,'权限操作无效');
      out.modules[m].actions=[...new Set(actions)];
      for(const f of def.fields){const n=g.fields?.[f.key]??0;if(![0,1,2].includes(n))fail(400,'字段权限无效');out.modules[m].fields[f.key]=f.readonly?Math.min(1,n):n;}
      if(actions.some(a=>['edit','create','delete','batchEdit','batchDelete','export','schema','import','link'].includes(a))&&!actions.includes('view'))fail(400,def.label+'：操作权限需要先开通查看明细');
      if(m==='construction'&&actions.includes('create')&&!actions.includes('link'))fail(400,'新增筹建门店需要同时开通关联合同权限');
    }
    const scope=p.scope;if(!scope||!['all','regions','stores'].includes(scope.mode))fail(400,'请选择数据范围');
    for(const k of ['regions','stores'])if(!Array.isArray(scope[k])||scope[k].length>5000||scope[k].some(v=>typeof v!=='string'||v.length>300))fail(400,'数据范围无效');
    out.scope={mode:scope.mode,regions:[...new Set(scope.regions)],stores:[...new Set(scope.stores)]};
    if(scope.mode!=='all'&&!out.scope[scope.mode].length)fail(400,'指定范围至少选择一项');
    return out;
  }
  function admin(u){if(u?.role!=='superadmin')fail(u?403:401,'只有超级管理员可以管理账号和权限模板');}
  function overview(u){admin(u);const d=readAuth();return {revision:d.authorization.revision,catalog:catalog(),templates:d.authorization.templates,accounts:d.accounts.map(a=>({username:a.username,role:a.role,createdAt:a.createdAt,permissions:a.permissions,templateName:a.templateName})),audit:d.authorization.audit.slice(-100).reverse()};}
  function change(u,body){
    admin(u);const d=readAuth();if(body.revision!==d.authorization.revision)fail(409,'账号权限已被更新，请刷新后再修改');
    const {action}=body;let detail={};
    if(action==='templateSave'){
      const name=String(body.name||'').trim();if(!name||name.length>50)fail(400,'请填写 1—50 字模板名称');
      const old=body.id&&d.authorization.templates.find(t=>t.id===body.id);if(body.id&&!old)fail(404,'模板不存在');
      if(d.authorization.templates.some(t=>t.name===name&&t!==old))fail(409,'模板名称已存在');
      const t={id:old?.id||crypto.randomUUID(),name,permissions:validate(body.permissions)};if(old)d.authorization.templates[d.authorization.templates.indexOf(old)]=t;else d.authorization.templates.push(t);detail={template:t.name,before:old||null,after:t};
    }else if(action==='templateDelete'){
      const t=d.authorization.templates.find(t=>t.id===body.id);if(!t)fail(404,'模板不存在');d.authorization.templates=d.authorization.templates.filter(t=>t.id!==body.id);detail={template:t.name,before:t};
    }else if(action==='accountSave'){
      const name=String(body.username||'').trim();if(!/^[^\s<>"'\\/]{1,80}$/.test(name))fail(400,'账号名称格式无效');
      const old=d.accounts.find(a=>a.username===name);if(body.create&&old)fail(409,'账号已存在');if(!body.create&&!old)fail(404,'账号不存在');if(old?.role==='superadmin')fail(403,'超级管理员保留全部权限，不能在此降权');
      const permissions=validate(body.permissions);if(body.create&&(typeof body.password!=='string'||body.password.length<6||body.password.length>200))fail(400,'密码需为 6—200 位');
      const account=old||{username:name,password:body.password,role:'custom',createdAt:new Date().toISOString()};
      detail={username:name,before:old?.permissions||null,after:permissions};account.permissions=permissions;account.templateName=String(body.templateName||'自定义').slice(0,50);if(!old)d.accounts.push(account);
    }else if(action==='accountDelete'){
      const a=d.accounts.find(a=>a.username===body.username);if(!a)fail(404,'账号不存在');if(a.role==='superadmin')fail(403,'不能删除超级管理员');d.accounts=d.accounts.filter(a=>a!==undefined&&a.username!==body.username);detail={username:body.username};
    }else fail(400,'操作无效');
    d.authorization.revision++;d.authorization.audit.push({at:new Date().toISOString(),actor:u.username,action,...detail});write(d);return overview(u);
  }
  function scopeMaps(u,b,i){
    const s=u?.permissions?.scope||{mode:'all'},all=u?.role==='superadmin'||s.mode==='all';
    const cids=new Set(),ids=new Set();
    for(const row of b.stores)if(all||s.mode==='regions'&&s.regions.includes(row['区域'])||s.mode==='stores'&&(s.stores.includes('c:'+row._syncId)||s.stores.includes('s:'+row._contractLink?.storeRowId)))cids.add(row._syncId);
    for(const row of i.tables.stores.rows)if(all||cids.has(row.constructionId)||s.mode==='regions'&&s.regions.includes(row.values.G)||s.mode==='stores'&&s.stores.includes('s:'+row.id)){ids.add(row.id);if(row.constructionId)cids.add(row.constructionId);}
    const contracts=new Set();for(const row of i.tables.stores.rows)if(ids.has(row.id)){if(row.contractId)contracts.add(row.contractId);else if(row.values.E){const matches=i.tables.contracts.rows.filter(c=>c.values.C===row.values.E);if(matches.length===1)contracts.add(matches[0].id);}}
    for(const row of b.stores)if(cids.has(row._syncId)&&row._contractLink?.contractId)contracts.add(row._contractLink.contractId);
    return {all,cids,ids,contracts};
  }
  function hasRecord(u,m,row,b,i){if(u?.role==='superadmin'||u?.permissions?.scope?.mode==='all')return true;const s=scopeMaps(u,b,i);if(s.all||m==='suppliers')return true;
    if(m==='construction'||m==='finance')return s.cids.has(row._syncId);
    if(m==='stores')return s.ids.has(row.id);
    if(m==='contracts')return s.contracts.has(row.id);
    if(m==='maintenance')return u.permissions.scope.mode==='regions'?u.permissions.scope.regions.includes(row.storeArea):b.stores.some(r=>s.cids.has(r._syncId)&&r['门店']===row.storeName)||i.tables.stores.rows.some(r=>s.ids.has(r.id)&&r.values.C===row.storeName);
    return false;
  }
  const visible=(u,m)=>P.can(u,m,'view');
  function filterBusiness(u,d){
    if(u?.role==='superadmin')return d;const i=services.independent.get(),out={_sync:d._sync,stores:[],suppliers:[],maintenanceRecords:[],basicFields:[],storePhases:[]};
    out.basicFields=(d.basicFields||[]).filter(f=>P.can(u,'settings','basicFields')||P.level(u,'construction',f.key||f.name)>0);
    out.storePhases=(d.storePhases||[]).map(p=>({...p,steps:p.steps.filter(s=>P.can(u,'settings','nodes')||P.level(u,'construction',s.name)>0)})).filter(p=>p.steps.length);
    for(const r of d.stores){if(!hasRecord(u,'construction',r,d,i))continue;if(!visible(u,'construction')&&!visible(u,'finance')&&!visible(u,'maintenance'))continue;
      const row={_syncId:r._syncId};
      if(r._contractLink)row._permissionLinked=true;
      for(const [k,v] of Object.entries(r))if(!k.startsWith('_')&&P.level(u,'construction',k)>0&&visible(u,'construction'))row[k]=P.copy(v);
      if(P.can(u,'construction','link')&&r._contractLink)row._contractLink=P.copy(r._contractLink);
      if(visible(u,'finance')){const calc=require('./permission-finance')(r);row._permissionFinance={values:{},info:{}};for(const [key,n] of Object.entries(u.permissions.modules.finance.fields)){if(n<1)continue;const [type,col]=key.split('.');if(type==='store')row._permissionFinance.info[col]=r[col]??'';else if(type!=='_suppliers'&&col!=='_remark')row._permissionFinance.values[key]=calc.value(type,col);}
        row._finance={};for(const [key,vals] of Object.entries(r._finance||{}))if(!Equipment.internalKeys.includes(key)&&vals&&typeof vals==='object'){const kept=Object.fromEntries(Object.entries(vals).filter(([col])=>P.level(u,'finance',key+'.'+col)>0));if(Object.keys(kept).length)row._finance[key]=kept;}
        // Keep authorized row containers so a first value is sent as a leaf patch,
        // never as a replacement of a row containing hidden fees.
        for(const [key,n] of Object.entries(u.permissions.modules.finance.fields)){const type=key.split('.')[0];if(n>0&&(own(labels.financeRows,type)||type==='_suppliers'))row._finance[type]||={};}
        const payAccess={firstPay:P.level(u,'finance','firstPay.设备费用')>0,secondPay:P.level(u,'finance','secondPay.设备费用')>0,unpaid:P.level(u,'finance','unpaid.设备费用')>0};
        for(const mode of ['init','change']){const cfg=Equipment.section(mode),cost=P.level(u,'finance',cfg.cost+'.设备费用')>0,quote=P.level(u,'finance',cfg.quote+'.设备费用')>0;
          if(Equipment.active(r._finance,mode)&&(cost||quote||Object.values(payAccess).some(Boolean)))row._finance[cfg.key]=Equipment.project(r._finance[cfg.key],cost,quote);
        }
        Object.assign(row._finance,Equipment.projectPayments(r._finance||{},payAccess));
        if(payAccess.unpaid)row._permissionFinance.equipmentUnpaid=Equipment.unpaidMap(r._finance||{});
      }
      out.stores.push(row);
    }
    for(const [m,section] of [['suppliers','suppliers'],['maintenance','maintenanceRecords']])if(visible(u,m))out[section]=d[section].filter(r=>hasRecord(u,m,r,d,i)).map(r=>{let values=r;if(m==='maintenance'&&r.reportDate&&r.completeDate&&P.level(u,m,'durationDays')>0){const start=I.day(r.reportDate),end=I.day(r.completeDate);if(start!==null&&end!==null)values={...r,durationDays:Math.max(0,end-start)};}return Object.fromEntries(Object.entries(values).filter(([k])=>meta.has(k)||P.level(u,m,k)>0));});
    return out;
  }
  function filterIndependent(u,d){
    if(u?.role==='superadmin')return d;const b=services.sync.get(),out={format:d.format,revision:d.revision,associationRevision:d.associationRevision,tables:{}};
    for(const m of ['contracts','stores']){
      const t=d.tables[m],cols=t.columns.filter(c=>P.level(u,m,c.id)>0);out.tables[m]={schemaVersion:t.schemaVersion,columns:visible(u,m)?cols:[],rows:[]};
      if(!visible(u,m))continue;
      out.tables[m].rows=t.rows.filter(r=>hasRecord(u,m,r,b,d)).map(r=>{
        const row={id:r.id,version:r.version,values:{},displayValues:{}};for(const c of cols){if(own(r.values,c.id))row.values[c.id]=P.copy(r.values[c.id]);row.displayValues[c.id]=I.value(d,m,r,c);}
        for(const k of ['constructionCreatedOrder','constructionCreatedAt','manualSequence','constructionId','contractId'])if(own(r,k))row[k]=r[k];
        if(m==='contracts')row.contractSummary={storeName:P.level(u,m,'AC')?r.contractSummary?.storeName:'',status:P.level(u,m,'AD')?r.contractSummary?.status:'',stores:[],projects:[],candidates:[],issues:[]};
        return row;
      });
    }return out;
  }
  function authorizeIndependent(u,body){
    const {business:b,independent:i}=sources(),m=body?.table;if(!['contracts','stores'].includes(m))fail(400,'明细模块无效');
    const action=({record:body.id?'edit':'create',delete:'delete',batchRecord:'batchEdit',batchDelete:'batchDelete',schema:'schema'})[body.action];if(!action)fail(400,'操作无效');requireAction(u,m,action);
    const rows=body.rows?body.rows.map(r=>i.tables[m].rows.find(x=>x.id===r.id)):body.id?[i.tables[m].rows.find(r=>r.id===body.id)]:[];
    for(const row of rows)if(!row||!hasRecord(u,m,row,b,i))fail(403,'该记录不在账号授权范围内');
    if(!rows.length&&action==='create'&&u.role!=='superadmin'&&u.permissions.scope.mode!=='all'){
      if(m==='contracts')fail(403,'受限范围账号不能新增尚未关联门店的签约记录');
      const row={id:'new',values:body.values||{}};if(!hasRecord(u,m,row,b,{...i,tables:{...i.tables,stores:{...i.tables.stores,rows:[...i.tables.stores.rows,row]}}}))fail(403,'新增门店不在账号授权范围内');
    }
    if(body.values)for(const [k,v] of Object.entries(body.values))if(P.level(u,m,k)<2&&(!rows.length||rows.some(r=>!C.equal(r.values[k]??'',v))))fail(403,'没有修改该字段的权限：'+(i.tables[m].columns.find(c=>c.id===k)?.label||k));
    if(body.contractId!==undefined&&rows.some(r=>(r.contractId||null)!==(body.contractId||null))&&P.level(u,m,'E')<2)fail(403,'没有修改合同关联的权限');
    if(m==='stores'&&body.contractId!==undefined&&(!rows.length||rows.some(r=>(r.contractId||null)!==(body.contractId||null))))requireAction(u,'stores','link');
    if(body.contractId&&u.role!=='superadmin'&&!scopeMaps(u,b,i).all&&!scopeMaps(u,b,i).contracts.has(body.contractId))fail(403,'合同不在账号授权范围内');
    if(m==='stores'&&body.values?.G!==undefined&&u.role!=='superadmin'&&u.permissions.scope.mode==='regions'&&!u.permissions.scope.regions.includes(body.values.G))fail(403,'不能将门店移出授权区域');
    if(m==='contracts'&&body.values&&['B','C','E','S','T'].some(k=>own(body.values,k))&&u.role!=='superadmin'&&!scopeMaps(u,b,i).all){
      for(const row of rows){const linked=i.tables.stores.rows.filter(s=>s.contractId===row.id||s.values.E&&s.values.E===row.values.C);if(linked.some(s=>!hasRecord(u,'stores',s,b,i))||b.stores.some(s=>s._contractLink?.contractId===row.id&&!hasRecord(u,'construction',s,b,i)))fail(403,'此合同还关联范围外门店，请由有完整门店权限的账号处理');}
    }
  }
  function authorizeSync(u,current,body,linkage=false){
    if(!u)fail(401,'请重新登录');if(u.role==='superadmin')return;
    const i=services.independent.get(),counts={};C.validate(body.changes);
    for(const op of body.changes){
      if(op.kind==='setting'){requireAction(u,'settings',op.section==='basicFields'?'basicFields':'nodes');continue;}
      let m=op.section==='stores'?'construction':op.section==='maintenanceRecords'?'maintenance':'suppliers';
      if(m==='construction'&&op.kind==='set'&&op.path[0]==='_finance')m='finance';
      const old=current[op.section].find(r=>r._syncId===op.id);if(old&&!hasRecord(u,m,old,current,i))fail(403,'门店或记录不在账号授权范围内');
      const action=op.kind==='add'?'create':op.kind==='remove'?'delete':'edit';if(body.intent==='import')requireAction(u,m,'import');else requireAction(u,m,action);
      (counts[m+':'+action]||(counts[m+':'+action]=new Set())).add(op.id);
      if(op.kind==='add'){
        if(m==='construction'&&!scopeMaps(u,current,i).all){const s=u.permissions.scope;if(s.mode!=='regions'||!s.regions.includes(op.after['区域']))fail(403,'新增门店不在授权区域内');}
        if(m==='maintenance'&&!hasRecord(u,m,op.after,current,i))fail(403,'报修门店不在授权范围内');
        for(const [k,v] of Object.entries(op.after))if(!meta.has(k)&&!(k==='_finance'&&C.equal(v,{}))&&!(m==='maintenance'&&k==='durationDays')&&P.level(u,m,k)<2)fail(403,'无权填写字段：'+k);
      }else if(op.kind==='set'){
        if(op.path[0]==='_contractLink'&&linkage){requireAction(u,'construction','link');continue;}
        if(meta.has(op.path[0])||op.path[0].startsWith('_')&&m!=='finance')fail(403,'不能修改内部关联字段');
        if(m==='finance'){
          const paths=[];function walk(v,p){if(v&&typeof v==='object'&&!Array.isArray(v)&&!Equipment.internalKeys.includes(p[0])){for(const [k,x] of Object.entries(v))walk(x,[...p,k]);}else paths.push(p);}
          if(op.path.length<3){if(op.before.exists)walk(op.before.value,op.path.slice(1));if(op.after.exists)walk(op.after.value,op.path.slice(1));}else paths.push(op.path.slice(1));
          for(const p of paths){
            const mode=p[0]===Equipment.key?'init':p[0]===Equipment.section('change').key?'change':null;
            const payRow=Object.keys(Equipment.paymentKeys).find(k=>Equipment.paymentKeys[k]===p[0]);
            if(mode){const cfg=Equipment.section(mode);if(p.length!==1||P.level(u,m,cfg.cost+'.设备费用')<2||P.level(u,m,cfg.quote+'.设备费用')<2)fail(403,'修改设备明细需要对应成本和报价的编辑权限');}
            else if(payRow){if(p.length>2||P.level(u,m,payRow+'.设备费用')<2)fail(403,'没有此设备付款项目的修改权限');}
            else if(p.length!==2||P.level(u,m,p.join('.'))<2)fail(403,'无权修改此结算费用');
          }
        }else if(!(m==='maintenance'&&op.path[0]==='durationDays'&&P.level(u,m,'completeDate')>=2)&&P.level(u,m,op.path[0])<2)fail(403,'无权修改字段：'+op.path[0]);
        if(m==='construction'&&op.path[0]==='工程物料计划'&&P.level(u,m,'工程项目启动会完成以及物料下单')<2)fail(403,'没有修改物料计划节点的权限');
        if(m==='construction'&&op.path[0]==='区域'&&u.permissions.scope.mode==='regions'&&!u.permissions.scope.regions.includes(op.after.value))fail(403,'不能将门店移出授权区域');
        if(m==='maintenance'&&['storeName','storeArea'].includes(op.path[0])){const next={...old};for(const c of body.changes)if(c.section===op.section&&c.id===op.id&&c.kind==='set'&&['storeName','storeArea'].includes(c.path[0]))next[c.path[0]]=c.after.exists?c.after.value:undefined;if(!hasRecord(u,m,next,current,i))fail(403,'不能将维保记录移出授权范围');}
      }else if(old){
        // Delete baselines contain only fields the account was allowed to read.
        const projected=filterBusiness(u,current)[op.section].find(r=>r._syncId===op.id);
        if(!C.equal(projected,op.before))fail(409,'记录已更新，请刷新后再删除');op.before=P.copy(old);
      }
    }
    for(const [k,ids] of Object.entries(counts))if(ids.size>1){const [m,a]=k.split(':');if(a==='edit'&&['contracts','stores'].includes(m))requireAction(u,m,'batchEdit');if(a==='delete'&&['contracts','stores'].includes(m))requireAction(u,m,'batchDelete');}
  }
  function deriveSync(before,after){
    for(const row of after.stores){
      const old=before.stores.find(s=>s._syncId===row._syncId);
      for(const mode of ['init','change'])if(Equipment.active(old?._finance,mode)&&!Equipment.active(row._finance,mode))fail(400,'已使用设备明细，请通过修改设备数量和单价调整金额');
      for(const payRow of Object.keys(Equipment.paymentKeys))if(Equipment.paymentsActive(old?._finance,payRow)&&!Equipment.paymentsActive(row._finance,payRow))fail(400,'请在设备付款明细中调整付款，不能移除付款明细');
      if(row._finance)try{Equipment.reconcile(row._finance);}catch(e){fail(400,e.message);}
    }
    const phases=after.storePhases||[],phase=name=>phases.find(p=>p.name===name)?.steps||[],done=(r,name,last=false)=>{const steps=phase(name);return steps.length&&r[steps[last?steps.length-1:0].name];};
    const nodes=phases.flatMap(p=>p.steps.map(s=>s.name));
    for(const row of after.stores){const old=before.stores.find(s=>s._syncId===row._syncId);if(!old||row['门店状态']==='已弃店'||C.equal(row['门店状态'],old['门店状态'])&&!nodes.some(k=>!C.equal(row[k],old[k])))continue;
      let status='选址中';if(done(row,'开业阶段',true))status='已完成';else if(done(row,'整改阶段',true))status='待开业';else if(done(row,'整改阶段'))status='整改中';else for(const [name,value] of [['施工阶段','施工中'],['施工前准备阶段','施工前准备中'],['设计阶段','设计中']])if(phase(name).some(s=>row[s.name])){status=value;break;}
      row['门店状态']=status;if(status==='已完成'&&!row['完成时间'])row['完成时间']=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());else if(old['门店状态']==='已完成'&&status!=='已完成')delete row['完成时间'];
    }
    for(const row of after.maintenanceRecords){if(!row.reportDate||!row.completeDate)continue;const a=I.day(row.reportDate),b=I.day(row.completeDate);if(a!==null&&b!==null)row.durationDays=Math.max(0,b-a);}
  }
  function monthly(u,mode,status,source,recruiter){requireAction(u,'contracts','dashboard');const {business:b,independent:i}=sources();const t={...i.tables.contracts,rows:i.tables.contracts.rows.filter(r=>hasRecord(u,'contracts',r,b,i))};return I.monthlyContracts(t,mode,status,source,recruiter);}
  function contractOptions(u){requireAction(u,'stores','link');const {business:b,independent:i}=sources();return i.tables.contracts.rows.filter(r=>hasRecord(u,'contracts',r,b,i)).map(r=>({id:r.id,values:{A:r.values.A,B:r.values.B,C:r.values.C,E:r.values.E}}));}
  function equipmentTemplate(u,mode='init'){requireAction(u,'finance','view');const cfg=Equipment.section(mode),cost=P.level(u,'finance',cfg.cost+'.设备费用')>0,quote=P.level(u,'finance',cfg.quote+'.设备费用')>0;if(!cost&&!quote)fail(403,'没有设备费用查看权限');return {items:Equipment.project(require('./equipment-catalog'),cost,quote)};}
  function exportData(u,m){
    requireAction(u,m,'export');requireAction(u,m,'view');const {business:b,independent:i}=sources(),fields=catalog().modules[m]?.fields.filter(f=>P.level(u,m,f.key)>0)||[];
    const headers=fields.map(f=>f.label);let rows;
    if(['contracts','stores'].includes(m))rows=i.tables[m].rows.filter(r=>hasRecord(u,m,r,b,i)).map(r=>fields.map(f=>I.value(i,m,r,i.tables[m].columns.find(c=>c.id===f.key))));
    else if(m==='finance')rows=b.stores.filter(r=>hasRecord(u,m,r,b,i)).map(r=>{const calc=require('./permission-finance')(r);return fields.map(f=>{const [type,col]=f.key.split('.');return type==='store'?r[col]??'':type==='_suppliers'||col==='_remark'?r._finance?.[type]?.[col]??'':calc.value(type,col);});});
    else {const section={construction:'stores',maintenance:'maintenanceRecords',suppliers:'suppliers'}[m];if(!section)fail(400,'模块不能导出');rows=b[section].filter(r=>hasRecord(u,m,r,b,i)).map(r=>fields.map(f=>r[f.key]??''));}
    const result={headers,rows:rows.map(row=>row.map(v=>v&&typeof v==='object'?JSON.stringify(v):v))};
    if(m==='finance'){
      const access={firstPay:P.level(u,m,'firstPay.设备费用')>0,secondPay:P.level(u,m,'secondPay.设备费用')>0,unpaid:P.level(u,m,'unpaid.设备费用')>0};
      const allowed=b.stores.filter(r=>hasRecord(u,m,r,b,i)).map(r=>({...r,'门店':P.level(u,m,'store.门店')>0?r['门店']:''}));
      for(const mode of ['init','change']){const cfg=Equipment.section(mode),cost=P.level(u,m,cfg.cost+'.设备费用')>0,quote=P.level(u,m,cfg.quote+'.设备费用')>0;if(cost||quote||Object.values(access).some(Boolean))result[mode==='init'?'equipment':'equipmentChanges']=Equipment.sheet(allowed,cost,quote,mode,access);}
    }
    return result;
  }
  function dashboard(u,m){requireAction(u,m,'dashboard');const {business:b,independent:i}=sources();let rows,key;
    if(m==='maintenance'){rows=b.maintenanceRecords.filter(r=>hasRecord(u,m,r,b,i));key='maintenanceType';}
    else if(m==='stores'){rows=i.tables.stores.rows.filter(r=>hasRecord(u,m,r,b,i)).map(r=>({status:r.values.V||'未填写'}));key='status';}
    else {rows=b.stores.filter(r=>hasRecord(u,'construction',r,b,i));key='门店状态';}
    const groups={};for(const r of rows){const v=r[key]||'未填写';groups[v]=(groups[v]||0)+1;}return {total:rows.length,groups};
  }
  init();return {revision,equipmentTemplate,contractOptions,exportData,monthly,dashboard,deriveSync,catalog,user,requireAction,overview,change,validate,hasRecord,scopeMaps,filterBusiness,filterIndependent,authorizeIndependent,authorizeSync,sources,admin,write};
};
