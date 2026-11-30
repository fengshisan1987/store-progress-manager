'use strict';
const crypto=require('crypto'),path=require('path');
module.exports=function(app,readAuthData,services={}){
  const store=services.independent||require('./independent-store')(path.join(__dirname,'independent-data.json')),sessions=new Map();
  const issue=account=>{const token=crypto.randomBytes(32).toString('hex');for(const [key,s] of sessions)if(s.expires<Date.now())sessions.delete(key);sessions.set(token,{username:account.username,passwordHash:crypto.createHash('sha256').update(account.password).digest('hex'),expires:Date.now()+12*3600000});return token;};
  function user(req){
    const token=(req.headers.authorization||'').replace(/^Bearer /,''),session=sessions.get(token);
    const account=session&&readAuthData().accounts.find(a=>a.username===session.username);
    if(!account||session.expires<Date.now()||session.passwordHash!==crypto.createHash('sha256').update(account.password).digest('hex'))return null;
    return account;
  }
  app.use('/api/independent',(req,res,next)=>{
    res.setHeader('Cache-Control','no-store');const account=user(req);
    if(!account)return res.status(401).json({message:'请重新登录后进入明细页面'});
    if(!['superadmin','admin'].includes(account.role))return res.status(403).json({message:'签约和门店明细仅向超级管理员、管理员开放'});
    req.independentRole=account.role;next();
  });
  app.get('/api/independent',(req,res)=>{try{res.json({success:true,role:req.independentRole,data:store.get()});}catch(e){res.status(500).json({message:'独立数据读取失败，请稍后重试'});}});
  app.post('/api/independent',(req,res)=>{try{res.json({success:true,role:req.independentRole,data:store.save(req.body,req.independentRole)});}catch(e){res.status(e.status||500).json({message:e.status?e.message:'保存失败，原数据未覆盖，请稍后重试'});}});
  if(services.save){
    app.use('/api/construction-links',(req,res,next)=>{
      res.setHeader('Cache-Control','no-store');req.linkUser=user(req);
      if(!req.linkUser)return res.status(401).json({message:'请重新登录后选择合同并保存'});
      if(!['superadmin','admin','engineer'].includes(req.linkUser.role))return res.status(403).json({message:'当前账号没有管理筹建门店的权限'});
      next();
    });
    const respond=fn=>(req,res)=>{try{res.json({success:true,...fn(req)});}catch(e){res.status(e.status||503).json({success:false,message:e.status?e.message:'关联保存结果尚未确认，请重试；不会重复生成记录'});}};
    app.get('/api/construction-links/contracts',respond(req=>services.contracts(req.query.q,req.linkUser)));
    app.get('/api/construction-links/contracts/:id/stores',respond(req=>services.choices(req.params.id,req.linkUser)));
    app.get('/api/construction-links/stores/:id',respond(req=>services.current(req.params.id,req.linkUser)));
    app.post('/api/construction-links/save',respond(req=>services.save(req.body,req.linkUser)));
  }
  return {issue,user};
};
