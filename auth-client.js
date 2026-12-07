(function(){
  'use strict';
  let user=null,lastUsername='',checking=null,epoch=0,blocked=false;
  try{lastUsername=JSON.parse(localStorage.getItem('auth_current_user')||'null')?.username||'';}catch(e){}
  function cache(value){try{if(value)localStorage.setItem('auth_current_user',JSON.stringify(value));else localStorage.removeItem('auth_current_user');}catch(e){}}
  function signal(){try{localStorage.setItem('jd_auth_event',Date.now()+':'+Math.random());}catch(e){}}
  function hasDraft(){return !!(window.syncDirty?.()||window.IndependentUI?.hasUnsavedChanges?.());}
  function requireLogin(message='登录已过期，请重新登录。未保存的内容会保留。'){
    if(user)lastUsername=user.username;user=null;blocked=true;cache(null);
    window.stopSyncPolling?.();
    if(window.syncDirty?.())window.syncKeepDraft?.();
    const main=document.getElementById('mainContent');if(main)main.style.display='none';
    window.showLoginModal?.();
    const error=document.getElementById('loginError');if(error){error.textContent=message;error.style.display='block';}
    window.updateUserRoleDisplay?.();
  }
  function accept(result){
    const permissionsChanged=user&&user.permissionRevision!==undefined&&user.permissionRevision!==result.user.permissionRevision;
    const previousUser=user;
    user=result.user;lastUsername=user.username;blocked=false;
    cache({...user,expiresAt:result.expiresAt});
    // Old bearer tokens are no longer needed; all modules use the HttpOnly cookie.
    try{sessionStorage.removeItem('independent_token');localStorage.removeItem('auth_token');}catch(e){}
    window.updateUserRoleDisplay?.();
    window.PermissionUI?.apply?.();
    if(permissionsChanged)window.PermissionUI?.changed(previousUser);
  }
  async function raw(url,options={}){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{return await fetch(url,{...options,credentials:'same-origin',cache:'no-store',signal:options.signal||controller.signal});}
    finally{clearTimeout(timer);}
  }
  async function restore(){
    if(checking)return checking;const stamp=epoch;
    checking=(async()=>{
      try{
        const response=await raw('/jd-api/auth/session');
        if(stamp!==epoch)return !!user;
        if(response.status===401){requireLogin();return false;}
        if(!response.ok)throw Error('登录服务暂时不可用');
        const result=await response.json();if(stamp!==epoch)return !!user;
        if(!result.success||!result.user)throw Error('登录状态校验失败');
        if(lastUsername&&lastUsername!==result.user.username&&hasDraft()){
          requireLogin('登录账号已变化，请用原账号重新登录后保存本页内容。');return false;
        }
        accept(result);return true;
      }catch(e){
        // A network failure is not evidence that a valid session has expired.
        if(!user&&stamp===epoch)requireLogin('暂时无法确认登录状态，请检查网络后重试。');
        return false;
      }finally{checking=null;}
    })();return checking;
  }
  async function request(url,options={}){
    if(blocked){const e=Error('请重新登录后继续，未保存内容已保留');e.status=401;throw e;}
    const stamp=epoch,response=await raw(url,options);
    if(stamp!==epoch){const e=Error('登录状态已变化，请重试');e.status=409;throw e;}
    if(response.status===401){epoch++;requireLogin();signal();}
    return response;
  }
  async function login(username,password){
    if(lastUsername&&lastUsername!==username&&hasDraft())throw Error('本页有未保存内容，请先用原账号登录并保存后再切换账号。');
    epoch++;
    const response=await raw('/jd-api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
    const result=await response.json();if(!response.ok||!result.success)throw Error(result.message||'登录失败，请重试');
    const changed=!!lastUsername&&lastUsername!==result.user.username;
    accept(result);signal();return {changed,user};
  }
  async function logout(){
    const response=await raw('/jd-api/auth/logout',{method:'POST'});
    if(!response.ok)throw Error('退出登录失败，请重试');
    epoch++;requireLogin('已退出登录');signal();
  }
  async function recheck(){
    if(document.visibilityState==='hidden')return;
    const previous=user?.username,wasBlocked=blocked;
    if(await restore()){
      if(previous&&previous!==user.username){
        if(hasDraft()){requireLogin('登录账号已变化，请用原账号重新登录后保存本页内容。');return;}
        window.IndependentUI?.reset();
      }
      if(wasBlocked)await window.resumeAuthenticatedPage?.();
    }
  }
  window.SessionAuth={restore,request,login,logout,hasDraft,requireLogin,isAuthenticated:()=>!!user};
  window.addEventListener('focus',recheck);
  document.addEventListener('visibilitychange',recheck);
  window.addEventListener('storage',e=>{if(e.key==='jd_auth_event')recheck();});
  setInterval(recheck,15000);
})();
