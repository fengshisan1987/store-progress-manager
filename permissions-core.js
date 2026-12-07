(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.PermissionCore=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const modules={promotion:'推广信息',contracts:'签约信息',stores:'门店信息',construction:'筹建门店进度',maintenance:'维保记录',finance:'工程结算',suppliers:'供应商管理',settings:'系统设置'};
  const actions={view:'查看明细',dashboard:'查看看板',create:'新增',edit:'修改',delete:'删除',batchEdit:'批量修改',batchDelete:'批量删除',import:'导入',export:'导出',schema:'列规则设置',link:'关联合同（可检索合同编号、客户姓名、签约日期）',banner:'重要事项提醒',nodes:'节点设置',basicFields:'基本字段设置'};
  const roleNames={superadmin:'超级管理员',admin:'筹建管理员',engineer:'工程管理员',finance_guest:'工程访客',visitor:'访客'};
  const copy=x=>JSON.parse(JSON.stringify(x));
  const empty=()=>({modules:Object.fromEntries(Object.keys(modules).map(k=>[k,{actions:[],fields:{}}])),scope:{mode:'all',regions:[],stores:[]}});
  const grant=p=>p?.permissions||p;
  const superuser=p=>p?.role==='superadmin';
  function can(p,m,a='view'){return superuser(p)||!!grant(p)?.modules?.[m]?.actions?.includes(a);}
  function level(p,m,key){return superuser(p)?2:Number(grant(p)?.modules?.[m]?.fields?.[key]||0);}
  function field(p,m,key,edit=false){return can(p,m,edit?'edit':'view')&&level(p,m,key)>=(edit?2:1);}
  function legacy(role,catalog){
    const p=empty(),editor=['superadmin','admin','engineer'].includes(role),full=role==='superadmin';
    if(!Object.prototype.hasOwnProperty.call(roleNames,role))return p;
    function allow(m,list,n=1){p.modules[m].actions=list;p.modules[m].fields=Object.fromEntries((catalog.modules[m]?.fields||[]).map(f=>[f.key,f.readonly?Math.min(1,n):n]));}
    const crud=['view','dashboard','create','edit','delete','batchEdit','batchDelete','export'];
    allow('construction',['view','dashboard',...(editor?['create','edit','link']:[]),...(full||role==='admin'?['delete','export']:[])],editor?2:1);
    if(full||role==='admin')for(const m of ['contracts','stores'])allow(m,[...crud,...(m==='stores'?['link']:[]),...(full?['schema']:[])],2);
    if(editor||role==='finance_guest'){
      allow('finance',['view','dashboard',...(full||role==='engineer'?['edit']:[]),...(editor?['export']:[])],full||role==='engineer'?2:1);
      allow('suppliers',['view',...(full?['create','edit','delete']:[]),...(editor?['export']:[])],full?2:1);
    }
    if(full||role==='engineer'||role==='finance_guest')allow('maintenance',['view','dashboard',...(full||role==='engineer'?['create','edit','delete','export']:[])],role==='finance_guest'?1:2);
    if(full){allow('settings',['banner','nodes','basicFields']);for(const m of ['construction','finance','suppliers','maintenance'])p.modules[m].actions.push('import');}
    return p;
  }
  return {modules,actions,roleNames,empty,copy,can,level,field,legacy};
});
