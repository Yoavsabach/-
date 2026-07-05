'use strict';

// ===== מצב גלובלי =====
let portals = [];
let templates = [];
const webviews = {}; // portalId -> webview element (נשמרים חיים כדי לשמור session)
let activePortalId = null;

// ===== עזרי DOM =====
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function toast(msg, kind) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (kind ? ' ' + kind : '');
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 3500);
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return time;
  return d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' }) + ' ' + time;
}

// ===== ניווט בין מסכים =====
function showView(view) {
  $$('.view').forEach((v) => v.classList.remove('active'));
  const el = $('#view-' + view);
  if (el) el.classList.add('active');
  $$('#sidebar .nav-item').forEach((b) =>
    b.classList.toggle('active', b.dataset.view === view)
  );
}

// יוצר (או מאתר) את ה-webview של פורטל מבלי להציגו. תומך ב-URL חלופי (deep-link).
function ensureWebview(id, overrideUrl) {
  const portal = portals.find((p) => p.id === id);
  if (!portal) return null;
  let wv = webviews[id];
  if (!wv) {
    wv = document.createElement('webview');
    wv.setAttribute('src', overrideUrl || portal.url);
    wv.setAttribute('partition', 'persist:portal-' + id);
    wv.setAttribute('allowpopups', 'true');
    webviews[id] = wv;
    $('#webview-host').appendChild(wv);
  } else if (overrideUrl) {
    try {
      wv.loadURL(overrideUrl);
    } catch (_) {
      wv.setAttribute('src', overrideUrl);
    }
  }
  return wv;
}

function openPortal(id, overrideUrl) {
  const portal = portals.find((p) => p.id === id);
  if (!portal) return;
  activePortalId = id;
  showView('portal');
  $$('#sidebar .nav-item').forEach((b) =>
    b.classList.toggle('active', b.dataset.portal === id)
  );

  $('#portal-title-icon').textContent = portal.icon || '🌐';
  $('#portal-title-name').textContent = portal.name;

  Object.values(webviews).forEach((w) => w.classList.add('hidden'));
  const wv = ensureWebview(id, overrideUrl);
  if (wv) wv.classList.remove('hidden');
}

function currentWebview() {
  return activePortalId ? webviews[activePortalId] : null;
}

// ===== רינדור פורטלים =====
function renderPortals() {
  const enabled = portals.filter((p) => p.enabled !== false);

  // סרגל צד
  const nav = $('#portal-nav');
  nav.innerHTML = '';
  enabled.forEach((p) => {
    const b = document.createElement('button');
    b.className = 'nav-item portal-nav-item';
    b.dataset.portal = p.id;
    b.innerHTML =
      `<span class="dot" style="background:${escapeHtml(p.color || '#3b82f6')}"></span>` +
      `<span class="nav-icon">${escapeHtml(p.icon || '🌐')}</span>` +
      `<span>${escapeHtml(p.name)}</span>`;
    b.addEventListener('click', () => openPortal(p.id));
    nav.appendChild(b);
  });

  // אריחים במסך הבית
  const tiles = $('#portal-tiles');
  tiles.innerHTML = '';
  enabled.forEach((p) => {
    const tile = document.createElement('div');
    tile.className = 'tile';
    tile.style.borderBlockStart = `3px solid ${escapeHtml(p.color || '#3b82f6')}`;
    tile.innerHTML =
      `<div class="t-icon">${escapeHtml(p.icon || '🌐')}</div>` +
      `<div class="t-name">${escapeHtml(p.name)}</div>` +
      `<div class="t-desc">${escapeHtml(p.description || '')}</div>`;
    tile.addEventListener('click', () => openPortal(p.id));
    tiles.appendChild(tile);
  });

  // יעדי חיפוש חוצה-פורטלים
  const targets = $('#xsearch-targets');
  if (targets) {
    targets.innerHTML = '';
    enabled.forEach((p, idx) => {
      const lbl = document.createElement('label');
      lbl.innerHTML =
        `<input type="checkbox" value="${escapeHtml(p.id)}" ${idx < 2 ? 'checked' : ''}/>` +
        `${escapeHtml(p.icon || '🌐')} ${escapeHtml(p.name)}`;
      targets.appendChild(lbl);
    });
  }
}

async function runCrossSearch() {
  const q = $('#xsearch').value.trim();
  if (!q) return toast('הזינו מספר תיק / גוש-חלקה לחיפוש', 'err');
  const ids = Array.from(
    document.querySelectorAll('#xsearch-targets input:checked')
  ).map((c) => c.value);
  if (!ids.length) return toast('בחרו לפחות פורטל אחד', 'err');
  const res = await window.api.search(q, ids);
  if (!res.ok) return toast('שגיאה בחיפוש', 'err');
  // פתיחת כל פורטל שנבחר בדפדפן המוטמע (עם ה-session המחובר), עם deep-link היכן שהוגדר
  res.results.forEach((r) => ensureWebview(r.id, r.deep ? r.url : undefined));
  if (res.results[0]) openPortal(res.results[0].id, res.results[0].deep ? res.results[0].url : undefined);
  const deep = res.results.filter((r) => r.deep).length;
  toast(
    `"${q}" הועתק ללוח · נפתחו ${res.results.length} פורטלים` +
      (deep ? ` (${deep} עם חיפוש ישיר)` : ' — הדבק בשדה החיפוש'),
    'ok'
  );
}

// ===== עורך פורטלים בהגדרות =====
function renderPortalEditor() {
  const box = $('#portal-editor');
  box.innerHTML = '';
  portals.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'portal-row';
    row.innerHTML =
      `<input class="p-icon" data-i="${i}" data-k="icon" value="${escapeHtml(p.icon || '')}" />` +
      `<input data-i="${i}" data-k="name" value="${escapeHtml(p.name || '')}" placeholder="שם" />` +
      `<input data-i="${i}" data-k="url" value="${escapeHtml(p.url || '')}" placeholder="כתובת" dir="ltr" />` +
      `<label style="margin:0"><input type="checkbox" data-i="${i}" data-k="enabled" ${p.enabled !== false ? 'checked' : ''}/> פעיל</label>` +
      `<div style="display:flex;gap:4px">` +
      `<button class="btn ghost" data-clear="${escapeHtml(p.id)}">נקה התחברות</button>` +
      `<button class="btn danger ghost" data-del="${i}">מחק</button>` +
      `</div>` +
      `<div class="p-search"><span class="lbl">קישור חיפוש (אופציונלי, {q}=הערך):</span>` +
      `<input data-i="${i}" data-k="searchUrl" value="${escapeHtml(p.searchUrl || '')}" placeholder="https://…/search?q={q}" dir="ltr" /></div>`;
    box.appendChild(row);
  });

  box.querySelectorAll('input').forEach((inp) => {
    inp.addEventListener('change', () => {
      const i = Number(inp.dataset.i);
      const k = inp.dataset.k;
      if (k === 'enabled') portals[i][k] = inp.checked;
      else portals[i][k] = inp.value;
    });
  });
  box.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      portals.splice(Number(btn.dataset.del), 1);
      renderPortalEditor();
    });
  });
  box.querySelectorAll('[data-clear]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await window.api.portals.clearSession(btn.dataset.clear);
      const id = btn.dataset.clear;
      if (webviews[id]) {
        webviews[id].remove();
        delete webviews[id];
      }
      toast(res.ok ? 'ההתחברות נוקתה' : 'שגיאה: ' + res.error, res.ok ? 'ok' : 'err');
    });
  });
}

// ===== תבניות תגובה =====
function renderTemplateEditor() {
  const box = $('#tpl-editor');
  if (!box) return;
  box.innerHTML = '';
  templates.forEach((t, i) => {
    const row = document.createElement('div');
    row.className = 'tpl-row';
    row.innerHTML =
      `<input data-i="${i}" data-k="title" value="${escapeHtml(t.title || '')}" placeholder="כותרת" />` +
      `<textarea data-i="${i}" data-k="body" placeholder="תוכן התבנית">${escapeHtml(t.body || '')}</textarea>` +
      `<button class="btn danger ghost" data-del="${i}">מחק</button>`;
    box.appendChild(row);
  });
  box.querySelectorAll('input,textarea').forEach((inp) => {
    inp.addEventListener('input', () => {
      templates[Number(inp.dataset.i)][inp.dataset.k] = inp.value;
    });
  });
  box.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      templates.splice(Number(btn.dataset.del), 1);
      renderTemplateEditor();
    });
  });
}

// בורר תבניות בתוך מודאל (מזריק לתיבת טקסט נתונה)
function templatePickerHtml() {
  if (!templates.length) return '';
  return (
    '<div class="tpl-picker">' +
    templates
      .map(
        (t, i) => `<span class="tpl-chip" data-tpl="${i}">＋ ${escapeHtml(t.title || 'תבנית')}</span>`
      )
      .join('') +
    '</div>'
  );
}
function wireTemplatePicker(targetSelector) {
  document.querySelectorAll('.tpl-chip[data-tpl]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const t = templates[Number(chip.dataset.tpl)];
      const ta = $(targetSelector);
      if (t && ta) {
        ta.value = (ta.value ? ta.value + '\n' : '') + (t.body || '');
        ta.focus();
      }
    });
  });
}

// ===== העדפות =====
async function loadPrefs() {
  const p = await window.api.prefs.get();
  $('#pref-poll').value = p.pollSeconds;
  $('#pref-lead').value = p.eventLeadMinutes;
  $('#pref-notify-mail').checked = p.notifyMail;
  $('#pref-notify-events').checked = p.notifyEvents;
  $('#pref-tray').checked = p.minimizeToTray;
}

// ===== מיקרוסופט 365 =====
async function refreshMsStatus() {
  const chip = $('#ms-status-chip');
  const info = $('#ms-account-info');
  const st = await window.api.ms.status();
  if (!st.configured) {
    chip.className = 'ms-status warn';
    chip.textContent = 'לא מוגדר – ראו הגדרות';
    if (info) info.textContent = '';
    return st;
  }
  if (st.signedIn) {
    chip.className = 'ms-status ok';
    chip.textContent = '✓ מחובר: ' + (st.account?.username || '');
    if (info) info.textContent = 'מחובר כ־' + (st.account?.username || '');
  } else {
    chip.className = 'ms-status warn';
    chip.textContent = 'מוגדר – נדרשת התחברות';
    if (info) info.textContent = '';
  }
  return st;
}

async function loadMail() {
  const list = $('#mail-list');
  const res = await window.api.ms.inbox(15);
  if (!res.ok) {
    list.innerHTML = `<div class="empty">${escapeHtml(res.error)}</div>`;
    $('#unread-badge').textContent = '—';
    return;
  }
  $('#unread-badge').textContent = res.unread;
  if (!res.messages.length) {
    list.innerHTML = '<div class="empty">אין הודעות</div>';
    return;
  }
  list.innerHTML = '';
  res.messages.forEach((m) => {
    const from = m.from?.emailAddress?.name || m.from?.emailAddress?.address || 'לא ידוע';
    const item = document.createElement('div');
    item.className = 'mail-item' + (m.isRead ? '' : ' unread');
    item.innerHTML =
      `<div class="m-top"><span class="m-from">${escapeHtml(from)}</span>` +
      `<span class="m-time">${fmtTime(m.receivedDateTime)}</span></div>` +
      `<div class="m-subj">${escapeHtml(m.subject || '(ללא נושא)')}</div>` +
      `<div class="m-preview">${escapeHtml(m.bodyPreview || '')}</div>`;
    item.addEventListener('click', () => openMail(m));
    list.appendChild(item);
  });
}

async function loadEvents() {
  const list = $('#events-list');
  const res = await window.api.ms.events(7);
  if (!res.ok) {
    list.innerHTML = `<div class="empty">${escapeHtml(res.error)}</div>`;
    return;
  }
  if (!res.events.length) {
    list.innerHTML = '<div class="empty">אין אירועים בשבוע הקרוב</div>';
    return;
  }
  list.innerHTML = '';
  res.events.forEach((ev) => {
    const start = ev.start?.dateTime ? ev.start.dateTime + 'Z' : ev.start?.date;
    const item = document.createElement('div');
    item.className = 'event-item';
    item.innerHTML =
      `<div class="e-subj">${escapeHtml(ev.subject || '(ללא כותרת)')}</div>` +
      `<div class="e-time">${ev.isAllDay ? 'כל היום' : escapeHtml(fmtTime(start))}</div>` +
      (ev.location?.displayName
        ? `<div class="e-loc">📍 ${escapeHtml(ev.location.displayName)}</div>`
        : '');
    list.appendChild(item);
  });
}

async function refreshHome() {
  const st = await refreshMsStatus();
  if (st.configured && st.signedIn) {
    await Promise.all([loadMail(), loadEvents()]);
  } else {
    $('#mail-list').innerHTML =
      '<div class="empty">התחברו למיקרוסופט כדי לראות דואר (הגדרות)</div>';
    $('#events-list').innerHTML =
      '<div class="empty">התחברו למיקרוסופט כדי לראות יומן</div>';
  }
}

// ===== מודאלים =====
function openModal(html) {
  $('#modal-box').innerHTML = html;
  $('#modal').hidden = false;
}
function closeModal() {
  $('#modal').hidden = true;
  $('#modal-box').innerHTML = '';
}

async function openMail(m) {
  const from = m.from?.emailAddress?.name || m.from?.emailAddress?.address || '';
  openModal(
    `<h2>${escapeHtml(m.subject || '(ללא נושא)')}</h2>` +
      `<div class="hint">מאת: ${escapeHtml(from)} · ${escapeHtml(fmtTime(m.receivedDateTime))}</div>` +
      `<div id="mail-body" class="hint" style="margin-top:10px;max-height:220px;overflow:auto;white-space:pre-wrap">טוען תוכן…</div>` +
      `<label>תגובה מהירה</label>` +
      templatePickerHtml() +
      `<textarea id="reply-text" rows="5" placeholder="כתבו תשובה…"></textarea>` +
      `<div class="modal-actions">` +
      `<button class="btn primary" id="send-reply">שליחת תשובה</button>` +
      `<button class="btn ghost" id="open-outlook">פתח ב-Outlook</button>` +
      `<button class="btn ghost" id="close-modal">סגירה</button>` +
      `</div>`
  );

  $('#close-modal').addEventListener('click', closeModal);
  wireTemplatePicker('#reply-text');
  $('#open-outlook').addEventListener('click', () => {
    if (m.webLink) window.api.openExternal(m.webLink);
  });
  $('#send-reply').addEventListener('click', async () => {
    const text = $('#reply-text').value.trim();
    if (!text) return toast('כתבו תוכן לתשובה', 'err');
    $('#send-reply').disabled = true;
    const res = await window.api.ms.reply(m.id, text);
    if (res.ok) {
      toast('התשובה נשלחה ✓', 'ok');
      closeModal();
      loadMail();
    } else {
      toast('שגיאה: ' + res.error, 'err');
      $('#send-reply').disabled = false;
    }
  });

  // טעינת גוף ההודעה
  const bodyRes = await window.api.ms.messageBody(m.id);
  const bodyEl = $('#mail-body');
  if (bodyEl && bodyRes.ok) {
    const b = bodyRes.message.body;
    let text = b?.content || m.bodyPreview || '';
    if (b?.contentType === 'html') {
      const tmp = document.createElement('div');
      tmp.innerHTML = text;
      text = tmp.textContent || '';
    }
    bodyEl.textContent = text.slice(0, 4000);
  }
}

function openCompose() {
  openModal(
    `<h2>✉️ מייל חדש</h2>` +
      `<label>אל (מופרד בפסיקים)</label>` +
      `<input type="text" id="c-to" dir="ltr" placeholder="name@example.com" />` +
      `<label>נושא</label>` +
      `<input type="text" id="c-subject" />` +
      `<label>תוכן</label>` +
      templatePickerHtml() +
      `<textarea id="c-body" rows="7"></textarea>` +
      `<div class="modal-actions">` +
      `<button class="btn primary" id="c-send">שליחה</button>` +
      `<button class="btn ghost" id="close-modal">ביטול</button>` +
      `</div>`
  );
  $('#close-modal').addEventListener('click', closeModal);
  wireTemplatePicker('#c-body');
  $('#c-send').addEventListener('click', async () => {
    const to = $('#c-to').value.trim();
    const subject = $('#c-subject').value.trim();
    const body = $('#c-body').value;
    if (!to) return toast('נדרש נמען', 'err');
    $('#c-send').disabled = true;
    const res = await window.api.ms.sendMail(to, subject, body);
    if (res.ok) {
      toast('המייל נשלח ✓', 'ok');
      closeModal();
    } else {
      toast('שגיאה: ' + res.error, 'err');
      $('#c-send').disabled = false;
    }
  });
}

async function doSignIn() {
  const st = await window.api.ms.status();
  if (!st.configured) {
    showView('settings');
    return toast('הגדירו קודם Client ID של Azure', 'err');
  }
  openModal(
    `<h2>התחברות ל-Microsoft 365</h2>` +
      `<div class="hint">פותח את דף ההתחברות של מיקרוסופט. הזינו שם את הקוד:</div>` +
      `<div class="device-code" id="dc">מכין…</div>` +
      `<div class="hint" id="dc-msg"></div>` +
      `<div class="modal-actions"><button class="btn ghost" id="close-modal">סגירה</button></div>`
  );
  $('#close-modal').addEventListener('click', closeModal);

  const unsub = window.api.ms.onDeviceCode((info) => {
    $('#dc').textContent = info.userCode;
    $('#dc-msg').textContent = info.message || '';
    window.api.openExternal(info.verificationUri);
  });

  const res = await window.api.ms.signIn();
  if (typeof unsub === 'function') unsub();
  if (res.ok) {
    toast('חובר בהצלחה ✓', 'ok');
    closeModal();
    await refreshHome();
  } else {
    toast('שגיאה: ' + res.error, 'err');
  }
}

// ===== פלטת פקודות (Ctrl+K) =====
function buildCommands() {
  const cmds = [
    { icon: '🏠', label: 'מסך בית', run: () => { showView('home'); refreshHome(); } },
    { icon: '✉️', label: 'מייל חדש', run: openCompose },
    { icon: '↻', label: 'רענון דואר ויומן', run: refreshHome },
    { icon: '⚙️', label: 'הגדרות', run: () => { showView('settings'); loadSettings(); } },
    { icon: '🔑', label: 'התחברות למיקרוסופט', run: doSignIn }
  ];
  portals
    .filter((p) => p.enabled !== false)
    .forEach((p, i) =>
      cmds.push({
        icon: p.icon || '🌐',
        label: 'פתח: ' + p.name,
        kbd: i < 9 ? 'Ctrl+' + (i + 1) : '',
        run: () => openPortal(p.id)
      })
    );
  return cmds;
}

function openCommandPalette() {
  const cmds = buildCommands();
  let active = 0;
  openModal(
    `<div class="cmd-palette">` +
      `<input class="cmd-input" id="cmd-input" placeholder="הקלד פקודה או שם פורטל…" />` +
      `<div class="cmd-list" id="cmd-list"></div></div>`
  );
  const input = $('#cmd-input');
  const list = $('#cmd-list');

  function render(filter) {
    const f = (filter || '').trim();
    const items = cmds.filter((c) => !f || c.label.includes(f));
    active = Math.min(active, Math.max(0, items.length - 1));
    list.innerHTML = items
      .map(
        (c, i) =>
          `<div class="cmd-item ${i === active ? 'active' : ''}" data-i="${i}">` +
          `<span>${escapeHtml(c.icon)}</span><span>${escapeHtml(c.label)}</span>` +
          (c.kbd ? `<span class="cmd-kbd">${escapeHtml(c.kbd)}</span>` : '') +
          `</div>`
      )
      .join('');
    list._items = items;
    list.querySelectorAll('.cmd-item').forEach((el) => {
      el.addEventListener('click', () => {
        const it = items[Number(el.dataset.i)];
        closeModal();
        it.run();
      });
    });
  }
  render('');

  input.addEventListener('input', () => render(input.value));
  input.addEventListener('keydown', (e) => {
    const items = list._items || [];
    if (e.key === 'ArrowDown') { active = Math.min(active + 1, items.length - 1); render(input.value); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); render(input.value); e.preventDefault(); }
    else if (e.key === 'Enter') { if (items[active]) { closeModal(); items[active].run(); } }
    else if (e.key === 'Escape') closeModal();
  });
  input.focus();
}

function registerShortcuts() {
  document.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'k') { e.preventDefault(); openCommandPalette(); return; }
    if (ctrl && e.key.toLowerCase() === 'm') { e.preventDefault(); showView('home'); refreshHome(); return; }
    if (ctrl && e.key === ',') { e.preventDefault(); showView('settings'); loadSettings(); return; }
    if (ctrl && /^[1-9]$/.test(e.key)) {
      const enabled = portals.filter((p) => p.enabled !== false);
      const p = enabled[Number(e.key) - 1];
      if (p) { e.preventDefault(); openPortal(p.id); }
    }
  });
}

// ===== אתחול =====
async function init() {
  portals = await window.api.portals.list();
  templates = await window.api.templates.list();
  renderPortals();
  registerShortcuts();

  // חיפוש חוצה-פורטלים
  $('#xsearch-go').addEventListener('click', runCrossSearch);
  $('#xsearch').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runCrossSearch();
  });

  // עדכוני רקע (מונה דואר / רענון אוטומטי)
  window.api.onPoll((data) => {
    if (data && typeof data.unread === 'number') {
      $('#unread-badge').textContent = data.unread;
    }
  });
  window.api.onPollRefreshed(() => {
    if ($('#view-home').classList.contains('active')) refreshHome();
  });

  // ניווט בסרגל הצד
  $$('#sidebar .nav-item[data-view]').forEach((b) => {
    b.addEventListener('click', () => {
      showView(b.dataset.view);
      if (b.dataset.view === 'settings') loadSettings();
      if (b.dataset.view === 'home') refreshHome();
    });
  });

  // כפתורי מסך הבית
  $('#refresh-home').addEventListener('click', refreshHome);
  $('#quick-compose').addEventListener('click', openCompose);

  // כפתורי ניווט בפורטל
  $('#portal-back').addEventListener('click', () => {
    const wv = currentWebview();
    if (wv && wv.canGoBack()) wv.goBack();
  });
  $('#portal-forward').addEventListener('click', () => {
    const wv = currentWebview();
    if (wv && wv.canGoForward()) wv.goForward();
  });
  $('#portal-reload').addEventListener('click', () => {
    const wv = currentWebview();
    if (wv) wv.reload();
  });
  $('#portal-open-external').addEventListener('click', () => {
    const p = portals.find((x) => x.id === activePortalId);
    if (p) window.api.openExternal(p.url);
  });

  // הגדרות מיקרוסופט
  $('#ms-save-settings').addEventListener('click', async () => {
    await window.api.ms.saveSettings({
      clientId: $('#ms-client-id').value,
      tenant: $('#ms-tenant').value || 'common'
    });
    toast('ההגדרות נשמרו ✓', 'ok');
    refreshMsStatus();
  });
  $('#ms-signin').addEventListener('click', doSignIn);
  $('#ms-signout').addEventListener('click', async () => {
    await window.api.ms.signOut();
    toast('נותקת', 'ok');
    refreshHome();
  });

  // הגדרות פורטלים
  $('#portal-add').addEventListener('click', () => {
    portals.push({
      id: 'portal_' + portals.length + '_' + Math.floor(performance.now()),
      name: 'פורטל חדש',
      description: '',
      url: 'https://',
      icon: '🌐',
      color: '#3b82f6',
      enabled: true
    });
    renderPortalEditor();
  });
  $('#portal-reset').addEventListener('click', async () => {
    portals = await window.api.portals.reset();
    renderPortalEditor();
    renderPortals();
    toast('שוחזרו פורטלי ברירת המחדל', 'ok');
  });
  $('#portal-save').addEventListener('click', async () => {
    portals = await window.api.portals.save(portals);
    renderPortals();
    toast('הפורטלים נשמרו ✓', 'ok');
  });

  // תבניות תגובה
  $('#tpl-add').addEventListener('click', () => {
    templates.push({ id: 't' + Date.now(), title: 'תבנית חדשה', body: '' });
    renderTemplateEditor();
  });
  $('#tpl-save').addEventListener('click', async () => {
    templates = await window.api.templates.save(templates);
    toast('התבניות נשמרו ✓', 'ok');
  });

  // העדפות התראות
  $('#prefs-save').addEventListener('click', async () => {
    await window.api.prefs.save({
      pollSeconds: Math.max(30, parseInt($('#pref-poll').value, 10) || 180),
      eventLeadMinutes: Math.max(1, parseInt($('#pref-lead').value, 10) || 15),
      notifyMail: $('#pref-notify-mail').checked,
      notifyEvents: $('#pref-notify-events').checked,
      minimizeToTray: $('#pref-tray').checked
    });
    toast('ההעדפות נשמרו ✓', 'ok');
  });

  await refreshHome();
}

async function loadSettings() {
  const cfg = await window.api.ms.getSettings();
  $('#ms-client-id').value = cfg.clientId || '';
  $('#ms-tenant').value = cfg.tenant || 'common';
  renderPortalEditor();
  renderTemplateEditor();
  loadPrefs();
  refreshMsStatus();
}

window.addEventListener('DOMContentLoaded', init);
