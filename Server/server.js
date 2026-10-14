const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const PORT = process.env.PORT || 4000;
const root = path.resolve(__dirname, '..');
const dataPath = path.join(root, 'Data', 'data.json');
const backupDir = path.join(root, 'Data', 'backups');
let db = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
db.users = db.users || [];
db.admins = db.admins || [];
db.admins.forEach(admin => { if (admin.role === undefined || admin.role === null) admin.role = 'superadmin'; admin.twoFactorEnabled = Boolean(admin.twoFactorEnabled); });
db.draws = db.draws || {};
db.usedClubCodes = db.usedClubCodes || {};
db.siteContent = db.siteContent || {};
db.siteContent.about = db.siteContent.about || { title: '把社团记忆收藏起来。', body: '月圆之夜（Clubnight）是一个面向大学社团的数字藏品平台。输入社团代码，从专属概率池中抽取一枚遗物，建立属于你的收藏档案。' };
db.siteContent.version = db.siteContent.version || { name: '月圆之夜', englishName: 'Clubnight', number: '1.0.0', title: '版本说明。', body: '当前版本提供社团代码接入、藏品抽取、个人收藏、管理员配置、数据备份恢复和深色模式。' };
db.siteContent.clientStyle = db.siteContent.clientStyle === 'vampire-wolf' ? 'vampire-wolf' : 'classic';
db.siteContent.version.name = db.siteContent.version.name || '月圆之夜';
db.siteContent.version.englishName = db.siteContent.version.englishName || 'Clubnight';
db.siteContent.version.number = db.siteContent.version.number || '1.0.0';
db.siteContent.versionHistory = Array.isArray(db.siteContent.versionHistory) ? db.siteContent.versionHistory : [{ ...db.siteContent.version, id: crypto.randomUUID(), createdAt: new Date().toISOString() }];
db.notifications = Array.isArray(db.notifications) ? db.notifications : [];
db.relics.forEach(relic => { relic.health = normalizeInteger(relic.health, 0, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER); relic.attack = normalizeInteger(relic.attack ?? relic.power, 50, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER); relic.defense = normalizeInteger(relic.defense ?? relic.guard, 50, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER); relic.critRate = normalizeInteger(relic.critRate, 1, -3, 3); relic.dodgeRate = normalizeInteger(relic.dodgeRate, 1, -3, 3); relic.recovery = normalizeInteger(relic.recovery, 8, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER); });
delete db.relicAttributes;
db.relics.forEach(relic => { delete relic.customAttributes; });
normalizeUsers();
function normalizeRelicWeights(club) {
    club.relicWeights = club.relicWeights || {};
    const weights = db.relics.map(relic => {
        const weight = Number(club.relicWeights[relic.id] ?? 1);
        return Number.isFinite(weight) ? Math.max(0, weight) : 0;
    });
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    db.relics.forEach((relic, index) => {
        club.relicWeights[relic.id] = total > 0 ? weights[index] / total * 100 : db.relics.length ? 100 / db.relics.length : 0;
    });
}
function normalizeUsers() {
    db.users.forEach(user => {
        const health = Number(user.health ?? user.maxHealth ?? 10);
        user.health = Number.isFinite(health) ? health : 10;
        delete user.maxHealth;
        user.banned = Boolean(user.banned);
    });
}
db.clubs.forEach(normalizeRelicWeights);
const sessions = new Map();
const pendingAdminAuth = new Map();
const pendingTwoFactorSetup = new Map();
const builtInRolePermissions = {
    superadmin: ['dashboard', 'users:read', 'users:write', 'content:write', 'client-style:write', 'notifications:write', 'catalog:write', 'relics:write', 'drop-rates:write', 'clubs:write', 'data:write', 'admins:write', 'profile:write']
};
const builtInRoleLabels = { superadmin: '服主管理员' };
const removedRoleIds = new Set(['maintenance', 'promotion', 'audit', 'content', 'assistant']);
const rolePermissionOptions = [
    { id: 'dashboard', label: '服务器状态' },
    { id: 'users:read', label: '用户管理（查看）' },
    { id: 'users:write', label: '用户管理（修改及注册设置）' },
    { id: 'content:write', label: '关于与版本声明' },
    { id: 'client-style:write', label: '客户端网页风格管理' },
    { id: 'notifications:write', label: '通知编辑' },
    { id: 'clubs:write', label: '社团接入与登记' },
    { id: 'drop-rates:write', label: '社团抽取概率' },
    { id: 'relics:write', label: '藏品管理' },
    { id: 'data:write', label: '数据备份与恢复' },
    { id: 'profile:write', label: '管理员档案与双因素认证' }
];
const rolePermissions = { ...builtInRolePermissions };
const roleLabels = { ...builtInRoleLabels };
function refreshAdminRoles() {
    db.adminRoles = Array.isArray(db.adminRoles) ? db.adminRoles : [];
    db.admins.forEach(admin => {
        if (removedRoleIds.has(admin.role)) admin.role = '';
    });
    Object.keys(rolePermissions).forEach(role => {
        if (!builtInRolePermissions[role]) delete rolePermissions[role];
    });
    Object.keys(roleLabels).forEach(role => {
        if (!builtInRoleLabels[role]) delete roleLabels[role];
    });
    db.adminRoles = db.adminRoles.filter(role => role && typeof role.id === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(role.id) && typeof role.name === 'string' && role.name.trim());
    db.adminRoles.forEach(role => {
        role.name = role.name.trim();
        role.permissions = [...new Set((Array.isArray(role.permissions) ? role.permissions : []).filter(permission => rolePermissionOptions.some(option => option.id === permission)))];
        rolePermissions[role.id] = role.permissions;
        roleLabels[role.id] = role.name;
    });
}
refreshAdminRoles();
function publicRole(role) { return { id: role.id, name: role.name, permissions: role.permissions, isCustom: true }; }
function validRolePermissions(permissions) { return Array.isArray(permissions) && permissions.every(permission => rolePermissionOptions.some(option => option.id === permission)); }
function requireSuperAdmin(req, res) {
    const admin = getAdmin(req);
    if (!admin || admin.role !== 'superadmin') {
        send(res, 403, { error: '只有服主管理员可以管理管理员身份和账号' });
        return false;
    }
    return true;
}
function save() { fs.writeFileSync(dataPath, JSON.stringify(db, null, 2)); }
function backupData() { fs.mkdirSync(backupDir, { recursive: true }); const stamp = new Date().toISOString().replace(/[:.]/g, '-'); const filename = `data-${stamp}.json`; fs.copyFileSync(dataPath, path.join(backupDir, filename)); return filename; }
function listBackups() {
    if (!fs.existsSync(backupDir)) return [];
    return fs.readdirSync(backupDir)
        .filter(filename => /^data-.*\.json$/.test(filename))
        .map(filename => {
            const stats = fs.statSync(path.join(backupDir, filename));
            return { filename, size: stats.size, createdAt: stats.mtime.toISOString() };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function resolveBackupPath(filename) {
    if (typeof filename !== 'string' || path.basename(filename) !== filename || !/^data-[\w-]+\.json$/.test(filename)) {
        const error = new Error('备份文件名无效');
        error.statusCode = 400;
        throw error;
    }
    const backupPath = path.join(backupDir, filename);
    if (!fs.existsSync(backupPath) || !fs.statSync(backupPath).isFile()) {
        const error = new Error('备份文件不存在');
        error.statusCode = 404;
        throw error;
    }
    return backupPath;
}
function restoreBackup(filename) {
    const backupPath = resolveBackupPath(filename);
    const restored = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    if (!Array.isArray(restored.clubs) || !Array.isArray(restored.relics) || !Array.isArray(restored.users)) throw new Error('备份文件格式无效');
    db = restored;
    db.admins = db.admins || [];
    db.users = db.users || [];
    normalizeUsers();
    refreshAdminRoles();
    db.draws = db.draws || {};
    db.usedClubCodes = db.usedClubCodes || {};
    db.siteContent = db.siteContent || {};
    db.siteContent.about = db.siteContent.about || { title: '把社团记忆收藏起来。', body: '月圆之夜（Clubnight）是一个面向大学社团的数字藏品平台。输入社团代码，从专属概率池中抽取一枚遗物，建立属于你的收藏档案。' };
    db.siteContent.version = db.siteContent.version || { name: '月圆之夜', englishName: 'Clubnight', number: '1.0.0', title: '版本说明。', body: '当前版本提供社团代码接入、藏品抽取、个人收藏、管理员配置、数据备份恢复和深色模式。' };
    db.siteContent.clientStyle = db.siteContent.clientStyle === 'vampire-wolf' ? 'vampire-wolf' : 'classic';
    db.siteContent.version.name = db.siteContent.version.name || '月圆之夜';
    db.siteContent.version.englishName = db.siteContent.version.englishName || 'Clubnight';
    db.siteContent.version.number = db.siteContent.version.number || '1.0.0';
    db.siteContent.versionHistory = Array.isArray(db.siteContent.versionHistory) ? db.siteContent.versionHistory : [{ ...db.siteContent.version, id: crypto.randomUUID(), createdAt: new Date().toISOString() }];
    db.notifications = Array.isArray(db.notifications) ? db.notifications : [];
    sessions.clear();
    save();
    return filename;
}
function restoreLatestBackup() {
    const latest = listBackups()[0];
    if (!latest) throw new Error('暂无可恢复的数据备份');
    return restoreBackup(latest.filename);
}
function publicContent() { return { about: db.siteContent.about, version: db.siteContent.version, clientStyle: db.siteContent.clientStyle, versionHistory: db.siteContent.versionHistory.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)), notifications: db.notifications.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)), clientServerOpen: db.settings?.clientServerOpen !== false, clientRegistrationEnabled: db.settings?.clientRegistrationEnabled !== false }; }
function send(res, status, payload, type = 'application/json') { res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }); res.end(type === 'application/json' ? JSON.stringify(payload) : payload); }
function body(req) { return new Promise((resolve, reject) => { let raw = ''; req.on('data', chunk => raw += chunk); req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (error) { reject(error); } }); }); }
function winner(a, b) { const beats = { 光: '暗', 暗: '雷', 雷: '水', 水: '炎', 炎: '森', 森: '光' }; if (a.type === b.type) return 0; return beats[a.type] === b.type ? 1 : -1; }
function passwordHash(password) { return crypto.createHash('sha256').update(String(password)).digest('hex'); }
function base32Encode(buffer) { const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const byte of buffer) bits += byte.toString(2).padStart(8, '0'); let result = ''; for (let index = 0; index < bits.length; index += 5) result += alphabet[parseInt(bits.slice(index, index + 5).padEnd(5, '0'), 2)]; return result; }
function base32Decode(value) { const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; const bits = String(value).replace(/=+$/, '').toUpperCase().split('').map(character => alphabet.indexOf(character).toString(2).padStart(5, '0')).join(''); const bytes = []; for (let index = 0; index + 8 <= bits.length; index += 8) bytes.push(parseInt(bits.slice(index, index + 8), 2)); return Buffer.from(bytes); }
function totpCode(secret, timestamp = Date.now()) { const counter = Math.floor(timestamp / 30000); const counterBuffer = Buffer.alloc(8); counterBuffer.writeBigUInt64BE(BigInt(counter)); const digest = crypto.createHmac('sha1', base32Decode(secret)).update(counterBuffer).digest(); const offset = digest[digest.length - 1] & 15; const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 1000000; return String(number).padStart(6, '0'); }
function verifyTotp(secret, code) { const normalized = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(normalized) || !secret) return false; return [-1, 0, 1].some(offset => totpCode(secret, Date.now() + offset * 30000) === normalized); }
function publicAdmin(admin) { return { id: admin.id, username: admin.username, role: admin.role, roleLabel: Object.hasOwn(roleLabels, admin.role) ? roleLabels[admin.role] : '未分配身份', twoFactorEnabled: Boolean(admin.twoFactorEnabled), createdAt: admin.createdAt }; }
function numberOrDefault(value, fallback) { if (value === '' || value === null || value === undefined) return fallback; const number = Number(value); return Number.isFinite(number) ? number : fallback; }
function normalizeInteger(value, fallback, minimum, maximum) { const number = Number(value); return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, Math.round(number))) : fallback; }
function integerOrDefault(value, fallback, minimum, maximum = Number.MAX_SAFE_INTEGER) { if (value === '' || value === null || value === undefined) return fallback; const number = Number(value); return Number.isSafeInteger(number) && number >= minimum && number <= maximum ? number : null; }
function publicUser(user) { return { id: user.id, username: user.username, createdAt: user.createdAt, health: user.health, banned: user.banned }; }
function getUser(req) { const token = req.headers.authorization?.replace('Bearer ', ''); const userId = sessions.get(token); return db.users.find(user => user.id === userId); }
function getAdmin(req) { const token = req.headers.authorization?.replace('Bearer ', ''); const adminId = sessions.get(token); const admin = db.admins.find(item => item.id === adminId); if (admin) { if (admin.role === undefined || admin.role === null) admin.role = 'superadmin'; admin.twoFactorEnabled = Boolean(admin.twoFactorEnabled); } return admin; }
function hasPermission(admin, permission) { const permissions = admin && Object.hasOwn(rolePermissions, admin.role) ? rolePermissions[admin.role] : null; return Boolean(permissions && (permissions.includes(permission) || permission === 'users:read' && permissions.includes('users:write'))); }
function requireAdmin(req, res, permission = 'dashboard') { const admin = getAdmin(req); if (!admin) { send(res, 401, { error: '需要管理员登录' }); return false; } if (permission && !hasPermission(admin, permission)) { send(res, 403, { error: '当前管理员角色无权执行此操作' }); return false; } return true; }
function serverMetrics() { const memory = process.memoryUsage(); const cpus = os.cpus(); const totalMemory = os.totalmem(); const freeMemory = os.freemem(); const uptime = Math.floor(process.uptime()); return { status: 'online', startedAt: new Date(Date.now() - uptime * 1000).toISOString(), onlineUsers: new Set([...sessions].filter(([, id]) => db.users.some(user => user.id === id)).map(([, id]) => id)).size, activeSessions: sessions.size, adminSessions: [...sessions.values()].filter(id => db.admins.some(admin => admin.id === id)).length, uptime, cpuLoad: Number((os.loadavg()[0] || 0).toFixed(2)), cpuCount: cpus.length, memoryUsed: memory.rss, memoryTotal: totalMemory, memoryFree: freeMemory, memoryUsagePercent: Number((((totalMemory - freeMemory) / totalMemory) * 100).toFixed(1)), nodeVersion: process.version, measuredAt: new Date().toISOString() }; }
function userCollection(user) { return (db.draws[user.id] || []).map(id => db.relics.find(relic => relic.id === id)).filter(Boolean); }
function weightedRelic(club, excludedRelicIds = new Set()) { const available = db.relics.filter(relic => !excludedRelicIds.has(relic.id)); if (!available.length) return null; const entries = available.map(relic => ({ relic, weight: Math.max(0, Number(club.relicWeights?.[relic.id] ?? 1)) })).filter(entry => entry.weight > 0); const total = entries.reduce((sum, entry) => sum + entry.weight, 0); if (!total) return available[Math.floor(Math.random() * available.length)]; let point = Math.random() * total; for (const entry of entries) { point -= entry.weight; if (point < 0) return entry.relic; } return entries[entries.length - 1].relic; }
function adminPermissionFor(req, url) { if (url === '/api/admin/me') return null; if (url === '/api/admin/metrics') return 'dashboard'; if (url === '/api/admin/profile' || url.startsWith('/api/admin/2fa/')) return 'profile:write'; if (url === '/api/admin/registration-settings') return 'users:write'; if (url === '/api/admin/client-style') return 'client-style:write'; if (url === '/api/admin/admins' || url === '/api/admin/admin' || url.match(/^\/api\/admin\/admin\/[^/]+$/) || url === '/api/admin/roles' || url.match(/^\/api\/admin\/role\/[^/]+$/)) return 'admins:write'; if (url === '/api/admin/content' || url.match(/^\/api\/admin\/version\/[^/]+$/)) return 'content:write'; if (url === '/api/admin/notification' || url.match(/^\/api\/admin\/notification\/[^/]+$/)) return 'notifications:write'; if (url === '/api/admin/backups' || url === '/api/admin/backup' || url.startsWith('/api/admin/backup/') || url === '/api/admin/restore' || url === '/api/admin/shutdown') return 'data:write'; if (url === '/api/admin/users' && req.method === 'GET') return 'users:read'; if (url === '/api/admin/user' || url.match(/^\/api\/admin\/user\/[^/]+/)) return req.method === 'GET' ? 'users:read' : 'users:write'; if (url.includes('/drop-rates')) return 'drop-rates:write'; if (url === '/api/admin/club' || url.startsWith('/api/admin/club/')) return 'clubs:write'; if (url === '/api/admin/relic' || url.startsWith('/api/admin/relic/')) return 'relics:write'; return null; }
async function api(req, res, url) {
    if (req.method === 'GET' && url === '/api/content') return send(res, 200, publicContent());
    const adminCatalogRequest = req.method === 'GET' && ['/api/clubs', '/api/relics'].includes(url) && getAdmin(req);
    if (db.settings?.clientServerOpen === false && !url.startsWith('/api/admin/') && url !== '/api/auth/admin-login' && !adminCatalogRequest) return send(res, 503, { error: '客户端尚未开服' });
    if (req.method === 'POST' && url === '/api/admin/client-style') { if (!requireAdmin(req, res, 'client-style:write')) return; const input = await body(req); if (!['classic', 'vampire-wolf'].includes(input.clientStyle)) return send(res, 400, { error: '客户端风格无效' }); db.siteContent.clientStyle = input.clientStyle; save(); return send(res, 200, { clientStyle: db.siteContent.clientStyle }); }
    if (req.method === 'GET' && url === '/api/clubs') return send(res, 200, db.clubs.filter(c => c.active));
    if (req.method === 'GET' && url === '/api/relics') return send(res, 200, db.relics);
    if (req.method === 'POST' && url === '/api/auth/register' && db.settings?.clientRegistrationEnabled === false) return send(res, 403, { error: '管理员已关闭客户端注册' });
    if (req.method === 'POST' && url === '/api/auth/register') { const input = await body(req); const username = String(input.username || '').trim(); const password = String(input.password || ''); if (username.length < 2 || password.length < 6) return send(res, 400, { error: '用户名至少 2 位，密码至少 6 位' }); if (db.users.some(user => user.username.toLowerCase() === username.toLowerCase())) return send(res, 409, { error: '用户名已存在' }); const user = { id: crypto.randomUUID(), username, passwordHash: passwordHash(password), health: 10, banned: false, createdAt: new Date().toISOString() }; db.users.push(user); db.draws[user.id] = []; save(); const token = crypto.randomUUID(); sessions.set(token, user.id); return send(res, 201, { token, user: publicUser(user), collection: [] }); }
    if (req.method === 'POST' && url === '/api/auth/login') { const input = await body(req); const user = db.users.find(item => item.username.toLowerCase() === String(input.username || '').trim().toLowerCase() && item.passwordHash === passwordHash(input.password || '')); if (!user) return send(res, 401, { error: '用户名或密码错误' }); if (user.banned) return send(res, 403, { error: '该用户已被管理员封禁' }); const token = crypto.randomUUID(); sessions.set(token, user.id); return send(res, 200, { token, user: publicUser(user), collection: userCollection(user) }); }
    if (req.method === 'POST' && url === '/api/auth/admin-login') { const input = await body(req); if (input.challenge) { const pending = pendingAdminAuth.get(String(input.challenge)); if (!pending || pending.expiresAt < Date.now()) return send(res, 401, { error: '二次验证已过期，请重新登录' }); const admin = db.admins.find(item => item.id === pending.adminId); if (!admin || !verifyTotp(admin.twoFactorSecret, input.code)) return send(res, 401, { error: '动态验证码错误' }); pendingAdminAuth.delete(String(input.challenge)); const token = crypto.randomUUID(); sessions.set(token, admin.id); return send(res, 200, { token, admin: publicAdmin(admin) }); } const admin = db.admins.find(item => item.username.toLowerCase() === String(input.username || '').trim().toLowerCase() && item.passwordHash === passwordHash(input.password || '')); if (!admin) return send(res, 401, { error: '管理员账号或密码错误' }); if (admin.twoFactorEnabled) { const challenge = crypto.randomUUID(); pendingAdminAuth.set(challenge, { adminId: admin.id, expiresAt: Date.now() + 5 * 60 * 1000 }); return send(res, 200, { requiresTwoFactor: true, challenge }); } const token = crypto.randomUUID(); sessions.set(token, admin.id); return send(res, 200, { token, admin: publicAdmin(admin) }); }
    if (req.method === 'GET' && url === '/api/auth/me') { const user = getUser(req); if (!user) return send(res, 401, { error: '登录已失效' }); return send(res, 200, { user: publicUser(user), collection: userCollection(user) }); }
    if (req.method === 'POST' && url === '/api/auth/change-password') { const user = getUser(req); if (!user) return send(res, 401, { error: '请先登录' }); const input = await body(req); const currentPassword = String(input.currentPassword || ''); const newPassword = String(input.newPassword || ''); if (passwordHash(currentPassword) !== user.passwordHash) return send(res, 401, { error: '当前密码错误' }); if (newPassword.length < 6) return send(res, 400, { error: '新密码至少 6 位' }); if (currentPassword === newPassword) return send(res, 400, { error: '新密码不能与当前密码相同' }); user.passwordHash = passwordHash(newPassword); save(); return send(res, 200, { message: '密码已更新' }); }
    if (req.method === 'POST' && url === '/api/draw') { const user = getUser(req); if (!user) return send(res, 401, { error: '请先登录' }); if (user.banned) return send(res, 403, { error: '该用户已被管理员封禁' }); const input = await body(req); const code = String(input.code || '').trim().toUpperCase(); const club = db.clubs.find(c => c.id.toUpperCase() === code && c.active); if (!club) return send(res, 404, { error: '社团代码无效或已停用' }); db.usedClubCodes[user.id] = db.usedClubCodes[user.id] || []; if (db.usedClubCodes[user.id].includes(code)) return send(res, 409, { error: '该社团代码已使用，每个代码只能使用一次' }); db.draws[user.id] = db.draws[user.id] || []; const relic = weightedRelic(club, new Set(db.draws[user.id])); if (!relic) return send(res, 409, { error: '所有藏品均已收藏，暂无可抽取的藏品' }); db.draws[user.id].push(relic.id); db.usedClubCodes[user.id].push(code); save(); return send(res, 200, { club: { id: club.id, name: club.name, description: club.description }, relic, total: db.draws[user.id].length, collection: userCollection(user), user: publicUser(user) }); }
    if (url.startsWith('/api/admin/') && !requireAdmin(req, res, null)) return;
    const requiredPermission = adminPermissionFor(req, url);
    if (requiredPermission && !requireAdmin(req, res, requiredPermission)) return;
    if (req.method === 'GET' && url === '/api/admin/me') { const admin = getAdmin(req); return send(res, 200, { admin: publicAdmin(admin), permissions: Object.hasOwn(rolePermissions, admin.role) ? rolePermissions[admin.role] : [] }); }
    if (req.method === 'GET' && url === '/api/admin/metrics') return send(res, 200, serverMetrics());
    if (req.method === 'GET' && url === '/api/admin/backups') return send(res, 200, listBackups());
    if (req.method === 'GET' && url === '/api/admin/registration-settings') return send(res, 200, { clientServerOpen: db.settings?.clientServerOpen !== false, clientRegistrationEnabled: db.settings?.clientRegistrationEnabled !== false });
    if (req.method === 'PATCH' && url === '/api/admin/registration-settings') { const input = await body(req); if (input.clientServerOpen !== undefined && typeof input.clientServerOpen !== 'boolean' || input.clientRegistrationEnabled !== undefined && typeof input.clientRegistrationEnabled !== 'boolean' || input.clientServerOpen === undefined && input.clientRegistrationEnabled === undefined) return send(res, 400, { error: '开服或注册设置值无效' }); if (!db.settings || typeof db.settings !== 'object' || Array.isArray(db.settings)) db.settings = {}; if (input.clientServerOpen !== undefined) db.settings.clientServerOpen = input.clientServerOpen; if (input.clientRegistrationEnabled !== undefined) db.settings.clientRegistrationEnabled = input.clientRegistrationEnabled; save(); return send(res, 200, { clientServerOpen: db.settings.clientServerOpen !== false, clientRegistrationEnabled: db.settings.clientRegistrationEnabled !== false }); }
    if (req.method === 'PATCH' && url === '/api/admin/profile') { if (!requireAdmin(req, res, 'profile:write')) return; const admin = getAdmin(req); const input = await body(req); const username = String(input.username || '').trim(); const password = String(input.password || ''); if (username.length < 2) return send(res, 400, { error: '管理员账号至少 2 位' }); if (db.admins.some(item => item.id !== admin.id && item.username.toLowerCase() === username.toLowerCase())) return send(res, 409, { error: '管理员账号已存在' }); if (password && password.length < 6) return send(res, 400, { error: '密码至少 6 位' }); admin.username = username; if (password) admin.passwordHash = passwordHash(password); save(); return send(res, 200, publicAdmin(admin)); }
    if (req.method === 'POST' && url === '/api/admin/2fa/setup') { if (!requireAdmin(req, res, 'profile:write')) return; const admin = getAdmin(req); const secret = base32Encode(crypto.randomBytes(20)); pendingTwoFactorSetup.set(admin.id, secret); return send(res, 200, { secret, otpauth: `otpauth://totp/Clubnight:${encodeURIComponent(admin.username)}?secret=${secret}&issuer=Clubnight` }); }
    if (req.method === 'POST' && url === '/api/admin/2fa/enable') { if (!requireAdmin(req, res, 'profile:write')) return; const admin = getAdmin(req); const secret = pendingTwoFactorSetup.get(admin.id); const input = await body(req); if (!secret || !verifyTotp(secret, input.code)) return send(res, 400, { error: '动态验证码错误或设置已过期' }); admin.twoFactorSecret = secret; admin.twoFactorEnabled = true; pendingTwoFactorSetup.delete(admin.id); save(); return send(res, 200, publicAdmin(admin)); }
    if (req.method === 'POST' && url === '/api/admin/2fa/disable') { if (!requireAdmin(req, res, 'profile:write')) return; const admin = getAdmin(req); const input = await body(req); if (!verifyTotp(admin.twoFactorSecret, input.code)) return send(res, 400, { error: '动态验证码错误' }); admin.twoFactorEnabled = false; delete admin.twoFactorSecret; save(); return send(res, 200, publicAdmin(admin)); }
    if (req.method === 'GET' && url === '/api/admin/roles') { if (!requireSuperAdmin(req, res)) return; return send(res, 200, { options: rolePermissionOptions, builtIn: Object.keys(builtInRolePermissions).filter(id => id !== 'superadmin').map(id => ({ id, name: builtInRoleLabels[id], permissions: builtInRolePermissions[id], isCustom: false })), custom: db.adminRoles.map(publicRole) }); }
    if (req.method === 'POST' && url === '/api/admin/role') { if (!requireSuperAdmin(req, res)) return; const input = await body(req); const name = String(input.name || '').trim(); if (name.length < 1 || name.length > 30 || !validRolePermissions(input.permissions)) return send(res, 400, { error: '身份名称或模块权限无效' }); if ([...Object.values(roleLabels)].some(label => label.toLowerCase() === name.toLowerCase())) return send(res, 409, { error: '身份名称已存在' }); const role = { id: crypto.randomUUID(), name, permissions: [...new Set(input.permissions)] }; db.adminRoles.push(role); refreshAdminRoles(); save(); return send(res, 201, publicRole(role)); }
    if (req.method === 'PATCH' && url.match(/^\/api\/admin\/role\/[^/]+$/)) { if (!requireSuperAdmin(req, res)) return; const id = decodeURIComponent(url.split('/').pop()); const role = db.adminRoles.find(item => item.id === id); if (!role) return send(res, 404, { error: '自定义身份不存在' }); const input = await body(req); const name = String(input.name || '').trim(); if (name.length < 1 || name.length > 30 || !validRolePermissions(input.permissions)) return send(res, 400, { error: '身份名称或模块权限无效' }); if (Object.entries(roleLabels).some(([roleId, label]) => roleId !== id && label.toLowerCase() === name.toLowerCase())) return send(res, 409, { error: '身份名称已存在' }); role.name = name; role.permissions = [...new Set(input.permissions)]; refreshAdminRoles(); save(); return send(res, 200, publicRole(role)); }
    if (req.method === 'DELETE' && url.match(/^\/api\/admin\/role\/[^/]+$/)) { if (!requireSuperAdmin(req, res)) return; const id = decodeURIComponent(url.split('/').pop()); const index = db.adminRoles.findIndex(item => item.id === id); if (index < 0) return send(res, 404, { error: '自定义身份不存在' }); if (db.admins.some(admin => admin.role === id)) return send(res, 409, { error: '仍有管理员使用该身份，请先调整这些管理员的身份' }); db.adminRoles.splice(index, 1); refreshAdminRoles(); save(); return send(res, 200, { id }); }
    if (req.method === 'GET' && url === '/api/admin/admins') { if (!requireSuperAdmin(req, res)) return; return send(res, 200, db.admins.map(publicAdmin)); }
    if (req.method === 'POST' && url === '/api/admin/admin') { if (!requireSuperAdmin(req, res)) return; const input = await body(req); const username = String(input.username || '').trim(); const password = String(input.password || ''); const role = String(input.role || ''); if (username.length < 2 || password.length < 6 || role === 'superadmin' || !Object.hasOwn(rolePermissions, role)) return send(res, 400, { error: '账号、密码或角色无效' }); if (db.admins.some(item => item.username.toLowerCase() === username.toLowerCase())) return send(res, 409, { error: '管理员账号已存在' }); const admin = { id: crypto.randomUUID(), username, passwordHash: passwordHash(password), role, twoFactorEnabled: false, createdAt: new Date().toISOString() }; db.admins.push(admin); save(); return send(res, 201, publicAdmin(admin)); }
    if (req.method === 'PATCH' && url.match(/^\/api\/admin\/admin\/[^/]+$/)) { if (!requireSuperAdmin(req, res)) return; const id = decodeURIComponent(url.split('/').pop()); const admin = db.admins.find(item => item.id === id); if (!admin) return send(res, 404, { error: '管理员不存在' }); const input = await body(req); const role = String(input.role || admin.role); if (role === 'superadmin' || !Object.hasOwn(rolePermissions, role)) return send(res, 400, { error: '角色无效' }); admin.role = role; if (input.password) { if (String(input.password).length < 6) return send(res, 400, { error: '密码至少 6 位' }); admin.passwordHash = passwordHash(input.password); } save(); return send(res, 200, publicAdmin(admin)); }
    if (req.method === 'DELETE' && url.match(/^\/api\/admin\/admin\/[^/]+$/)) { if (!requireSuperAdmin(req, res)) return; const id = decodeURIComponent(url.split('/').pop()); const current = getAdmin(req); if (id === current.id) return send(res, 400, { error: '不能删除当前登录管理员' }); const index = db.admins.findIndex(item => item.id === id); if (index < 0) return send(res, 404, { error: '管理员不存在' }); db.admins.splice(index, 1); for (const [token, adminId] of sessions) if (adminId === id) sessions.delete(token); save(); return send(res, 200, { id }); }
    if (req.method === 'POST' && url === '/api/admin/content') {
        const input = await body(req);
        const section = String(input.section || '');
        if (!['about', 'version'].includes(section)) return send(res, 400, { error: '内容类型无效' });
        if (!requireAdmin(req, res, 'content:write')) return;
        const title = String(input.title || '').trim();
        const content = String(input.body || '').trim();
        if (!title || !content) return send(res, 400, { error: '标题和内容不能为空' });
        if (section === 'version') {
            const name = String(input.name || '').trim();
            const englishName = String(input.englishName || '').trim();
            const number = String(input.number || '').trim();
            if (!name || !englishName || !number) return send(res, 400, { error: '版本中文名、英文名和版本号不能为空' });
            const updatedAt = new Date().toISOString();
            db.siteContent.version = { name, englishName, number, title, body: content, updatedAt };
            db.siteContent.versionHistory.push({ ...db.siteContent.version, id: crypto.randomUUID(), createdAt: updatedAt });
        } else {
            db.siteContent.about = { title, body: content, updatedAt: new Date().toISOString() };
        }
        save();
        return send(res, 200, db.siteContent[section]);
    }
    if (req.method === 'PATCH' && url.match(/^\/api\/admin\/version\/[^/]+$/)) { const id = decodeURIComponent(url.split('/').pop()); const version = db.siteContent.versionHistory.find(item => item.id === id); if (!version) return send(res, 404, { error: '版本记录不存在' }); const input = await body(req); const name = String(input.name || '').trim(); const englishName = String(input.englishName || '').trim(); const number = String(input.number || '').trim(); const title = String(input.title || '').trim(); const content = String(input.body || '').trim(); if (!name || !englishName || !number || !title || !content) return send(res, 400, { error: '版本名称、版本号、标题和内容不能为空' }); const current = db.siteContent.versionHistory.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]; Object.assign(version, { name, englishName, number, title, body: content, updatedAt: new Date().toISOString() }); if (current.id === id) db.siteContent.version = { name, englishName, number, title, body: content, updatedAt: version.updatedAt }; save(); return send(res, 200, version); }
    if (req.method === 'DELETE' && url.match(/^\/api\/admin\/version\/[^/]+$/)) { const id = decodeURIComponent(url.split('/').pop()); if (db.siteContent.versionHistory.length <= 1) return send(res, 400, { error: '至少需要保留一个版本说明' }); const current = db.siteContent.versionHistory.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]; const index = db.siteContent.versionHistory.findIndex(version => version.id === id); if (index < 0) return send(res, 404, { error: '版本记录不存在' }); db.siteContent.versionHistory.splice(index, 1); if (current.id === id) { const next = db.siteContent.versionHistory.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]; db.siteContent.version = { ...next }; } save(); return send(res, 200, { id, version: db.siteContent.version }); }
    if (req.method === 'POST' && url === '/api/admin/notification') { const input = await body(req); const title = String(input.title || '').trim(); const content = String(input.body || '').trim(); if (!title || !content) return send(res, 400, { error: '通知标题和内容不能为空' }); const notification = { id: crypto.randomUUID(), title, body: content, splash: input.splash === true, createdAt: new Date().toISOString() }; db.notifications.push(notification); save(); return send(res, 201, notification); }
    if (req.method === 'PATCH' && url.match(/^\/api\/admin\/notification\/[^/]+$/)) { const input = await body(req); if (typeof input.splash !== 'boolean') return send(res, 400, { error: '开屏显示设置无效' }); const id = decodeURIComponent(url.split('/').pop()); const notification = db.notifications.find(item => item.id === id); if (!notification) return send(res, 404, { error: '通知不存在' }); notification.splash = input.splash; save(); return send(res, 200, notification); }
    if (req.method === 'DELETE' && url.match(/^\/api\/admin\/notification\/[^/]+$/)) { const id = decodeURIComponent(url.split('/').pop()); const index = db.notifications.findIndex(item => item.id === id); if (index < 0) return send(res, 404, { error: '通知不存在' }); db.notifications.splice(index, 1); save(); return send(res, 200, { id }); }
    if (req.method === 'POST' && url === '/api/admin/backup') { const filename = backupData(); return send(res, 200, { filename, message: '数据备份已完成' }); }
    if (req.method === 'GET' && url.match(/^\/api\/admin\/backup\/[^/]+$/)) { const filename = decodeURIComponent(url.split('/').pop()); const backupPath = resolveBackupPath(filename); res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }); return res.end(fs.readFileSync(backupPath)); }
    if (req.method === 'DELETE' && url.match(/^\/api\/admin\/backup\/[^/]+$/)) { const filename = decodeURIComponent(url.split('/').pop()); const backupPath = resolveBackupPath(filename); if (listBackups().length <= 1) return send(res, 400, { error: '至少需要保留一个数据备份' }); fs.unlinkSync(backupPath); return send(res, 200, { filename, message: '备份已删除' }); }
    if (req.method === 'POST' && url === '/api/admin/restore') { const input = await body(req); const filename = input.filename ? restoreBackup(String(input.filename)) : restoreLatestBackup(); return send(res, 200, { filename, message: '数据备份已恢复' }); }
    if (req.method === 'POST' && url === '/api/admin/shutdown') { send(res, 200, { message: '服务器正在关闭' }); setTimeout(() => server.close(() => process.exit(0)), 50); return; }
    if (req.method === 'GET' && url === '/api/admin/users') return send(res, 200, db.users.map(user => ({ ...publicUser(user), collection: userCollection(user) })));
    if (req.method === 'POST' && url === '/api/admin/user') { const input = await body(req); const username = String(input.username || '').trim(); const password = String(input.password || ''); if (username.length < 2 || password.length < 6) return send(res, 400, { error: '用户名至少 2 位，密码至少 6 位' }); if (db.users.some(user => user.username.toLowerCase() === username.toLowerCase())) return send(res, 409, { error: '用户名已存在' }); const user = { id: crypto.randomUUID(), username, passwordHash: passwordHash(password), health: 10, banned: false, createdAt: new Date().toISOString() }; db.users.push(user); db.draws[user.id] = []; save(); return send(res, 201, publicUser(user)); }
    if (req.method === 'DELETE' && url.match(/^\/api\/admin\/user\/[^/]+$/)) { const id = decodeURIComponent(url.split('/').pop()); const index = db.users.findIndex(user => user.id === id); if (index < 0) return send(res, 404, { error: '用户不存在' }); db.users.splice(index, 1); delete db.draws[id]; delete db.usedClubCodes[id]; for (const [token, userId] of sessions) if (userId === id) sessions.delete(token); save(); return send(res, 200, { id }); }
    if (req.method === 'POST' && url.match(/^\/api\/admin\/user\/[^/]+\/status$/)) { const id = decodeURIComponent(url.split('/')[4]); const user = db.users.find(item => item.id === id); if (!user) return send(res, 404, { error: '用户不存在' }); const input = await body(req); user.banned = Boolean(input.banned); save(); return send(res, 200, publicUser(user)); }
    if (req.method === 'POST' && url.match(/^\/api\/admin\/user\/[^/]+\/health$/)) { const id = decodeURIComponent(url.split('/')[4]); const user = db.users.find(item => item.id === id); if (!user) return send(res, 404, { error: '用户不存在' }); const input = await body(req); const health = Number(input.health); if (!Number.isFinite(health) || health < 0) return send(res, 400, { error: '当前血量须为大于或等于 0 的数值' }); user.health = health; delete user.maxHealth; save(); return send(res, 200, publicUser(user)); }
    if (req.method === 'POST' && url.match(/^\/api\/admin\/user\/[^/]+\/password$/)) { const id = decodeURIComponent(url.split('/')[4]); const user = db.users.find(item => item.id === id); if (!user) return send(res, 404, { error: '用户不存在' }); const input = await body(req); const newPassword = String(input.newPassword || ''); if (newPassword.length < 6) return send(res, 400, { error: '新密码至少 6 位' }); user.passwordHash = passwordHash(newPassword); save(); return send(res, 200, { id, message: '用户密码已更新' }); }
    if (req.method === 'POST' && url.match(/^\/api\/admin\/user\/[^/]+\/relic$/)) { const id = decodeURIComponent(url.split('/')[4]); const input = await body(req); const user = db.users.find(item => item.id === id); const relic = db.relics.find(item => item.id === String(input.relicId)); if (!user || !relic) return send(res, 404, { error: '用户或藏品不存在' }); db.draws[user.id] = db.draws[user.id] || []; if (db.draws[user.id].includes(relic.id)) return send(res, 409, { error: '该用户已拥有此藏品，不能重复添加' }); db.draws[user.id].push(relic.id); save(); return send(res, 200, { collection: userCollection(user) }); }
    if (req.method === 'DELETE' && url.match(/^\/api\/admin\/user\/[^/]+\/relic\/[^/]+$/)) { const parts = url.split('/'); const user = db.users.find(item => item.id === decodeURIComponent(parts[4])); const inventory = db.draws[user?.id] || []; const index = inventory.indexOf(decodeURIComponent(parts[6])); if (!user || index < 0) return send(res, 404, { error: '用户或藏品不存在' }); inventory.splice(index, 1); save(); return send(res, 200, { collection: userCollection(user) }); }
    if (req.method === 'GET' && url === '/api/admin/drop-rates') return send(res, 200, db.clubs.filter(club => club.active).map(club => ({ id: club.id, name: club.name, relicWeights: club.relicWeights || {} })));
    if (req.method === 'POST' && url === '/api/admin/drop-rates') { const input = await body(req); const club = db.clubs.find(item => item.id === String(input.clubId || '').trim().toUpperCase()); if (!club) return send(res, 404, { error: '社团不存在' }); const weights = db.relics.map(relic => Number(input.weights?.[relic.id])); if (weights.some(weight => !Number.isFinite(weight) || weight < 0 || weight > 100 || Math.abs(weight * 10 - Math.round(weight * 10)) > 1e-8)) return send(res, 400, { error: '每件藏品的权重必须为 0% 到 100% 之间的 0.1% 刻度' }); const totalUnits = weights.reduce((sum, weight) => sum + Math.round(weight * 10), 0); if (db.relics.length && totalUnits !== 1000) return send(res, 400, { error: `全部藏品的总权重必须为 100%（当前 ${(totalUnits / 10).toFixed(1)}%）` }); club.relicWeights = Object.fromEntries(db.relics.map((relic, index) => [relic.id, weights[index]])); save(); return send(res, 200, { id: club.id, relicWeights: club.relicWeights }); }
    if (req.method === 'POST' && url === '/api/admin/club') { const input = await body(req); const id = String(input.id || '').trim().toUpperCase(); if (!id || !input.name) return send(res, 400, { error: '代码和名称不能为空' }); const existing = db.clubs.find(c => c.id === id); if (existing) Object.assign(existing, { name: input.name, description: input.description || '', active: input.active !== false }); else { const club = { id, name: input.name, description: input.description || '', active: true, relicWeights: Object.fromEntries(db.relics.map(relic => [relic.id, 1])) }; db.clubs.push(club); normalizeRelicWeights(club); } save(); return send(res, 200, db.clubs); }
    if (req.method === 'POST' && url === '/api/admin/relic') { const input = await body(req); const name = String(input.name || '').trim(); if (!name || !input.type || !input.rarity) return send(res, 400, { error: '名称、属性和稀有度不能为空' }); const health = integerOrDefault(input.health, 0, Number.MIN_SAFE_INTEGER); const attack = integerOrDefault(input.attack, 50, Number.MIN_SAFE_INTEGER); const defense = integerOrDefault(input.defense, 50, Number.MIN_SAFE_INTEGER); const critRate = integerOrDefault(input.critRate, 1, -3, 3); const dodgeRate = integerOrDefault(input.dodgeRate, 1, -3, 3); const recovery = integerOrDefault(input.recovery, 8, Number.MIN_SAFE_INTEGER); if ([health, attack, defense, critRate, dodgeRate, recovery].some(value => value === null)) return send(res, 400, { error: '血量、伤害、防御和血量恢复须为整数；暴击和闪避须为 -3 到 3 的整数' }); const relic = { id: `r${Date.now()}`, name, type: input.type, rarity: input.rarity, health, attack, defense, critRate, dodgeRate, recovery, ability: input.ability || '暂无特殊能力。', color: input.color || 'cyan' }; db.relics.push(relic); db.clubs.forEach(club => { club.relicWeights = club.relicWeights || {}; club.relicWeights[relic.id] = 1; normalizeRelicWeights(club); }); save(); return send(res, 201, relic); }
    if (req.method === 'DELETE' && url.match(/^\/api\/admin\/relic\/[^/]+$/)) { const id = decodeURIComponent(url.split('/').pop()); const index = db.relics.findIndex(relic => relic.id === id); if (index < 0) return send(res, 404, { error: '藏品不存在' }); db.relics.splice(index, 1); db.clubs.forEach(club => { if (club.relicWeights) delete club.relicWeights[id]; }); Object.keys(db.draws).forEach(userId => { db.draws[userId] = (db.draws[userId] || []).filter(relicId => relicId !== id); }); save(); return send(res, 200, { id }); }
    if (req.method === 'DELETE' && url.startsWith('/api/admin/club/')) { const id = decodeURIComponent(url.split('/').pop()); const club = db.clubs.find(c => c.id === id); if (!club) return send(res, 404, { error: '社团不存在' }); club.active = false; save(); return send(res, 200, db.clubs); }
    return send(res, 404, { error: '接口不存在' });
}
const server = http.createServer(async (req, res) => { const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname; if (url.startsWith('/api/')) { try { await api(req, res, url); } catch (error) { send(res, error.statusCode || 500, { error: error.message }); } return; } if (url === '/') { res.writeHead(302, { Location: '/Index/User/User.html' }); return res.end(); } const safe = path.normalize(url).replace(/^([/\\])+/, ''); const file = path.join(root, safe); if (!file.startsWith(root)) return send(res, 403, 'Forbidden', 'text/plain'); fs.readFile(file, (error, content) => { if (error) return send(res, 404, 'Not found', 'text/plain'); const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }; send(res, 200, content, types[path.extname(file)] || 'application/octet-stream'); }); });
server.listen(PORT, () => console.log(`Clubnight online: http://localhost:${PORT}`));