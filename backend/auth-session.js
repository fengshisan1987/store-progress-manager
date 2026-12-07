'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const COOKIE='jd_session',TTL=12*3600000;
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
module.exports=function(file,readAuthData,now=Date.now){
  let sessions={};
  try{const data=JSON.parse(fs.readFileSync(file,'utf8'));if(data.format!==1||!data.sessions||typeof data.sessions!=='object')throw Error('Invalid session file');sessions=data.sessions;}
  catch(e){if(e.code!=='ENOENT')throw e;}
  function persist(){
    for(const key of Object.keys(sessions))if(sessions[key].expires<=now())delete sessions[key];
    const temp=file+'.tmp-'+crypto.randomBytes(8).toString('hex');
    try{fs.writeFileSync(temp,JSON.stringify({format:1,sessions}),{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
    finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
  }
  function cookie(req){
    const part=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='));
    return part?part.slice(COOKIE.length+1):'';
  }
  function bearer(req){return (req.headers.authorization||'').replace(/^Bearer /,'');}
  function token(req){return cookie(req)||bearer(req);}
  function resolve(req){
    const value=token(req);if(!/^[a-f0-9]{64}$/.test(value))return null;
    const session=sessions[hash(value)];if(!session||session.expires<=now())return null;
    const account=readAuthData().accounts.find(a=>a.username===session.username);
    if(!account||session.passwordHash!==hash(account.password))return null;
    return {user:{username:account.username,role:account.role,...(readAuthData().authorization?{permissions:account.permissions||null,permissionRevision:readAuthData().authorization.revision}:{})},expiresAt:session.expires};
  }
  function issue(account){
    const value=crypto.randomBytes(32).toString('hex'),key=hash(value);
    sessions[key]={username:account.username,passwordHash:hash(account.password),expires:now()+TTL};
    try{persist();}catch(e){delete sessions[key];throw e;}return value;
  }
  function setCookie(req,res,value){
    const expires=value?sessions[hash(value)]?.expires:0;
    res.setHeader('Set-Cookie',COOKIE+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+Math.max(0,Math.floor(((expires||0)-now())/1000))+(req.secure?'; Secure':''));
    res.setHeader('Cache-Control','no-store');
  }
  function logout(req,res){
    const before={...sessions};
    for(const value of [cookie(req),bearer(req)])if(value)delete sessions[hash(value)];
    try{persist();}catch(e){sessions=before;throw e;}setCookie(req,res,'');
  }
  return {issue,resolve,user:req=>resolve(req)?.user||null,setCookie,logout};
};
