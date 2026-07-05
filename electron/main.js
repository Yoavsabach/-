'use strict';

const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  session,
  Tray,
  Menu,
  Notification,
  nativeImage,
  clipboard
} = require('electron');
const path = require('path');
const fs = require('fs');

const { JsonStore } = require('./store');
const { MicrosoftAuth } = require('./microsoft/auth');
const { GraphClient } = require('./microsoft/graph');

const isDev = process.argv.includes('--dev');

let mainWindow = null;
let tray = null;
let store = null;
let msAuth = null;
let graph = null;
let pollTimer = null;

// מצב אחרון שנראה – לזיהוי "חדש" מול התראות שכבר הוקפצו
const seen = {
  mailIds: new Set(),
  notifiedEventIds: new Set(),
  primed: false
};

// ---------- הגדרות ואחסון ----------

function userDataDir() {
  return path.join(app.getPath('userData'));
}

function loadDefaultPortals() {
  try {
    const p = path.join(__dirname, '..', 'config', 'portals.default.json');
    const raw = fs.readFileSync(p, 'utf8');
    return JSON.parse(raw).portals || [];
  } catch (err) {
    console.error('[main] כשל בטעינת פורטלים ברירת מחדל:', err.message);
    return [];
  }
}

function getPortals() {
  const saved = store.get('portals', null);
  if (Array.isArray(saved) && saved.length) return saved;
  const defaults = loadDefaultPortals();
  store.set('portals', defaults);
  return defaults;
}

function getMsSettings() {
  return store.get('microsoft', { clientId: '', tenant: 'common' });
}

function getPrefs() {
  return store.get('prefs', {
    pollSeconds: 180,
    notifyMail: true,
    notifyEvents: true,
    eventLeadMinutes: 15,
    minimizeToTray: true
  });
}

function getTemplates() {
  return store.get('templates', [
    { id: 't1', title: 'התקבל, מטפל', body: 'שלום,\nהתקבל. אני מטפל ואחזור אליך בהקדם.\nבברכה' },
    { id: 't2', title: 'אישור קבלה', body: 'שלום,\nאני מאשר קבלת הודעתך. תודה.' }
  ]);
}

function buildMsAuth() {
  const cfg = getMsSettings();
  msAuth = new MicrosoftAuth({
    clientId: cfg.clientId,
    tenant: cfg.tenant || 'common',
    cachePath: path.join(userDataDir(), 'msal-cache.json')
  });
  graph = new GraphClient(async () => {
    const silent = await msAuth.getTokenSilent();
    return silent;
  });
}

// ---------- חלון ראשי ----------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0f172a',
    title: 'מייצג – Desktop',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true, // מאפשר הטמעת פורטלים עם session נפרד וקבוע
      spellcheck: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  // קישורים חיצוניים (target=_blank) נפתחים בדפדפן המערכת
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  // סגירת החלון ממזערת למגש (כדי שהתראות ימשיכו לעבוד ברקע)
  mainWindow.on('close', (e) => {
    if (!app.isQuitting && getPrefs().minimizeToTray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
}

function showWindow() {
  if (!mainWindow) return createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// ---------- מגש מערכת (Tray) ----------

function trayImage() {
  const p = path.join(__dirname, '..', 'assets', 'tray.png');
  try {
    const img = nativeImage.createFromPath(p);
    if (!img.isEmpty()) return img;
  } catch (_) {
    /* fallback */
  }
  return nativeImage.createEmpty();
}

function createTray() {
  try {
    tray = new Tray(trayImage());
  } catch (err) {
    console.error('[tray] כשל ביצירת מגש:', err.message);
    return;
  }
  tray.setToolTip('מייצג – Desktop');
  tray.on('click', showWindow);
  rebuildTrayMenu(0);
}

function rebuildTrayMenu(unread) {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: 'פתיחת המרכז', click: showWindow },
    {
      label: unread ? `דואר שלא נקרא: ${unread}` : 'אין דואר חדש',
      enabled: false
    },
    { type: 'separator' },
    {
      label: 'רענון עכשיו',
      click: () => pollOnce(true)
    },
    { type: 'separator' },
    {
      label: 'יציאה',
      click: () => {
        app.isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(unread ? `מייצג – ${unread} הודעות שלא נקראו` : 'מייצג – Desktop');
}

function notify(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({
    title,
    body,
    icon: path.join(__dirname, '..', 'assets', 'icon.png')
  });
  if (onClick) n.on('click', onClick);
  n.show();
}

// ---------- Poller ברקע: דואר ויומן ----------

async function pollOnce(manual) {
  const prefs = getPrefs();
  if (!msAuth || !msAuth.available()) return;
  const token = await msAuth.getTokenSilent();
  if (!token) return;

  try {
    const [messages, unread, events] = await Promise.all([
      graph.inbox(20),
      graph.unreadCount(),
      graph.upcomingEvents(1)
    ]);

    // עדכון מונה מגש + יידוע הממשק
    rebuildTrayMenu(unread);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('poll:update', { unread });
    }

    // התראות על מייל חדש (רק אחרי טעינה ראשונית, כדי לא להציף)
    if (prefs.notifyMail && seen.primed) {
      const fresh = messages.filter((m) => !m.isRead && !seen.mailIds.has(m.id));
      if (fresh.length === 1) {
        const m = fresh[0];
        const from = m.from?.emailAddress?.name || m.from?.emailAddress?.address || '';
        notify(`📥 מייל חדש מ־${from}`, m.subject || '(ללא נושא)', showWindow);
      } else if (fresh.length > 1) {
        notify('📥 דואר חדש', `${fresh.length} הודעות חדשות בתיבה`, showWindow);
      }
    }
    messages.forEach((m) => {
      if (!m.isRead) seen.mailIds.add(m.id);
    });

    // התראות על אירוע קרוב
    if (prefs.notifyEvents) {
      const now = Date.now();
      const lead = (prefs.eventLeadMinutes || 15) * 60 * 1000;
      events.forEach((ev) => {
        if (ev.isAllDay || seen.notifiedEventIds.has(ev.id)) return;
        const startIso = ev.start?.dateTime ? ev.start.dateTime + 'Z' : null;
        if (!startIso) return;
        const startMs = new Date(startIso).getTime();
        const diff = startMs - now;
        if (diff > 0 && diff <= lead) {
          seen.notifiedEventIds.add(ev.id);
          const mins = Math.max(1, Math.round(diff / 60000));
          notify(`📅 בעוד ${mins} דק׳`, ev.subject || '(ללא כותרת)', showWindow);
        }
      });
    }

    seen.primed = true;
    if (manual && mainWindow) mainWindow.webContents.send('poll:refreshed');
  } catch (err) {
    if (isDev) console.error('[poll] שגיאה:', err.message);
  }
}

function startPoller() {
  if (pollTimer) clearInterval(pollTimer);
  const secs = Math.max(30, getPrefs().pollSeconds || 180);
  pollOnce(false);
  pollTimer = setInterval(() => pollOnce(false), secs * 1000);
}

// ---------- IPC: פורטלים ----------

ipcMain.handle('portals:list', () => getPortals());

ipcMain.handle('portals:save', (_e, portals) => {
  store.set('portals', portals);
  return getPortals();
});

ipcMain.handle('portals:reset', () => {
  const defaults = loadDefaultPortals();
  store.set('portals', defaults);
  return defaults;
});

ipcMain.handle('portal:clearSession', async (_e, portalId) => {
  try {
    const part = session.fromPartition(`persist:portal-${portalId}`);
    await part.clearStorageData();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ---------- IPC: הגדרות מיקרוסופט ----------

ipcMain.handle('ms:getSettings', () => getMsSettings());

ipcMain.handle('ms:saveSettings', (_e, cfg) => {
  store.set('microsoft', {
    clientId: (cfg.clientId || '').trim(),
    tenant: (cfg.tenant || 'common').trim()
  });
  buildMsAuth();
  return getMsSettings();
});

// ---------- IPC: מיקרוסופט 365 ----------

ipcMain.handle('ms:status', async () => {
  if (!msAuth || !msAuth.available()) {
    return { configured: false, signedIn: false };
  }
  const account = await msAuth.getAccount();
  return {
    configured: true,
    signedIn: Boolean(account),
    account: account ? { name: account.name, username: account.username } : null
  };
});

ipcMain.handle('ms:signIn', async () => {
  if (!msAuth || !msAuth.available()) {
    return { ok: false, error: 'יש להגדיר Client ID של Azure במסך ההגדרות.' };
  }
  try {
    await msAuth.signIn((info) => {
      // שולחים לממשק את הקוד שהמשתמש צריך להזין
      if (mainWindow) mainWindow.webContents.send('ms:deviceCode', info);
    });
    const account = await msAuth.getAccount();
    return {
      ok: true,
      account: account ? { name: account.name, username: account.username } : null
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ms:signOut', async () => {
  if (msAuth) await msAuth.signOut();
  return { ok: true };
});

async function guardGraph() {
  if (!msAuth || !msAuth.available()) {
    throw new Error('מיקרוסופט לא מוגדרת. הזינו Client ID במסך ההגדרות.');
  }
  const token = await msAuth.getTokenSilent();
  if (!token) throw new Error('נדרשת התחברות מחדש למיקרוסופט.');
}

ipcMain.handle('ms:inbox', async (_e, top) => {
  try {
    await guardGraph();
    const [messages, unread] = await Promise.all([
      graph.inbox(top || 15),
      graph.unreadCount()
    ]);
    return { ok: true, messages, unread };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ms:events', async (_e, days) => {
  try {
    await guardGraph();
    const events = await graph.upcomingEvents(days || 7);
    return { ok: true, events };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ms:messageBody', async (_e, id) => {
  try {
    await guardGraph();
    const message = await graph.messageBody(id);
    return { ok: true, message };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ms:reply', async (_e, id, comment) => {
  try {
    await guardGraph();
    await graph.reply(id, comment);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ms:sendMail', async (_e, to, subject, content) => {
  try {
    await guardGraph();
    const recipients = String(to)
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
    await graph.sendMail(recipients, subject, content);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('app:openExternal', (_e, url) => {
  if (url && url.startsWith('http')) shell.openExternal(url);
  return { ok: true };
});

ipcMain.handle('app:copy', (_e, text) => {
  clipboard.writeText(String(text == null ? '' : text));
  return { ok: true };
});

// ---------- IPC: תבניות תגובה ----------

ipcMain.handle('templates:list', () => getTemplates());
ipcMain.handle('templates:save', (_e, templates) => {
  store.set('templates', templates || []);
  return getTemplates();
});

// ---------- IPC: העדפות ----------

ipcMain.handle('prefs:get', () => getPrefs());
ipcMain.handle('prefs:save', (_e, prefs) => {
  const cur = getPrefs();
  store.set('prefs', { ...cur, ...prefs });
  startPoller(); // החלת מרווח ריענון חדש
  return getPrefs();
});

// ---------- IPC: חיפוש חוצה-פורטלים ----------
// מעתיק את מזהה החיפוש (מספר תיק / גוש-חלקה) ללוח, ומחזיר לכל פורטל
// שנבחר קישור פתיחה. אם הוגדר searchUrl עם התבנית {q} – נוצר deep-link.

ipcMain.handle('search:run', (_e, query, portalIds) => {
  clipboard.writeText(String(query || ''));
  const all = getPortals();
  const targets = all.filter((p) => (portalIds || []).includes(p.id));
  const results = targets.map((p) => {
    let url = p.url;
    let deep = false;
    if (p.searchUrl && p.searchUrl.includes('{q}')) {
      url = p.searchUrl.replace('{q}', encodeURIComponent(query || ''));
      deep = true;
    }
    return { id: p.id, name: p.name, url, deep };
  });
  return { ok: true, copied: query, results };
});

// ---------- מחזור חיים ----------

app.whenReady().then(() => {
  store = new JsonStore(userDataDir(), 'settings.json');
  buildMsAuth();
  createWindow();
  createTray();
  startPoller();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showWindow();
  });
});

// אפליקציית מגש – לא יוצאים בסגירת חלון (התראות ממשיכות ברקע).
// יציאה אמיתית דרך תפריט המגש או Cmd+Q.
app.on('before-quit', () => {
  app.isQuitting = true;
});

app.on('window-all-closed', () => {
  // נשארים חיים במגש; יציאה מפורשת בלבד תסגור את האפליקציה.
  if (process.platform !== 'darwin' && !getPrefs().minimizeToTray) app.quit();
});
