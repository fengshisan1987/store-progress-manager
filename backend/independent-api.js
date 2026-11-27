'use strict';
const crypto=require('crypto'),path=require('path');
module.exports=function(app,readAuthData){
  const store=require('./independent-store')(path.join(__dirname,'independent-data.json')),sessions=new Map();
  const issue=account=>{const token=crypto.randomBytes(32).toString('hex');for(const [key,s] of sessions)if(s.expires<Date.now())sessions.delete(key);sessions.set(token,{username:account.username,passwordHash:crypto.createHash('sha256').update(account.password).digest('hex'),expires:Date.now()+12*3600000});return token;};
  app.use('/api/independent',(req,res,next)=>{
    res.setHeader('Cache-Control','no-store');const token=(req.headers.authorization||'').replace(/^Bearer /,'');const session=sessions.get(token);
    const user=session&&readAuthData().accounts.find(a=>a.username===session.username);
    if(!user||session.expires<Date.now()||session.passwordHash!==crypto.createHash('sha256').update(user.password).digest('hex'))return res.status(401).json({message:'请重新登录后进入明细页面'});
    if(!['superadmin','admin'].includes(user.role))return res.status(403).json({message:'签约和门店明细仅向超级管理员、管理员开放'});
    req.independentRole=user.role;next();
  });
  app.get('/api/independent',(req,res)=>{try{res.json({success:true,role:req.independentRole,data:store.get()});}catch(e){res.status(500).json({message:'独立数据读取失败，请稍后重试'});}});
  app.post('/api/independent',(req,res)=>{try{res.json({success:true,role:req.independentRole,data:store.save(req.body,req.independentRole)});}catch(e){res.status(e.status||500).json({message:e.status?e.message:'保存失败，原数据未覆盖，请稍后重试'});}});
  return {issue};
};
