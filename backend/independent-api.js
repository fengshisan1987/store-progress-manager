'use strict';
const path=require('path');
module.exports=function(app,readAuthData,services={}){
  const store=services.independent||require('./independent-store')(path.join(__dirname,'independent-data.json'));
  const sessions=require('./auth-session')(path.join(__dirname,'auth-sessions.json'),readAuthData);
  const {issue,user}=sessions;
  app.get('/api/auth/session',(req,res)=>{
    res.setHeader('Cache-Control','no-store');const session=sessions.resolve(req);
    if(!session)return res.status(401).json({success:false,message:'登录已过期，请重新登录'});
    res.json({success:true,...session,user:services.permissions?services.permissions.user(session.user):session.user});
  });
  app.post('/api/auth/logout',(req,res)=>{
    try{sessions.logout(req,res);res.json({success:true});}
    catch(e){res.status(503).json({success:false,message:'退出登录失败，请重试'});}
  });
  app.use('/api/independent',(req,res,next)=>{
    res.setHeader('Cache-Control','no-store');const account=user(req);
    if(!account)return res.status(401).json({message:'请重新登录后进入明细页面'});
    if(services.permissions?!['contracts','stores'].some(m=>require('../permissions-core').can(account,m,'view')||require('../permissions-core').can(account,m,'dashboard')):!['superadmin','admin'].includes(account.role))return res.status(403).json({message:'签约和门店明细仅向超级管理员、管理员开放'});
    req.independentRole=account.role;req.permissionUser=account;next();
  });
  app.get('/api/independent',(req,res)=>{try{res.json({success:true,role:req.independentRole,data:services.permissions?services.permissions.filterIndependent(req.permissionUser,store.get()):store.get()});}catch(e){res.status(500).json({message:'独立数据读取失败，请稍后重试'});}});
  app.post('/api/independent',(req,res)=>{try{services.permissions?.authorizeIndependent(req.permissionUser,req.body);const data=store.save(req.body,services.permissions?'superadmin':req.independentRole);res.json({success:true,role:req.independentRole,data:services.permissions?services.permissions.filterIndependent(req.permissionUser,data):data});}catch(e){res.status(e.status||500).json({message:e.status?e.message:'保存失败，原数据未覆盖，请稍后重试'});}});
  if(services.save){
    app.use('/api/construction-links',(req,res,next)=>{
      res.setHeader('Cache-Control','no-store');req.linkUser=user(req);
      if(!req.linkUser)return res.status(401).json({message:'请重新登录后选择合同并保存'});
      if(services.permissions?!require('../permissions-core').can(req.linkUser,'construction','link'):!['superadmin','admin','engineer'].includes(req.linkUser.role))return res.status(403).json({message:'当前账号没有管理筹建门店的权限'});
      next();
    });
    const respond=fn=>(req,res)=>{try{const result=fn(req);if(result.data&&services.permissions)result.data=services.permissions.filterBusiness(req.linkUser,result.data);res.json({success:true,...result});}catch(e){res.status(e.status||503).json({success:false,message:e.status?e.message:'关联保存结果尚未确认，请重试；不会重复生成记录'});}};
    app.get('/api/construction-links/contracts',respond(req=>services.contracts(req.query.q,req.linkUser)));
    app.get('/api/construction-links/contracts/:id/stores',respond(req=>services.choices(req.params.id,req.linkUser)));
    app.get('/api/construction-links/stores/:id',respond(req=>services.current(req.params.id,req.linkUser)));
    app.post('/api/construction-links/save',respond(req=>services.save(req.body,req.linkUser)));
  }
  return {...sessions,issue,user};
};
