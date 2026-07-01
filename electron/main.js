'use strict';

const { app, BrowserWindow, ipcMain, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');

const { JsonStore } = require('./store');
const { MicrosoftAuth } = require('./microsoft/auth');
const { GraphClient } = require('./microsoft/graph');

const isDev = process.argv.includes('--dev');

let mainWindow = null;
let store = null;
let msAuth = null;
let graph = null;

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

  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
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

// ---------- מחזור חיים ----------

app.whenReady().then(() => {
  store = new JsonStore(userDataDir(), 'settings.json');
  buildMsAuth();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
