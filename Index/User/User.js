const $ = selector => document.querySelector(selector);
let token = localStorage.getItem('relic-token') || '';
let account = null;
let currentRelic = null;
let siteNotifications = [];
let clientServerOpen = true;
const status = $('#status');
const rarityClass = rarity => rarity === '传说' ? 'legendary' : rarity === '史诗' ? 'epic' : rarity === '稀有' ? 'rare' : 'common';
function escapeHtml(value) { return String(value).replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character])); }
function renderMarkdown(source) { return String(source || '').split(/\n{2,}/).map(block => { const lines = block.split('\n').map(escapeHtml); const inline = line => line.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>'); const escapedBlock = lines.join('\n'); if (lines.every(line => /^- /.test(line))) return `<ul>${lines.map(line => `<li>${inline(line.slice(2))}</li>`).join('')}</ul>`; if (/^### /.test(escapedBlock)) return `<h4>${inline(escapedBlock.slice(4))}</h4>`; if (/^## /.test(escapedBlock)) return `<h3>${inline(escapedBlock.slice(3))}</h3>`; if (/^# /.test(escapedBlock)) return `<h2>${inline(escapedBlock.slice(2))}</h2>`; return `<p>${inline(escapedBlock.replace(/\n/g, '<br>'))}</p>`; }).join(''); }
function setTheme(isDark) { document.body.classList.toggle('dark-mode', isDark); $('#themeToggle').textContent = isDark ? '浅色模式' : '深色模式'; localStorage.setItem('relic-theme', isDark ? 'dark' : 'light'); }
setTheme(localStorage.getItem('relic-theme') === 'dark');
$('#themeToggle').addEventListener('click', () => setTheme(!document.body.classList.contains('dark-mode')));
function authHeaders() { return token ? { Authorization: `Bearer ${token}` } : {}; }
function relicTotal(collection, key, fallbackKey) { return Math.round(collection.reduce((sum, relic) => {
    const value = Number(relic[key] ?? (fallbackKey ? relic[fallbackKey] : undefined) ?? 0);
    return sum + (Number.isFinite(value) ? value : 0);
}, 0)); }
function showAccount(user, collection) { account = user; const healthBonus = relicTotal(collection, 'health'); const health = Math.round(Number(user.health) || 0) + healthBonus; $('#authPanel').classList.add('hidden'); $('#loginTrigger').classList.add('hidden'); $('#accountBar').classList.remove('hidden'); $('#playerStats').classList.remove('hidden'); $('#accessPanel').classList.remove('hidden'); $('#collectionPanel').classList.remove('hidden'); $('#accountName').textContent = user.username; $('#healthDisplay').textContent = `HP ${health}`; renderCollection(collection); renderPlayerStats(user, collection); }
function renderCollection(collection) { $('#collectionCount').textContent = `${collection.length} ITEMS`; $('#collectionList').innerHTML = collection.length ? collection.map(relic => `<button class="collection-item ${relic.color}" data-id="${relic.id}"><b>${relic.type}</b><strong>${relic.name}</strong><span>${relic.rarity} · 血 ${relic.health ?? 0} · 攻 ${relic.attack ?? relic.power} · 防 ${relic.defense ?? relic.guard}</span></button>`).join('') : '<p class="muted">收藏档案为空，完成第一次抽取。</p>'; }
function renderPlayerStats(user, collection) {
    const total = (key, fallbackKey) => relicTotal(collection, key, fallbackKey);
    const healthBonus = total('health');
    const stats = [
        { label: '血量', value: Math.round(Number(user.health) || 0) + healthBonus },
        { label: '伤害', value: total('attack', 'power') },
        { label: '防御', value: total('defense', 'guard') },
        { label: '暴击', value: total('critRate', 'crit') },
        { label: '闪避', value: total('dodgeRate', 'dodge') },
        { label: '血量恢复', value: total('recovery', 'recovery') }
    ];
    $('#playerStatsGrid').innerHTML = stats.map(stat => `<div class="player-stat"><strong>${stat.value}</strong><span>${stat.label}</span>${stat.detail ? `<small>${stat.detail}</small>` : ''}</div>`).join('');
}
function renderRelic(relic) { currentRelic = relic; const attack = relic.attack ?? relic.power; const defense = relic.defense ?? relic.guard; $('#relicCard').innerHTML = `<div class="relic-art ${relic.color}"><span>${relic.type}</span><strong>${relic.name.slice(0, 1)}</strong><small>NO.${relic.id.replace('r', '0')}</small></div><div class="relic-info"><div class="card-top"><span class="tag ${rarityClass(relic.rarity)}">${relic.rarity}</span><span class="type">${relic.type}属性</span></div><h2>${relic.name}</h2><p>${relic.ability}</p><div class="stats"><div><b>${relic.health ?? 0}</b><span>血量</span></div><div><b>${attack}</b><span>伤害</span></div><div><b>${defense}</b><span>防御</span></div><div><b>${relic.critRate}</b><span>暴击</span></div><div><b>${relic.dodgeRate}</b><span>闪避</span></div><div><b>${relic.recovery}</b><span>血量恢复</span></div></div></div>`; $('#relicSection').classList.remove('hidden'); }
async function authenticate(register) { const response = await fetch(`/api/auth/${register ? 'register' : 'login'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: $('#username').value, password: $('#password').value }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error); token = data.token; localStorage.setItem('relic-token', token); showAccount(data.user, data.collection); $('#authStatus').textContent = register ? '账号创建成功，欢迎接入。' : '登录成功。'; }
$('#authForm').addEventListener('submit', async event => { event.preventDefault(); $('#authStatus').textContent = '正在验证身份……'; try { await authenticate(false); } catch (error) { $('#authStatus').textContent = error.message; } });
$('#registerButton').addEventListener('click', async () => { $('#authStatus').textContent = '正在创建收藏档案……'; try { await authenticate(true); } catch (error) { $('#authStatus').textContent = error.message; } });
$('#logoutButton').addEventListener('click', () => { token = ''; account = null; localStorage.removeItem('relic-token'); location.reload(); });
$('#passwordTrigger').addEventListener('click', () => { $('#passwordStatus').textContent = ''; $('#passwordForm').reset(); $('#passwordPanel').classList.remove('hidden'); });
$('#closePassword').addEventListener('click', () => $('#passwordPanel').classList.add('hidden'));
$('#passwordForm').addEventListener('submit', async event => { event.preventDefault(); const newPassword = $('#newPassword').value; if (newPassword !== $('#confirmPassword').value) { $('#passwordStatus').textContent = '两次输入的新密码不一致。'; return; } $('#passwordStatus').textContent = '正在更新密码……'; const response = await fetch('/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify({ currentPassword: $('#currentPassword').value, newPassword }) }); const data = await response.json(); $('#passwordStatus').textContent = response.ok ? '密码已更新，请使用新密码登录。' : data.error; if (response.ok) { $('#passwordForm').reset(); setTimeout(() => $('#passwordPanel').classList.add('hidden'), 800); } });
$('#loginTrigger').addEventListener('click', () => $('#authPanel').classList.remove('hidden'));
$('#closeAuth').addEventListener('click', () => $('#authPanel').classList.add('hidden'));
$('#aboutTrigger').addEventListener('click', () => $('#aboutPanel').classList.remove('hidden'));
$('#closeAbout').addEventListener('click', () => $('#aboutPanel').classList.add('hidden'));
$('#notificationTrigger').addEventListener('click', () => { renderNotifications(siteNotifications); $('#notificationPanel').classList.remove('hidden'); });
$('#closeNotification').addEventListener('click', () => $('#notificationPanel').classList.add('hidden'));
function renderNotifications(notifications) { $('#notificationList').innerHTML = ''; if (!notifications.length) { $('#notificationList').innerHTML = '<p class="muted">暂无通知。</p>'; return; } notifications.forEach(notification => { const item = document.createElement('article'); item.innerHTML = `<small>${new Date(notification.createdAt).toLocaleString('zh-CN')}</small><h3></h3><div class="markdown-body"></div>`; item.querySelector('h3').textContent = notification.title; item.querySelector('.markdown-body').innerHTML = renderMarkdown(notification.body); $('#notificationList').append(item); }); }
function renderVersionHistory(history) { $('#versionHistory').innerHTML = ''; if (!history.length) { $('#versionHistory').innerHTML = '<p class="muted">暂无版本历史。</p>'; return; } history.forEach(version => { const item = document.createElement('article'); item.innerHTML = '<div><strong></strong><span></span><small></small></div><div class="markdown-body"></div>'; item.querySelector('strong').textContent = `${version.name} / ${version.englishName} · v${version.number}`; item.querySelector('span').textContent = version.title; item.querySelector('small').textContent = new Date(version.createdAt).toLocaleString('zh-CN'); item.querySelector('.markdown-body').innerHTML = renderMarkdown(version.body); $('#versionHistory').append(item); }); }
function setClientServerOpen(isOpen) {
    clientServerOpen = isOpen;
    if (isOpen) return;
    token = '';
    account = null;
    localStorage.removeItem('relic-token');
    ['#themeToggle', '#loginTrigger', '#adminLink', '#authPanel', '#accountBar', '#playerStats', '#accessPanel', '#collectionPanel', '#relicSection'].forEach(selector => $(selector).classList.add('hidden'));
    $('#serverClosedNotice').classList.remove('hidden');
}
async function loadSiteContent() { try { const response = await fetch('/api/content'); const content = await response.json(); if (!response.ok) throw new Error(content.error); document.body.classList.toggle('vampire-wolf', content.clientStyle === 'vampire-wolf'); $('#aboutTitle').textContent = content.about.title; $('#aboutBody').innerHTML = renderMarkdown(content.about.body); $('#versionTitle').textContent = content.version.title; $('#versionName').textContent = `${content.version.name} / ${content.version.englishName}`; $('#versionNumber').textContent = `v${content.version.number}`; $('#footerVersion').textContent = `${content.version.englishName.toUpperCase()} / v${content.version.number}`; $('#versionBody').innerHTML = renderMarkdown(content.version.body); renderVersionHistory(content.versionHistory || []); siteNotifications = content.notifications || []; const splashNotifications = siteNotifications.filter(notification => notification.splash === true); renderNotifications(splashNotifications); if (splashNotifications.length) $('#notificationPanel').classList.remove('hidden'); setClientServerOpen(content.clientServerOpen !== false); const registrationEnabled = content.clientRegistrationEnabled !== false; $('#registerButton').disabled = !registrationEnabled; $('#authStatus').textContent = registrationEnabled ? '首次进入？创建一个收藏档案。' : '管理员已关闭客户端注册。'; } catch (error) { $('#notificationList').innerHTML = '<p class="muted">通知暂时不可用。</p>'; } }
$('#versionTrigger').addEventListener('click', () => $('#versionPanel').classList.remove('hidden'));
$('#closeVersion').addEventListener('click', () => $('#versionPanel').classList.add('hidden'));
async function initializeClient() {
    await loadSiteContent();
    if (!clientServerOpen) return;
    if (token) fetch('/api/auth/me', { headers: authHeaders() }).then(response => response.ok ? response.json() : Promise.reject()).then(data => showAccount(data.user, data.collection)).catch(() => { localStorage.removeItem('relic-token'); token = ''; });
    else $('#authPanel').classList.remove('hidden');
}
initializeClient();
$('#drawButton').addEventListener('click', async () => { const code = $('#clubCode').value.trim(); if (!code) { status.textContent = '请输入社团代码。'; return; } status.textContent = '正在同步藏品协议……'; $('#drawButton').disabled = true; try { const response = await fetch('/api/draw', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify({ code }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error); $('#clubCode').value = ''; status.textContent = `已接入 ${data.club.name} · 藏品已解码`; $('#drawCount').textContent = `收藏档案 / ${data.total} 次接入`; renderRelic(data.relic); renderCollection(data.collection); if (data.user) showAccount(data.user, data.collection); } catch (error) { status.textContent = error.message; } finally { $('#drawButton').disabled = false; } });
