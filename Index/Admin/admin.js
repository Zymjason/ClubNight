const $ = selector => document.querySelector(selector);
$('#adminAuthStatus').setAttribute('role', 'status');
$('#adminAuthStatus').setAttribute('aria-live', 'polite');
$('#registrationSettingsStatus').setAttribute('aria-live', 'polite');
let clubs = [];
let adminToken = localStorage.getItem('relic-admin-token') || '';
window.addEventListener('unhandledrejection', event => {
    const error = event.reason;
    $('#message').textContent = `操作失败：${error instanceof Error ? error.message : String(error)}`;
    console.error('管理端操作失败', error);
});
function setTheme(isDark) { document.body.classList.toggle('dark-mode', isDark); $('#themeToggle').textContent = isDark ? '浅色模式' : '深色模式'; localStorage.setItem('relic-theme', isDark ? 'dark' : 'light'); }
setTheme(localStorage.getItem('relic-theme') === 'dark');
$('#themeToggle').addEventListener('click', () => setTheme(!document.body.classList.contains('dark-mode')));
function adminHeaders() { return { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` }; }
async function refreshClubs() {
    const response = await fetch('/api/clubs', { headers: adminHeaders() });
    if (!response.ok) throw new Error('社团清单加载失败');
    clubs = await response.json();
    $('#clubTotal').textContent = `${clubs.length} ACTIVE`;
    $('#clubList').innerHTML = clubs.map(club => `<article><div><strong>${club.name}</strong><span>${club.id}</span><small>${club.description}</small></div><button data-id="${club.id}" title="停用社团">×</button></article>`).join('');
    document.querySelectorAll('#clubList button').forEach(button => button.addEventListener('click', async () => {
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        try {
            const result = await fetch(`/api/admin/club/${encodeURIComponent(button.dataset.id)}`, { method: 'DELETE', headers: adminHeaders() });
            const data = await result.json();
            if (!result.ok) throw new Error(data.error || '停用社团失败');
            $('#message').textContent = '社团已停用。';
            await refreshClubModules();
        } catch (error) {
            $('#message').textContent = `社团停用失败：${error.message}`;
        } finally {
            button.disabled = false;
            button.removeAttribute('aria-busy');
        }
    }));
}
async function loadUsers() { const response = await fetch('/api/admin/users', { headers: adminHeaders() }); if (!response.ok) throw new Error('管理员登录已失效'); const users = await response.json(); if (!Array.isArray(users)) throw new Error('用户数据格式错误'); $('#userTotal').textContent = `${users.length} USERS`; $('#userList').innerHTML = users.length ? users.map(user => `<article class="user-card ${user.banned ? 'is-banned' : ''}"><div class="user-summary"><strong>${user.username}</strong><span>${user.banned ? '已封禁' : '正常'} · HP ${user.health}</span><small>注册于 ${new Date(user.createdAt).toLocaleDateString('zh-CN')}</small><div class="user-actions"><button data-action="health" data-user-id="${user.id}">改血量</button><button data-action="ban" data-user-id="${user.id}">${user.banned ? '解封' : '封禁'}</button><button data-action="delete" data-user-id="${user.id}">删除用户</button></div></div><div class="user-relics"><div class="grant-row"><select data-relic-select="${user.id}">${rateRelics.map(relic => `<option value="${relic.id}">${relic.name}</option>`).join('')}</select><button data-action="grant" data-user-id="${user.id}">发放</button></div>${user.collection.length ? user.collection.map(relic => `<span>${relic.type} ${relic.name}<button data-action="remove-relic" data-user-id="${user.id}" data-relic-id="${relic.id}">×</button></span>`).join('') : '<small>暂无藏品</small>'}</div></article>`).join('') : '<p class="muted">暂无注册用户。</p>'; }
async function loadRelics() { const response = await fetch('/api/relics', { headers: adminHeaders() }); if (!response.ok) throw new Error('藏品目录加载失败'); const relics = await response.json(); if (!Array.isArray(relics)) throw new Error('藏品目录数据格式错误'); rateRelics = relics; $('#relicList').innerHTML = relics.map(relic => `<article class="catalog-relic"><div><b>${relic.type}</b><strong>${relic.name}</strong><span>${relic.rarity} · 血量 ${relic.health ?? 0} · 伤害 ${relic.attack ?? relic.power} · 防御 ${relic.defense ?? relic.guard} · 暴击 ${relic.critRate ?? 1} · 闪避 ${relic.dodgeRate ?? 1} · 恢复 ${relic.recovery ?? 8}</span></div>${can('relics:write') || can('catalog:write') ? `<button data-action="delete-relic" data-relic-id="${relic.id}" title="删除藏品">删除</button>` : ''}</article>`).join(''); }
let rateClubs = [];
let rateRelics = [];
const ratePresets = [0, 10, 25, 50, 75, 100];
async function loadRates() { const [ratesResponse, relicsResponse] = await Promise.all([fetch('/api/admin/drop-rates', { headers: adminHeaders() }), fetch('/api/relics', { headers: adminHeaders() })]); if (!ratesResponse.ok) throw new Error('管理员登录已失效'); rateClubs = await ratesResponse.json(); rateRelics = await relicsResponse.json(); if (!Array.isArray(rateClubs) || !Array.isArray(rateRelics)) throw new Error('概率数据格式错误'); $('#rateClub').innerHTML = rateClubs.map(club => `<option value="${escapeHtml(club.id)}">${escapeHtml(club.name)} / ${escapeHtml(club.id)}</option>`).join(''); renderRates(); }
async function refreshClubModules() { const tasks = [refreshClubs()]; if (can('drop-rates:write')) tasks.push(loadRates()); await Promise.all(tasks); }
function distributeRateUnits(totalUnits, relicIds, sourceWeights) {
    if (!relicIds.length) return {};
    const source = relicIds.map(id => Math.max(0, Number(sourceWeights[id]) || 0));
    const sourceTotal = source.reduce((sum, weight) => sum + weight, 0);
    const normalized = sourceTotal ? source.map(weight => weight / sourceTotal * totalUnits) : relicIds.map(() => totalUnits / relicIds.length);
    const units = normalized.map(Math.floor);
    let remainder = totalUnits - units.reduce((sum, value) => sum + value, 0);
    const order = normalized.map((value, index) => ({ index, fraction: value - units[index] })).sort((left, right) => right.fraction - left.fraction);
    for (let index = 0; index < remainder; index += 1) units[order[index].index] += 1;
    return Object.fromEntries(relicIds.map((id, index) => [id, units[index]]));
}
function currentRateClub() { return rateClubs.find(item => item.id === $('#rateClub').value) || rateClubs[0]; }
function renderRateTotal() {
    const total = [...document.querySelectorAll('#rateList input[data-relic-id]')].reduce((sum, input) => sum + (Number(input.value) || 0), 0);
    $('#rateTotal').textContent = `总权重 ${total.toFixed(1)}%`;
}
function renderRates() {
    const club = currentRateClub();
    $('#equalizeRates').disabled = !club || rateRelics.length < 2;
    if (!club) {
        $('#rateList').innerHTML = '';
        $('#rateTotal').textContent = '总权重 0.0%';
        return;
    }
    const weights = distributeRateUnits(1000, rateRelics.map(relic => relic.id), club.relicWeights || {});
    $('#rateList').innerHTML = rateRelics.map((relic, index) => `<div class="rate-row"><label class="rate-name" for="rate-value-${index}"><b>${escapeHtml(relic.name)}</b><small>${escapeHtml(relic.type)} · ${escapeHtml(relic.rarity)}</small></label><input id="rate-value-${index}" type="range" min="0" max="100" step="0.1" data-relic-id="${escapeHtml(relic.id)}" value="${(weights[relic.id] / 10).toFixed(1)}" aria-label="${escapeHtml(relic.name)}权重" ${rateRelics.length === 1 ? 'disabled title="仅有一件藏品，权重固定为 100%"' : ''}><output>${(weights[relic.id] / 10).toFixed(1)}%</output><div class="rate-presets" aria-label="${escapeHtml(relic.name)}概率预设">${ratePresets.map(preset => `<button type="button" data-rate-preset="${preset}" aria-pressed="false" ${rateRelics.length === 1 ? 'disabled' : ''}>${preset}%</button>`).join('')}</div></div>`).join('');
    renderRateTotal();
    updateRatePresetStates();
}
function updateRatePresetStates() {
    for (const row of document.querySelectorAll('#rateList .rate-row')) {
        const input = row.querySelector('input[data-relic-id]');
        const value = Number(input.value);
        for (const button of row.querySelectorAll('[data-rate-preset]')) {
            button.setAttribute('aria-pressed', String(value === Number(button.dataset.ratePreset)));
        }
    }
}
function rebalanceRateControls(changedInput) {
    const inputs = [...document.querySelectorAll('#rateList input[data-relic-id]')];
    if (inputs.length === 1) {
        changedInput.value = '100.0';
        changedInput.closest('.rate-row').querySelector('output').textContent = '100.0%';
        renderRateTotal();
        updateRatePresetStates();
        return;
    }
    const changedId = changedInput.dataset.relicId;
    const remainingUnits = 1000 - Math.round(Number(changedInput.value) * 10);
    const otherInputs = inputs.filter(input => input !== changedInput);
    const otherWeights = Object.fromEntries(otherInputs.map(input => [input.dataset.relicId, Number(input.value)]));
    const redistributed = distributeRateUnits(remainingUnits, otherInputs.map(input => input.dataset.relicId), otherWeights);
    for (const input of inputs) {
        const units = input.dataset.relicId === changedId ? 1000 - remainingUnits : redistributed[input.dataset.relicId];
        input.value = (units / 10).toFixed(1);
        input.closest('.rate-row').querySelector('output').textContent = `${input.value}%`;
    }
    renderRateTotal();
    updateRatePresetStates();
}
$('#rateClub').addEventListener('change', renderRates);
$('#equalizeRates').addEventListener('click', () => {
    const inputs = [...document.querySelectorAll('#rateList input[data-relic-id]')];
    const weights = distributeRateUnits(1000, inputs.map(input => input.dataset.relicId), {});
    for (const input of inputs) {
        input.value = (weights[input.dataset.relicId] / 10).toFixed(1);
        input.closest('.rate-row').querySelector('output').textContent = `${input.value}%`;
    }
    renderRateTotal();
    updateRatePresetStates();
});
$('#rateList').addEventListener('input', event => {
    const input = event.target.closest('input[data-relic-id]');
    if (input) rebalanceRateControls(input);
});
$('#rateList').addEventListener('click', event => {
    const button = event.target.closest('button[data-rate-preset]');
    if (!button) return;
    const input = button.closest('.rate-row').querySelector('input[data-relic-id]');
    input.value = button.dataset.ratePreset;
    rebalanceRateControls(input);
});
$('#saveRates').addEventListener('click', async () => {
    const weights = Object.fromEntries([...document.querySelectorAll('#rateList input[data-relic-id]')].map(input => [input.dataset.relicId, Number(input.value)]));
    try {
        const response = await fetch('/api/admin/drop-rates', { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ clubId: $('#rateClub').value, weights }) });
        const data = await response.json();
        $('#message').textContent = response.ok ? '社团抽取概率已更新。' : data.error;
        if (response.ok) {
            const club = rateClubs.find(item => item.id === data.id);
            if (club) club.relicWeights = data.relicWeights;
            renderRates();
        }
    } catch (error) {
        $('#message').textContent = `社团抽取概率保存失败：${error.message}`;
    }
});
$('#clubForm').addEventListener('submit', async event => { event.preventDefault(); const response = await fetch('/api/admin/club', { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ id: $('#clubId').value, name: $('#clubName').value, description: $('#clubDescription').value }) }); const data = await response.json(); $('#message').textContent = response.ok ? '配置已写入，客户端立即生效。' : data.error; if (response.ok) { event.target.reset(); try { await refreshClubModules(); } catch (error) { $('#message').textContent = `配置已保存，但社团数据同步失败：${error.message}`; } } });
$('#relicForm').addEventListener('submit', async event => { event.preventDefault(); const response = await fetch('/api/admin/relic', { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ name: $('#relicName').value, type: $('#relicType').value, rarity: $('#relicRarity').value, health: $('#relicHealth').value, attack: $('#relicAttack').value, defense: $('#relicDefense').value, critRate: $('#relicCritRate').value, dodgeRate: $('#relicDodgeRate').value, recovery: $('#relicRecovery').value, ability: $('#relicAbility').value }) }); const data = await response.json(); $('#message').textContent = response.ok ? `藏品 ${data.name} 已加入目录。` : data.error; if (response.ok) { event.target.reset(); await loadRelics(); await loadRates(); } });
$('#userForm').addEventListener('submit', async event => { event.preventDefault(); const response = await fetch('/api/admin/user', { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ username: $('#userName').value, password: $('#userPassword').value }) }); const data = await response.json(); $('#message').textContent = response.ok ? `用户 ${data.username} 已创建。` : data.error; if (response.ok) { event.target.reset(); loadUsers(); } });
$('#userList').addEventListener('click', async event => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.dataset.action === 'password') return;
    event.preventDefault();
    const userId = button.dataset.userId;
    const action = button.dataset.action;
    try {
        let response;
        if (action === 'delete') {
            if (!confirm('确认删除该用户及其收藏吗？')) return;
            response = fetch(`/api/admin/user/${encodeURIComponent(userId)}`, { method: 'DELETE', headers: adminHeaders() });
        } else if (action === 'ban') {
            response = fetch(`/api/admin/user/${encodeURIComponent(userId)}/status`, { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ banned: button.textContent === '封禁' }) });
        } else if (action === 'health') {
            const health = prompt('输入当前血量（无上限）', '10');
            if (health === null) return;
            const value = Number(health);
            if (!Number.isFinite(value) || value < 0) {
                $('#message').textContent = '血量须为大于或等于 0 的数值。';
                return;
            }
            response = fetch(`/api/admin/user/${encodeURIComponent(userId)}/health`, { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ health: value }) });
        } else if (action === 'grant') {
            const select = document.querySelector(`[data-relic-select="${userId}"]`);
            if (!select?.value) {
                $('#message').textContent = '请先选择要发放的藏品。';
                return;
            }
            response = fetch(`/api/admin/user/${encodeURIComponent(userId)}/relic`, { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ relicId: select.value }) });
        } else if (action === 'remove-relic') {
            response = fetch(`/api/admin/user/${encodeURIComponent(userId)}/relic/${encodeURIComponent(button.dataset.relicId)}`, { method: 'DELETE', headers: adminHeaders() });
        } else {
            return;
        }
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        $('#message').textContent = '正在更新用户档案……';
        const result = await response;
        const data = await result.json();
        if (!result.ok) throw new Error(data.error || '用户档案更新失败。');
        $('#message').textContent = action === 'delete' ? '用户已删除。' : '用户档案已更新。';
        await loadUsers();
    } catch (error) {
        $('#message').textContent = `用户档案更新失败：${error.message}`;
    } finally {
        button.disabled = false;
        button.removeAttribute('aria-busy');
    }
});
$('#relicList').addEventListener('click', async event => { const button = event.target.closest('button[data-action="delete-relic"]'); if (!button) return; event.preventDefault(); if (!confirm('删除后将从所有用户收藏和社团概率中移除，确认继续吗？')) return; const response = await fetch(`/api/admin/relic/${button.dataset.relicId}`, { method: 'DELETE', headers: adminHeaders() }); const data = await response.json(); $('#message').textContent = response.ok ? '藏品已删除。' : data.error; if (response.ok) { await loadRelics(); if (can('drop-rates:write')) await loadRates(); if (can('users:read')) await loadUsers(); } });
function escapeMarkdownHtml(value) { return String(value).replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character])); }
function renderAdminMarkdown(source) { return String(source || '').split(/\n{2,}/).map(block => { const lines = block.split('\n').map(escapeMarkdownHtml); const inline = line => line.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>'); const escapedBlock = lines.join('\n'); if (lines.every(line => /^- /.test(line))) return `<ul>${lines.map(line => `<li>${inline(line.slice(2))}</li>`).join('')}</ul>`; if (/^### /.test(escapedBlock)) return `<h4>${inline(escapedBlock.slice(4))}</h4>`; if (/^## /.test(escapedBlock)) return `<h3>${inline(escapedBlock.slice(3))}</h3>`; if (/^# /.test(escapedBlock)) return `<h2>${inline(escapedBlock.slice(2))}</h2>`; return `<p>${inline(escapedBlock.replace(/\n/g, '<br>'))}</p>`; }).join(''); }
function updateContentPreview() { $('#contentPreview').innerHTML = renderAdminMarkdown($('#contentBody').value); }
function updateVersionFields() { $('#versionFields').classList.toggle('hidden', $('#contentSection').value !== 'version'); }
let editingVersionId = null;
function resetVersionEditor() { editingVersionId = null; $('#contentSection').disabled = false; $('#saveContentButton').innerHTML = '保存内容 <b>→</b>'; $('#cancelVersionEdit').classList.add('hidden'); }
function renderAdminVersionHistory(history) { $('#adminVersionHistory').innerHTML = ''; if (!history.length) { $('#adminVersionHistory').innerHTML = '<p class="muted">暂无版本历史。</p>'; return; } history.forEach(version => { const item = document.createElement('article'); item.innerHTML = '<div><strong></strong><span></span><small></small></div><div class="markdown-body"></div><div class="version-actions"><button type="button" data-edit-version="">编辑</button><button type="button" data-delete-version="">删除</button></div>'; item.querySelector('strong').textContent = `${version.name} / ${version.englishName} · v${version.number}`; item.querySelector('span').textContent = version.title; item.querySelector('small').textContent = new Date(version.createdAt).toLocaleString('zh-CN'); item.querySelector('.markdown-body').innerHTML = renderAdminMarkdown(version.body); item.querySelector('[data-edit-version]').dataset.editVersion = version.id; item.querySelector('[data-delete-version]').dataset.deleteVersion = version.id; $('#adminVersionHistory').append(item); }); }
async function loadContentEditor() { const response = await fetch('/api/content'); if (!response.ok) throw new Error('内容读取失败'); const content = await response.json(); const section = $('#contentSection').value; $('#contentTitle').value = content[section].title; $('#contentBody').value = content[section].body; $('#versionName').value = content.version.name || '月圆之夜'; $('#versionEnglishName').value = content.version.englishName || 'Clubnight'; $('#versionNumber').value = content.version.number || '1.0.0'; renderAdminVersionHistory(content.versionHistory || []); updateVersionFields(); updateContentPreview(); }
$('#contentSection').addEventListener('change', loadContentEditor);
$('#contentBody').addEventListener('input', updateContentPreview);
$('#contentForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#saveContentButton');
    const idleLabel = button.innerHTML;
    const section = $('#contentSection').value;
    const isEditingVersion = Boolean(editingVersionId);
    const url = isEditingVersion ? `/api/admin/version/${encodeURIComponent(editingVersionId)}` : '/api/admin/content';
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    $('#message').textContent = section === 'about' ? '正在保存关于页面内容……' : '正在保存版本声明……';
    try {
        const response = await fetch(url, {
            method: isEditingVersion ? 'PATCH' : 'POST',
            headers: adminHeaders(),
            body: JSON.stringify({ section, title: $('#contentTitle').value, body: $('#contentBody').value, name: $('#versionName').value, englishName: $('#versionEnglishName').value, number: $('#versionNumber').value })
        });
        const data = await response.json();
        if (!response.ok) {
            $('#message').textContent = data.error || '内容保存失败。';
            return;
        }
        $('#message').textContent = isEditingVersion ? '版本声明已修改。' : '关于与版本声明已更新。';
        resetVersionEditor();
        try {
            await loadContentEditor();
        } catch (error) {
            $('#message').textContent = `内容已保存，但刷新失败：${error.message}`;
        }
    } catch (error) {
        $('#message').textContent = `内容保存失败：${error.message}`;
    } finally {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        button.innerHTML = editingVersionId ? idleLabel : '保存内容 <b>→</b>';
    }
});
$('#cancelVersionEdit').addEventListener('click', async () => {
    resetVersionEditor();
    try {
        await loadContentEditor();
    } catch (error) {
        $('#message').textContent = `版本内容刷新失败：${error.message}`;
    }
});
async function loadClientStyleSettings() {
    const response = await fetch('/api/content');
    const content = await response.json();
    if (!response.ok) throw new Error(content.error || '客户端风格读取失败');
    $('#clientStyle').value = content.clientStyle === 'vampire-wolf' ? 'vampire-wolf' : 'classic';
    $('#clientStyleStatus').textContent = $('#clientStyle').selectedOptions[0].textContent;
}
$('#clientStyleForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button');
    button.disabled = true;
    $('#clientStyleStatus').textContent = '正在保存客户端风格……';
    try {
        const response = await fetch('/api/admin/client-style', {
            method: 'POST',
            headers: adminHeaders(),
            body: JSON.stringify({ clientStyle: $('#clientStyle').value })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || '客户端风格保存失败');
        $('#clientStyle').value = data.clientStyle;
        $('#clientStyleStatus').textContent = '客户端风格已更新，刷新客户端页面后生效。';
        $('#message').textContent = '客户端网页风格已更新。';
    } catch (error) {
        $('#clientStyleStatus').textContent = error.message;
    } finally {
        button.disabled = false;
    }
});
function renderAdminNotifications(notifications) { $('#adminNotificationList').innerHTML = ''; if (!notifications.length) { $('#adminNotificationList').innerHTML = '<p class="muted">暂无已发布通知。</p>'; return; } notifications.forEach(notification => { const item = document.createElement('article'); item.innerHTML = '<div><small></small><strong></strong><div class="markdown-body"></div></div><div class="notification-actions"><label><input type="checkbox" data-notification-id="">开屏显示</label><button data-notification-id="">删除</button></div>'; item.querySelector('small').textContent = new Date(notification.createdAt).toLocaleString('zh-CN'); item.querySelector('strong').textContent = notification.title; item.querySelector('.markdown-body').innerHTML = renderAdminMarkdown(notification.body); const splashToggle = item.querySelector('input[data-notification-id]'); splashToggle.dataset.notificationId = notification.id; splashToggle.checked = notification.splash === true; item.querySelector('button').dataset.notificationId = notification.id; $('#adminNotificationList').append(item); }); }
async function loadAdminNotifications() { const response = await fetch('/api/content'); if (!response.ok) throw new Error('通知读取失败'); const content = await response.json(); renderAdminNotifications(content.notifications); }
$('#notificationForm').addEventListener('submit', async event => { event.preventDefault(); const response = await fetch('/api/admin/notification', { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ title: $('#notificationTitle').value, body: $('#notificationBody').value, splash: $('#notificationSplash').checked }) }); const data = await response.json(); $('#message').textContent = response.ok ? '通知已发布。' : data.error; if (response.ok) { event.target.reset(); loadAdminNotifications(); } });
$('#adminNotificationList').addEventListener('click', async event => { const button = event.target.closest('button[data-notification-id]'); if (!button || !confirm('确认删除这条通知吗？')) return; const response = await fetch(`/api/admin/notification/${button.dataset.notificationId}`, { method: 'DELETE', headers: adminHeaders() }); const data = await response.json(); $('#message').textContent = response.ok ? '通知已删除。' : data.error; if (response.ok) loadAdminNotifications(); });
$('#adminNotificationList').addEventListener('change', async event => { const toggle = event.target.closest('input[data-notification-id]'); if (!toggle) return; toggle.disabled = true; try { const response = await fetch(`/api/admin/notification/${toggle.dataset.notificationId}`, { method: 'PATCH', headers: adminHeaders(), body: JSON.stringify({ splash: toggle.checked }) }); const data = await response.json(); $('#message').textContent = response.ok ? (toggle.checked ? '已启用通知开屏显示。' : '已关闭通知开屏显示。') : data.error; if (!response.ok) toggle.checked = !toggle.checked; } catch (error) { toggle.checked = !toggle.checked; $('#message').textContent = `开屏设置保存失败：${error.message}`; } finally { toggle.disabled = false; } });
$('#adminVersionHistory').addEventListener('click', async event => {
    const editButton = event.target.closest('button[data-edit-version]');
    if (editButton) {
        try {
            const response = await fetch('/api/content');
            if (!response.ok) throw new Error('版本历史读取失败。');
            const content = await response.json();
            const version = content.versionHistory.find(item => item.id === editButton.dataset.editVersion);
            if (!version) throw new Error('版本记录不存在，请刷新后重试。');
            editingVersionId = version.id;
            $('#contentSection').value = 'version';
            $('#contentSection').disabled = true;
            $('#versionName').value = version.name;
            $('#versionEnglishName').value = version.englishName;
            $('#versionNumber').value = version.number;
            $('#contentTitle').value = version.title;
            $('#contentBody').value = version.body;
            $('#saveContentButton').innerHTML = '保存版本修改 <b>→</b>';
            $('#cancelVersionEdit').classList.remove('hidden');
            updateVersionFields();
            updateContentPreview();
            $('#contentForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (error) {
            $('#message').textContent = error.message;
        }
        return;
    }
    const deleteButton = event.target.closest('button[data-delete-version]');
    if (!deleteButton || !confirm('确认删除这条版本说明吗？删除后不可恢复。')) return;
    try {
        const response = await fetch(`/api/admin/version/${encodeURIComponent(deleteButton.dataset.deleteVersion)}`, { method: 'DELETE', headers: adminHeaders() });
        const data = await response.json();
        $('#message').textContent = response.ok ? '版本说明已删除。' : data.error;
        if (response.ok) {
            resetVersionEditor();
            await loadContentEditor();
        }
    } catch (error) {
        $('#message').textContent = `版本说明删除失败：${error.message}`;
    }
});
const renderUsersWithPasswordAction = loadUsers;
loadUsers = async function () { await renderUsersWithPasswordAction(); if (!can('users:write')) { document.querySelectorAll('#userList .user-actions,#userList .grant-row,#userList .user-relics button').forEach(element => element.classList.add('hidden')); return; } document.querySelectorAll('#userList .user-actions').forEach(actions => { if (actions.querySelector('[data-action="password"]')) return; const userId = actions.querySelector('[data-user-id]')?.dataset.userId; if (!userId) return; const button = document.createElement('button'); button.dataset.action = 'password'; button.dataset.userId = userId; button.textContent = '改密码'; actions.insertBefore(button, actions.lastElementChild); }); };
$('#userList').addEventListener('click', async event => {
    const button = event.target.closest('button[data-action="password"]');
    if (!button) return;
    try {
        const newPassword = prompt('输入该用户的新密码（至少 6 位）');
        if (!newPassword) return;
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        const response = await fetch(`/api/admin/user/${encodeURIComponent(button.dataset.userId)}/password`, { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ newPassword }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || '用户密码更新失败。');
        $('#message').textContent = '用户密码已更新。';
    } catch (error) {
        $('#message').textContent = `用户密码更新失败：${error.message}`;
    } finally {
        button.disabled = false;
        button.removeAttribute('aria-busy');
    }
});
let adminProfile = null;
function can(permission) { return adminProfile?.permissions?.includes(permission); }
function setSectionVisible(selector, visible) { const element = document.querySelector(selector); if (element) element.classList.toggle('hidden', !visible); }
function formatUptime(seconds) { const days = Math.floor(seconds / 86400); const hours = Math.floor(seconds % 86400 / 3600); const minutes = Math.floor(seconds % 3600 / 60); const remainingSeconds = seconds % 60; return `${days ? `${days}天 ` : ''}${hours}小时 ${minutes}分 ${remainingSeconds}秒`; }
function formatBytes(bytes) { if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`; if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`; return `${(bytes / 1024 ** 3).toFixed(1)} GB`; }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]); }
let metricsBaseUptime = 0;
let metricsMeasuredAt = 0;
let metricsRequestInFlight = false;
let metricsRefreshTimer = null;
let uptimeTicker = null;
function renderUptime() {
    if (!metricsMeasuredAt) return;
    const elapsed = Math.max(0, Math.floor((Date.now() - metricsMeasuredAt) / 1000));
    $('#serverUptime').textContent = formatUptime(metricsBaseUptime + elapsed);
}
async function loadMetrics() {
    if (metricsRequestInFlight) return;
    metricsRequestInFlight = true;
    try {
        const response = await fetch('/api/admin/metrics', { headers: adminHeaders() });
        if (!response.ok) throw new Error(response.status === 401 ? '管理员登录已失效' : `服务器返回 ${response.status}`);
        const metrics = await response.json();
        metricsBaseUptime = Number(metrics.uptime) || 0;
        metricsMeasuredAt = Date.parse(metrics.measuredAt) || Date.now();
        $('#serverStatus').textContent = metrics.status === 'online' ? '运行中' : '不可用';
        $('#serverStatus').classList.toggle('is-online', metrics.status === 'online');
        $('#onlineUsers').textContent = metrics.onlineUsers;
        $('#activeSessions').textContent = metrics.activeSessions;
        $('#cpuLoad').textContent = `${metrics.cpuLoad} / ${metrics.cpuCount}`;
        $('#memoryUsage').textContent = `${metrics.memoryUsagePercent}%`;
        $('#metricsUpdated').textContent = `${new Date(metrics.measuredAt).toLocaleTimeString('zh-CN')} · 启动于 ${new Date(metrics.startedAt).toLocaleString('zh-CN')} · Node ${metrics.nodeVersion}`;
        renderUptime();
    } catch (error) {
        $('#serverStatus').textContent = '连接中断';
        $('#serverStatus').classList.remove('is-online');
        $('#metricsUpdated').textContent = `刷新失败：${error.message} · 正在重试`;
    } finally {
        metricsRequestInFlight = false;
    }
}
async function loadBackups() { const response = await fetch('/api/admin/backups', { headers: adminHeaders() }); const backups = await response.json(); if (!response.ok) throw new Error(backups.error || '备份清单加载失败'); if (!Array.isArray(backups)) throw new Error('备份清单格式错误'); const totalSize = backups.reduce((total, backup) => total + backup.size, 0); $('#backupSummary').textContent = `${backups.length} 个备份 · 共 ${formatBytes(totalSize)} · Data/backups`; $('#backupList').innerHTML = backups.length ? backups.map(backup => `<article class="backup-item"><div><strong>${escapeHtml(backup.filename)}</strong><span>${new Date(backup.createdAt).toLocaleString('zh-CN')} · ${formatBytes(backup.size)}</span></div><div class="backup-actions"><button type="button" data-backup-action="restore" data-backup="${escapeHtml(backup.filename)}">恢复</button><button type="button" data-backup-action="download" data-backup="${escapeHtml(backup.filename)}">下载</button><button type="button" data-backup-action="delete" data-backup="${escapeHtml(backup.filename)}" ${backups.length <= 1 ? 'disabled title="至少保留一个备份"' : ''}>删除</button></div></article>`).join('') : '<p class="muted">还没有备份，请先创建一份数据备份。</p>'; }
async function loadProfile() { $('#profileUsername').value = adminProfile.admin.username; $('#adminRole').textContent = `${adminProfile.admin.roleLabel} · ${adminProfile.admin.twoFactorEnabled ? '双因素已启用' : '双因素未启用'}`; $('#twoFactorButton').textContent = adminProfile.admin.twoFactorEnabled ? '关闭动态验证码' : '设置动态验证码'; setSectionVisible('.profile-tools', can('profile:write')); const setLabeledSectionVisible = (label, visible) => { const section = [...document.querySelectorAll('.admin-section')].find(item => item.querySelector('.label')?.textContent.trim() === label); if (section) section.classList.toggle('hidden', !visible); }; setLabeledSectionVisible('用户管理', can('users:read') || can('users:write')); $('#userForm').classList.toggle('hidden', !can('users:write')); setLabeledSectionVisible('社团抽取概率', can('drop-rates:write') || can('catalog:write')); setLabeledSectionVisible('新增藏品协议', can('relics:write')); if (can('data:write')) loadBackups().catch(error => { $('#backupSummary').textContent = '备份清单加载失败'; $('#backupList').textContent = error.message; }); }
let availableAdminRoles = [];
let rolePermissionOptions = [];
async function loadRoles() {
    const response = await fetch('/api/admin/roles', { headers: adminHeaders() });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '管理员身份加载失败');
    if (!Array.isArray(data.builtIn) || !Array.isArray(data.custom) || !Array.isArray(data.options)) throw new Error('管理员身份数据格式错误');
    availableAdminRoles = [...data.builtIn, ...data.custom];
    rolePermissionOptions = data.options;
    $('#newAdminRole').innerHTML = availableAdminRoles.length ? availableAdminRoles.map(role => `<option value="${escapeHtml(role.id)}">${escapeHtml(role.name)}</option>`).join('') : '<option value="" selected disabled>请先创建身份</option>';
    $('#adminForm button').disabled = availableAdminRoles.length === 0;
    $('#rolePermissionOptions').innerHTML = rolePermissionOptions.map(option => `<label><input type="checkbox" value="${escapeHtml(option.id)}"><span>${escapeHtml(option.label)}</span></label>`).join('');
    renderAdminRoles(data.custom);
}
function renderAdminRoles(roles) {
    $('#roleList').innerHTML = roles.length ? roles.map(role => {
        const permissions = role.permissions.map(permission => rolePermissionOptions.find(option => option.id === permission)?.label).filter(Boolean);
        return `<article><div><strong>${escapeHtml(role.name)}</strong><span>${permissions.length ? permissions.map(escapeHtml).join(' · ') : '未开放管理模块'}</span></div><div class="role-actions"><button type="button" data-edit-role="${escapeHtml(role.id)}">编辑</button><button type="button" data-delete-role="${escapeHtml(role.id)}">删除</button></div></article>`;
    }).join('') : '<p class="muted">尚未创建自定义身份。</p>';
}
function resetRoleEditor() {
    $('#roleForm').reset();
    $('#roleId').value = '';
    $('#saveRoleButton').innerHTML = '新增身份 <b>→</b>';
    $('#cancelRoleEdit').classList.add('hidden');
}
async function loadAdmins() {
    const response = await fetch('/api/admin/admins', { headers: adminHeaders() });
    const admins = await response.json();
    if (!response.ok) throw new Error(admins.error || '管理员清单加载失败');
    $('#adminList').innerHTML = admins.map(admin => `<article><div><strong>${escapeHtml(admin.username)}</strong><span>${escapeHtml(admin.roleLabel)} · ${admin.twoFactorEnabled ? '2FA 已启用' : '2FA 未启用'}</span></div>${admin.id !== adminProfile.admin.id ? `<select data-admin-role="${escapeHtml(admin.id)}">${!availableAdminRoles.some(role => role.id === admin.role) ? `<option value="" selected disabled>${escapeHtml(admin.roleLabel)}</option>` : ''}${availableAdminRoles.map(role => `<option value="${escapeHtml(role.id)}" ${admin.role === role.id ? 'selected' : ''}>${escapeHtml(role.name)}</option>`).join('')}</select><button data-delete-admin="${escapeHtml(admin.id)}">删除</button>` : '<small>当前登录</small>'}</article>`).join('');
}
$('#profileForm').addEventListener('submit', async event => { event.preventDefault(); const response = await fetch('/api/admin/profile', { method: 'PATCH', headers: adminHeaders(), body: JSON.stringify({ username: $('#profileUsername').value, password: $('#profilePassword').value }) }); const data = await response.json(); $('#message').textContent = response.ok ? '管理员档案已更新。' : data.error; if (response.ok) { $('#profilePassword').value = ''; adminProfile.admin = data; loadProfile(); } });
$('#twoFactorButton').addEventListener('click', async () => { let code; if (adminProfile.admin.twoFactorEnabled) { code = prompt('输入当前动态验证码以关闭双因素认证'); if (!code) return; } else { const setup = await fetch('/api/admin/2fa/setup', { method: 'POST', headers: adminHeaders() }).then(response => response.json()); if (!setup.secret) { $('#message').textContent = setup.error; return; } code = prompt(`请将此密钥添加到 Authenticator：${setup.secret}\n然后输入 6 位动态验证码完成启用`); if (!code) return; const response = await fetch('/api/admin/2fa/enable', { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ code }) }); const data = await response.json(); $('#message').textContent = response.ok ? '双因素认证已启用。' : data.error; if (response.ok) { adminProfile.admin = data; loadProfile(); } return; } const response = await fetch('/api/admin/2fa/disable', { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ code }) }); const data = await response.json(); $('#message').textContent = response.ok ? '双因素认证已关闭。' : data.error; if (response.ok) { adminProfile.admin = data; loadProfile(); } });
$('#adminForm').addEventListener('submit', async event => { event.preventDefault(); const response = await fetch('/api/admin/admin', { method: 'POST', headers: adminHeaders(), body: JSON.stringify({ username: $('#newAdminUsername').value, password: $('#newAdminPassword').value, role: $('#newAdminRole').value }) }); const data = await response.json(); $('#message').textContent = response.ok ? '管理员已创建。' : data.error; if (response.ok) { event.target.reset(); await loadRoles(); await loadAdmins(); } });
$('#adminList').addEventListener('change', async event => { const select = event.target.closest('[data-admin-role]'); if (!select) return; const response = await fetch(`/api/admin/admin/${encodeURIComponent(select.dataset.adminRole)}`, { method: 'PATCH', headers: adminHeaders(), body: JSON.stringify({ role: select.value }) }); const data = await response.json(); $('#message').textContent = response.ok ? '管理员身份已更新。' : data.error; if (response.ok) await loadAdmins(); });
$('#adminList').addEventListener('click', async event => { const button = event.target.closest('[data-delete-admin]'); if (!button || !confirm('确认删除该管理员吗？')) return; const response = await fetch(`/api/admin/admin/${encodeURIComponent(button.dataset.deleteAdmin)}`, { method: 'DELETE', headers: adminHeaders() }); const data = await response.json(); $('#message').textContent = response.ok ? '管理员已删除。' : data.error; if (response.ok) await loadAdmins(); });
$('#roleForm').addEventListener('submit', async event => {
    event.preventDefault();
    const roleId = $('#roleId').value;
    const permissions = [...$('#rolePermissionOptions').querySelectorAll('input:checked')].map(input => input.value);
    const response = await fetch(roleId ? `/api/admin/role/${encodeURIComponent(roleId)}` : '/api/admin/role', {
        method: roleId ? 'PATCH' : 'POST',
        headers: adminHeaders(),
        body: JSON.stringify({ name: $('#roleName').value, permissions })
    });
    const data = await response.json();
    $('#message').textContent = response.ok ? (roleId ? '管理员身份已更新。' : '管理员身份已创建。') : data.error;
    if (response.ok) {
        resetRoleEditor();
        await loadRoles();
        await loadAdmins();
    }
});
$('#cancelRoleEdit').addEventListener('click', resetRoleEditor);
$('#roleList').addEventListener('click', async event => {
    const editButton = event.target.closest('[data-edit-role]');
    if (editButton) {
        const role = availableAdminRoles.find(item => item.id === editButton.dataset.editRole);
        if (!role?.isCustom) return;
        $('#roleId').value = role.id;
        $('#roleName').value = role.name;
        $('#rolePermissionOptions').querySelectorAll('input').forEach(input => { input.checked = role.permissions.includes(input.value); });
        $('#saveRoleButton').innerHTML = '保存身份 <b>→</b>';
        $('#cancelRoleEdit').classList.remove('hidden');
        $('#roleName').focus();
        return;
    }
    const deleteButton = event.target.closest('[data-delete-role]');
    if (!deleteButton || !confirm('确认删除该身份吗？仍有管理员使用时需要先为他们更换身份。')) return;
    const response = await fetch(`/api/admin/role/${encodeURIComponent(deleteButton.dataset.deleteRole)}`, { method: 'DELETE', headers: adminHeaders() });
    const data = await response.json();
    $('#message').textContent = response.ok ? '管理员身份已删除。' : data.error;
    if (response.ok) {
        if ($('#roleId').value === deleteButton.dataset.deleteRole) resetRoleEditor();
        await loadRoles();
        await loadAdmins();
    }
});
async function enterAdmin() { try { const profileResponse = await fetch('/api/admin/me', { headers: adminHeaders() }); if (!profileResponse.ok) throw new Error('管理员登录已失效'); adminProfile = await profileResponse.json(); $('#adminContent').classList.remove('hidden'); $('#adminAuth').classList.add('hidden'); loadProfile(); setSectionVisible('.metrics-tools', can('dashboard')); setSectionVisible('.data-tools', can('data:write')); setSectionVisible('.content-tools', can('content:write')); setSectionVisible('.version-history-tools', can('content:write')); setSectionVisible('.notification-tools', can('notifications:write')); setSectionVisible('.workspace', can('clubs:write')); setSectionVisible('.catalog', can('relics:write') || can('catalog:write')); setSectionVisible('.rate-toolbar', can('drop-rates:write') || can('catalog:write')); setSectionVisible('#adminManagement', adminProfile.admin.role === 'superadmin'); const tasks = []; if (can('dashboard')) tasks.push(loadMetrics()); if (can('users:read') || can('users:write')) tasks.push(loadUsers()); if (can('relics:write') || can('catalog:write')) tasks.push(loadRelics()); if (can('clubs:write')) tasks.push(refreshClubs()); if (can('drop-rates:write') || can('catalog:write')) tasks.push(loadRates()); if (can('content:write')) tasks.push(loadContentEditor()); if (can('notifications:write')) tasks.push(loadAdminNotifications()); if (adminProfile.admin.role === 'superadmin') tasks.push((async () => { await loadRoles(); await loadAdmins(); })()); await Promise.all(tasks); if (can('dashboard')) { clearInterval(metricsRefreshTimer); clearInterval(uptimeTicker); metricsRefreshTimer = setInterval(loadMetrics, 10000); uptimeTicker = setInterval(renderUptime, 1000); } } catch (error) { adminToken = ''; localStorage.removeItem('relic-admin-token'); $('#adminContent').classList.add('hidden'); $('#adminAuth').classList.remove('hidden'); $('#adminAuthStatus').textContent = error.message; } }
$('#adminAuthForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"], button:not([type])');
    const idleLabel = button.innerHTML;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    $('#adminAuthStatus').textContent = '正在验证管理员身份……';
    try {
        const request = { username: $('#adminUsername').value, password: $('#adminPassword').value };
        let response = await fetch('/api/auth/admin-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
        let data = await response.json();
        if (response.ok && data.requiresTwoFactor) {
            const code = prompt('请输入 Authenticator 中的 6 位动态验证码');
            if (!code) {
                $('#adminAuthStatus').textContent = '登录已取消。';
                return;
            }
            response = await fetch('/api/auth/admin-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge: data.challenge, code }) });
            data = await response.json();
        }
        if (!response.ok) {
            $('#adminAuthStatus').textContent = data.error || '管理员登录失败。';
            return;
        }
        adminToken = data.token;
        localStorage.setItem('relic-admin-token', adminToken);
        await enterAdmin();
    } catch (error) {
        $('#adminAuthStatus').textContent = `登录失败：${error.message}`;
    } finally {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        button.innerHTML = idleLabel;
    }
});
$('#adminLogout').addEventListener('click', () => { localStorage.removeItem('relic-admin-token'); location.reload(); });
$('#refreshMetrics').addEventListener('click', loadMetrics);
$('#refreshBackups').addEventListener('click', async () => { try { await loadBackups(); $('#message').textContent = '备份清单已刷新。'; } catch (error) { $('#message').textContent = error.message; } });
$('#adminShutdown').addEventListener('click', async () => { if (!confirm('确认关闭服务器吗？关闭后需要重新启动 Node.js 服务才能恢复访问。')) return; $('#adminShutdown').disabled = true; const response = await fetch('/api/admin/shutdown', { method: 'POST', headers: adminHeaders() }); const data = await response.json(); $('#message').textContent = response.ok ? data.message : data.error; });
$('#backupData').addEventListener('click', async () => { const response = await fetch('/api/admin/backup', { method: 'POST', headers: adminHeaders() }); const data = await response.json(); $('#message').textContent = response.ok ? `${data.message}：${data.filename}` : data.error; if (response.ok) await loadBackups(); });
async function restoreAdminBackup(filename) { const response = await fetch('/api/admin/restore', { method: 'POST', headers: adminHeaders(), body: JSON.stringify(filename ? { filename } : {}) }); const data = await response.json(); $('#message').textContent = response.ok ? `${data.message}：${data.filename}。请重新登录。` : data.error; if (response.ok) { localStorage.removeItem('relic-admin-token'); setTimeout(() => location.reload(), 1500); } }
$('#restoreData').addEventListener('click', async () => { if (!confirm('确认恢复最近的数据备份吗？当前 data.json 将被覆盖，未备份的修改会丢失。')) return; await restoreAdminBackup(); });
$('#backupList').addEventListener('click', async event => {
    const button = event.target.closest('[data-backup-action]');
    if (!button) return;
    const filename = button.dataset.backup;
    if (button.dataset.backupAction === 'restore') {
        if (!confirm(`确认恢复备份 ${filename} 吗？当前 data.json 将被覆盖，未备份的修改会丢失。`)) return;
        await restoreAdminBackup(filename);
    } else if (button.dataset.backupAction === 'download') {
        const response = await fetch(`/api/admin/backup/${encodeURIComponent(filename)}`, { headers: adminHeaders() });
        if (!response.ok) { const data = await response.json(); $('#message').textContent = data.error || '备份下载失败'; return; }
        const downloadUrl = URL.createObjectURL(await response.blob());
        const link = document.createElement('a');
        link.href = downloadUrl;
        link.download = filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
        $('#message').textContent = `备份下载已开始：${filename}`;
    } else if (button.dataset.backupAction === 'delete') {
        if (!confirm(`确认删除备份 ${filename} 吗？此操作无法撤销。`)) return;
        const response = await fetch(`/api/admin/backup/${encodeURIComponent(filename)}`, { method: 'DELETE', headers: adminHeaders() });
        const data = await response.json();
        $('#message').textContent = response.ok ? data.message : data.error;
        if (response.ok) await loadBackups();
    }
});
let registrationEnabled = true;
let clientServerOpen = true;
async function loadRegistrationSettings() {
    const response = await fetch('/api/admin/registration-settings', { headers: adminHeaders() });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '注册设置读取失败');
    clientServerOpen = data.clientServerOpen !== false;
    registrationEnabled = data.clientRegistrationEnabled !== false;
    $('#clientServerOpen').checked = clientServerOpen;
    $('#clientRegistrationEnabled').checked = registrationEnabled;
    $('#registrationSettingsStatus').textContent = `${clientServerOpen ? '客户端已开服' : '客户端未开服'}；${registrationEnabled ? '允许客户端注册。' : '已拒绝客户端注册。'}`;
}
$('#registrationSettingsForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"], button:not([type])');
    const nextServerOpen = $('#clientServerOpen').checked;
    const nextRegistrationEnabled = $('#clientRegistrationEnabled').checked;
    button.disabled = true;
    try {
        const response = await fetch('/api/admin/registration-settings', { method: 'PATCH', headers: adminHeaders(), body: JSON.stringify({ clientServerOpen: nextServerOpen, clientRegistrationEnabled: nextRegistrationEnabled }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || '注册设置保存失败');
        clientServerOpen = data.clientServerOpen;
        registrationEnabled = data.clientRegistrationEnabled;
        $('#clientServerOpen').checked = clientServerOpen;
        $('#clientRegistrationEnabled').checked = registrationEnabled;
        $('#registrationSettingsStatus').textContent = `${clientServerOpen ? '客户端已开服' : '客户端未开服'}；${registrationEnabled ? '允许客户端注册。' : '已拒绝客户端注册。'}`;
        $('#message').textContent = '客户端开服与注册设置已更新。';
    } catch (error) {
        $('#clientServerOpen').checked = clientServerOpen;
        $('#clientRegistrationEnabled').checked = registrationEnabled;
        $('#registrationSettingsStatus').textContent = error.message;
    } finally {
        button.disabled = false;
    }
});
const enterAdminBeforeRegistrationSettings = enterAdmin;
enterAdmin = async function () {
    await enterAdminBeforeRegistrationSettings();
    const canManageRegistration = Boolean(adminToken && adminProfile && can('users:write'));
    setSectionVisible('#registrationSettings', canManageRegistration);
    if (!canManageRegistration) return;
    try {
        await loadRegistrationSettings();
    } catch (error) {
        $('#registrationSettingsStatus').textContent = error.message;
    }
};
const enterAdminBeforeClientStyle = enterAdmin;
enterAdmin = async function () {
    await enterAdminBeforeClientStyle();
    const canManageClientStyle = Boolean(adminToken && adminProfile && can('client-style:write'));
    setSectionVisible('#clientStyleSettings', canManageClientStyle);
    if (!canManageClientStyle) return;
    try {
        await loadClientStyleSettings();
    } catch (error) {
        $('#clientStyleStatus').textContent = error.message;
    }
};
const loadUsersBeforeRelicOptions = loadUsers;
loadUsers = async function () {
    const response = await fetch('/api/relics', { headers: adminHeaders() });
    if (!response.ok) throw new Error('藏品目录加载失败');
    const relics = await response.json();
    if (!Array.isArray(relics)) throw new Error('藏品目录数据格式错误');
    rateRelics = relics;
    await loadUsersBeforeRelicOptions();
};
if (adminToken) enterAdmin();