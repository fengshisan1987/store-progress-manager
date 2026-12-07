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
        return { accounts: DEFAULT_ACCOUNTS };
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
            user: {
                username: account.username,
                role: account.role
            }
        });
      } catch(e) { res.status(503).json({success:false,message:'登录服务暂时不可用，请稍后重试'}); }
    } else {
        res.status(401).json({ success: false, message: '用户名或密码错误' });
    }
});

// 获取所有账号（需要超级管理员权限）
app.get('/api/auth/accounts', (req, res) => {
    const authData = readAuthData();
    // 不返回密码
    const accounts = authData.accounts.map(a => ({
        username: a.username,
        role: a.role,
        createdAt: a.createdAt
    }));
    res.json({ success: true, accounts });
});

// 添加账号
app.post('/api/auth/accounts', (req, res) => {
    const { username, password, role } = req.body;
    
    if (!username || !password || !role) {
        return res.status(400).json({ success: false, message: '缺少必要参数' });
    }
    
    const authData = readAuthData();
    
    // 检查账号是否已存在
    if (authData.accounts.find(a => a.username === username)) {
        return res.status(409).json({ success: false, message: '账号已存在' });
    }
    
    // 添加新账号
    authData.accounts.push({
        username,
        password,
        role,
        createdAt: new Date().toISOString()
    });
    
    saveAuthData(authData);
    res.json({ success: true, message: '账号创建成功' });
});

// 删除账号
app.delete('/api/auth/accounts/:username', (req, res) => {
    const { username } = req.params;
    
    // 不允许删除默认管理员
    if (username === 'admin') {
        return res.status(403).json({ success: false, message: '不能删除默认管理员账号' });
    }
    
    const authData = readAuthData();
    const index = authData.accounts.findIndex(a => a.username === username);
    
    if (index === -1) {
        return res.status(404).json({ success: false, message: '账号不存在' });
    }
    
    authData.accounts.splice(index, 1);
    saveAuthData(authData);
    res.json({ success: true, message: '账号删除成功' });
});

// 修改密码
app.put('/api/auth/accounts/:username/password', (req, res) => {
    const { username } = req.params;
    const { newPassword } = req.body;
    
    if (!newPassword) {
        return res.status(400).json({ success: false, message: '新密码不能为空' });
    }
    
    const authData = readAuthData();
    const account = authData.accounts.find(a => a.username === username);
    
    if (!account) {
        return res.status(404).json({ success: false, message: '账号不存在' });
    }
    
    account.password = newPassword;
    saveAuthData(authData);
    res.json({ success: true, message: '密码修改成功' });
});

// 修改角色
app.put('/api/auth/accounts/:username/role', (req, res) => {
    const { username } = req.params;
    const { role } = req.body;
    
    if (!role) {
        return res.status(400).json({ success: false, message: '角色不能为空' });
    }
    
    // 不允许修改默认管理员角色
    if (username === 'admin') {
        return res.status(403).json({ success: false, message: '不能修改默认管理员账号的角色' });
    }
    
    const authData = readAuthData();
    const account = authData.accounts.find(a => a.username === username);
    
    if (!account) {
        return res.status(404).json({ success: false, message: '账号不存在' });
    }
    
    account.role = role;
    saveAuthData(authData);
    res.json({ success: true, message: '角色修改成功' });
});

// ========== 数据相关 API ==========

// 获取数据
app.get('/api/data', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(syncStore.get());
});

// 保存数据
app.post('/api/data', (req, res) => {
    try { res.json(syncStore.save(req.body, {actor:independentApi.user(req)})); }
    catch(e) { res.status(e.status || 500).json({success:false,message:e.status?e.message:'保存失败，原数据保留，请稍后重试',conflicts:e.conflicts,data:e.data}); }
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
    const { text, bold, fontSize, enabled } = req.body;
    saveBanner({ text: text || '', bold: !!bold, fontSize: fontSize || '16px', enabled: !!enabled });
    res.json({ success: true, message: 'Banner 保存成功' });
});

// 静态文件服务
app.get('/', (req,res) => res.redirect('/jd/'));
app.get('/jd/', (req,res) => res.sendFile(path.join(__dirname, '../进度管理系统.html')));
for (const name of ['auth-client.js','xlsx.min.js','echarts.min.js','sync-core.js','sync-client.js','construction-links-ui.js','independent-core.js','independent-ui.js','independent-ui.css']) {
 app.get('/jd/'+name, (req,res) => res.sendFile(path.join(__dirname,'..',name)));
}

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
