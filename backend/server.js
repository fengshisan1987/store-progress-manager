const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(bodyParser.json({ limit: '10mb' }));

// 重写 /jd-api 请求为 /api，支持 Nginx 多项目共存
app.use((req, res, next) => {
    if (req.path.startsWith('/jd-api/')) {
        req.url = req.url.replace('/jd-api/', '/api/');
    }
    next();
});

const DATA_FILE = path.join(__dirname, 'data.json');
const AUTH_FILE = path.join(__dirname, 'auth.json');
const BANNER_FILE = path.join(__dirname, 'banner.json');
const constructionLinks = require('./construction-links')(__dirname);
const syncStore = constructionLinks.sync;

// 默认账号配置
const DEFAULT_ACCOUNTS = [
    { username: 'admin', password: 'admin123', role: 'superadmin', createdAt: new Date().toISOString() }
];

// 初始化认证文件
function initAuthFile() {
    if (!fs.existsSync(AUTH_FILE)) {
        fs.writeFileSync(AUTH_FILE, JSON.stringify({ accounts: DEFAULT_ACCOUNTS }, null, 2));
    }
}

// 读取认证数据
function readAuthData() {
    try {
        initAuthFile();
        const content = fs.readFileSync(AUTH_FILE, 'utf8');
        return JSON.parse(content);
    } catch (e) {
        throw new Error('账号配置读取失败，已停止使用默认账号，请检查 auth.json');
    }
}

// 保存认证数据
function saveAuthData(data) {
    fs.writeFileSync(AUTH_FILE, JSON.stringify(data, null, 2));
}

// 初始化数据文件
function initDataFile() {
    if (!fs.existsSync(DATA_FILE)) {
        fs.writeFileSync(DATA_FILE, JSON.stringify({ stores: [], basicFields: [], phases: null }, null, 2));
    }
}

// 读取 Banner 数据
function readBanner() {
    try {
        if (!fs.existsSync(BANNER_FILE)) {
            fs.writeFileSync(BANNER_FILE, JSON.stringify({ text: '', bold: true, fontSize: '16px', enabled: false }, null, 2));
        }
        const content = fs.readFileSync(BANNER_FILE, 'utf8');
        return JSON.parse(content);
    } catch (e) {
        return { text: '', bold: true, fontSize: '16px', enabled: false };
    }
}

// 保存 Banner 数据
function saveBanner(data) {
    fs.writeFileSync(BANNER_FILE, JSON.stringify(data, null, 2));
}

// 读取数据（兼容旧数据结构）
function readDataSafe() {
    try {
        initDataFile();
        const content = fs.readFileSync(DATA_FILE, 'utf8');
        const data = JSON.parse(content);
        // 兼容旧数据：如果没有 phases 字段，初始化为 null
        if (!data.hasOwnProperty('phases')) {
            data.phases = null;
        }
        // 兼容旧数据：如果没有 suppliers 字段，初始化为空数组
        if (!data.hasOwnProperty('suppliers')) {
            data.suppliers = [];
        }
        // 兼容旧数据：如果没有 financeData 字段，初始化为空对象
        if (!data.hasOwnProperty('financeData')) {
            data.financeData = {};
        }
        return data;
    } catch (e) {
        return { stores: [], basicFields: [], phases: null, suppliers: [], financeData: {} };
    }
}

// 读取数据（使用安全读取，兼容旧数据结构）
function readData() {
    return readDataSafe();
}

// 保存数据
function saveData(data) {
    // 兼容旧数据结构，确保 suppliers 和 financeData 字段存在
    if (!data.hasOwnProperty('suppliers')) {
        data.suppliers = [];
    }
    if (!data.hasOwnProperty('financeData')) {
        data.financeData = {};
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

const independentApi = require('./independent-api')(app, readAuthData, constructionLinks);
const permissions=require('./permissions')(__dirname,readAuthData,constructionLinks);
constructionLinks.setPermissions(permissions);
const permissionUser=req=>permissions.user(independentApi.user(req));
function permissionRoute(fn){return (req,res)=>{try{res.setHeader('Cache-Control','no-store');res.json({success:true,...fn(req)});}catch(e){res.status(e.status||500).json({success:false,message:e.status?e.message:'权限操作失败，请稍后重试'});}};}
app.post('/api/permissions/monthly',permissionRoute(req=>({stats:permissions.monthly(permissionUser(req),req.body.mode,req.body.status,req.body.source,req.body.recruiter)})));
app.get('/api/permissions/dashboard/:module',permissionRoute(req=>({stats:permissions.dashboard(permissionUser(req),req.params.module)})));
app.get('/api/permissions',permissionRoute(req=>permissions.overview(permissionUser(req))));
app.post('/api/permissions',permissionRoute(req=>permissions.change(permissionUser(req),req.body)));
app.post('/api/permissions/export',permissionRoute(req=>{permissions.requireAction(permissionUser(req),req.body.module,'export');return {};}));
app.post('/api/permissions/export-data',permissionRoute(req=>permissions.exportData(permissionUser(req),req.body.module)));
app.get('/api/permissions/store-contract-options',permissionRoute(req=>({rows:permissions.contractOptions(permissionUser(req))})));
app.get('/api/permissions/equipment-template',permissionRoute(req=>permissions.equipmentTemplate(permissionUser(req),req.query.mode)));


// ========== 认证相关 API ==========

// 登录验证
app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    const authData = readAuthData();
    
    const account = authData.accounts.find(a => a.username === username && a.password === password);
    
    if (account) {
      try {
        const independentToken=independentApi.issue(account);
        independentApi.setCookie(req,res,independentToken);
        const session=independentApi.resolve({headers:{authorization:'Bearer '+independentToken}});
        res.json({ 
            success: true, 
            independentToken,
            expiresAt: session.expiresAt,
            user: permissions.user(account)
        });
      } catch(e) { res.status(503).json({success:false,message:'登录服务暂时不可用，请稍后重试'}); }
    } else {
        res.status(401).json({ success: false, message: '用户名或密码错误' });
    }
});

// Compatibility routes also enforce server-side authorization.
app.get('/api/auth/accounts',permissionRoute(req=>({accounts:permissions.overview(permissionUser(req)).accounts})));
app.post('/api/auth/accounts',permissionRoute(req=>{
 const u=permissionUser(req);permissions.admin(u);const d=readAuthData(),template=d.authorization.templates.find(t=>t.id===req.body.role);
 if(!template){const e=Error('请选择有效权限模板');e.status=400;throw e;}
 permissions.change(u,{action:'accountSave',create:true,username:req.body.username,password:req.body.password,permissions:template.permissions,templateName:template.name,revision:d.authorization.revision});return {};
}));
app.delete('/api/auth/accounts/:username',permissionRoute(req=>{permissions.change(permissionUser(req),{action:'accountDelete',username:req.params.username,revision:readAuthData().authorization.revision});return {};}));
app.put('/api/auth/accounts/:username/role',permissionRoute(req=>{
 const u=permissionUser(req);permissions.admin(u);const d=readAuthData(),template=d.authorization.templates.find(t=>t.id===req.body.role);if(!template){const e=Error('模板不存在');e.status=400;throw e;}
 permissions.change(u,{action:'accountSave',username:req.params.username,permissions:template.permissions,templateName:template.name,revision:d.authorization.revision});return {};
}));
app.put('/api/auth/accounts/:username/password',permissionRoute(req=>{
 const u=permissionUser(req),d=readAuthData(),a=d.accounts.find(a=>a.username===req.params.username);
 if(!u||u.username!==req.params.username){const e=Error('只能修改自己的密码');e.status=u?403:401;throw e;}
 if(!a||req.body.oldPassword!==a.password){const e=Error('当前密码不正确');e.status=400;throw e;}
 if(typeof req.body.newPassword!=='string'||req.body.newPassword.length<6||req.body.newPassword.length>200){const e=Error('新密码需为 6—200 位');e.status=400;throw e;}
 a.password=req.body.newPassword;permissions.write(d);return {};
}));

// ========== 数据相关 API ==========

// 获取数据
app.get('/api/data', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const u=permissionUser(req);if(!u)return res.status(401).json({message:'请重新登录'});res.json(permissions.filterBusiness(u,syncStore.get()));
});

// 保存数据
app.post('/api/data', (req, res) => {
    try { const u=permissionUser(req);if(!u)return res.status(401).json({message:'请重新登录'});const result=syncStore.save(req.body,{actor:u});result.data=permissions.filterBusiness(u,result.data);res.json(result); }
    catch(e) { res.status(e.status || 500).json({success:false,message:e.status?e.message:'保存失败，原数据保留，请稍后重试',conflicts:e.status===409?(permissionUser(req)?.role==='superadmin'?e.conflicts:[]):undefined,data:e.data?permissions.filterBusiness(permissionUser(req),e.data):undefined}); }
});

// 健康检查
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
});

// ========== Banner 相关 API ==========

// 获取 Banner 内容
app.get('/api/banner', (req, res) => {
    res.json({ success: true, data: readBanner() });
});

// 保存 Banner 内容
app.post('/api/banner', (req, res) => {
    try{permissions.requireAction(permissionUser(req),'settings','banner');}catch(e){return res.status(e.status).json({message:e.message});}
    const { text, bold, fontSize, enabled } = req.body;
    saveBanner({ text: text || '', bold: !!bold, fontSize: fontSize || '16px', enabled: !!enabled });
    res.json({ success: true, message: 'Banner 保存成功' });
});

// 静态文件服务
app.get('/', (req,res) => res.redirect('/jd/'));
app.get('/jd/', (req,res) => res.sendFile(path.join(__dirname, '../进度管理系统.html')));
for (const name of ['equipment-excel.js','equipment-import.js','equipment-pdf.js','equipment-import-ui.js','equipment-core.js','equipment-ui.js','equipment-ui.css','permissions-core.js','permissions-ui.js','permissions-ui.css','auth-client.js','material-plan.js','xlsx.min.js','echarts.min.js','sync-core.js','sync-client.js','construction-links-ui.js','independent-core.js','independent-ui.js','independent-ui.css']) {
 app.get('/jd/'+name, (req,res) => res.sendFile(path.join(__dirname,'..',name)));
}

app.use('/jd/vendor/pdfjs', express.static(path.join(__dirname, '../vendor/pdfjs'), {index:false, dotfiles:'deny'}));

const PORT = process.env.PORT || 3004;

// 启动服务器，如果端口被占用则尝试下一个端口
function startServer(port) {
    const server = app.listen(port, '127.0.0.1', () => {
        console.log(`服务器运行在端口 ${port}`);
        console.log(`认证文件: ${AUTH_FILE}`);
        console.log(`数据文件: ${DATA_FILE}`);
        console.log(`Banner文件: ${BANNER_FILE}`);
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.log(`端口 ${port} 被占用，尝试端口 ${port + 1}`);
            process.exitCode = 1;
        } else {
            console.error('服务器启动错误:', err);
        }
    });
}

startServer(PORT);
