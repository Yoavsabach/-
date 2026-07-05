'use strict';

// גשר מאובטח בין תהליך הרינדור (הממשק) לתהליך הראשי.
// חושף רק פונקציות מוגדרות – אין גישה ישירה ל-Node מהדף.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // פורטלים
  portals: {
    list: () => ipcRenderer.invoke('portals:list'),
    save: (portals) => ipcRenderer.invoke('portals:save', portals),
    reset: () => ipcRenderer.invoke('portals:reset'),
    clearSession: (id) => ipcRenderer.invoke('portal:clearSession', id)
  },

  // מיקרוסופט 365
  ms: {
    getSettings: () => ipcRenderer.invoke('ms:getSettings'),
    saveSettings: (cfg) => ipcRenderer.invoke('ms:saveSettings', cfg),
    status: () => ipcRenderer.invoke('ms:status'),
    signIn: () => ipcRenderer.invoke('ms:signIn'),
    signOut: () => ipcRenderer.invoke('ms:signOut'),
    inbox: (top) => ipcRenderer.invoke('ms:inbox', top),
    events: (days) => ipcRenderer.invoke('ms:events', days),
    messageBody: (id) => ipcRenderer.invoke('ms:messageBody', id),
    reply: (id, comment) => ipcRenderer.invoke('ms:reply', id, comment),
    sendMail: (to, subject, content) =>
      ipcRenderer.invoke('ms:sendMail', to, subject, content),
    onDeviceCode: (cb) => {
      const handler = (_e, info) => cb(info);
      ipcRenderer.on('ms:deviceCode', handler);
      return () => ipcRenderer.removeListener('ms:deviceCode', handler);
    }
  },

  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  copy: (text) => ipcRenderer.invoke('app:copy', text),

  // תבניות תגובה
  templates: {
    list: () => ipcRenderer.invoke('templates:list'),
    save: (templates) => ipcRenderer.invoke('templates:save', templates)
  },

  // העדפות
  prefs: {
    get: () => ipcRenderer.invoke('prefs:get'),
    save: (prefs) => ipcRenderer.invoke('prefs:save', prefs)
  },

  // חיפוש חוצה-פורטלים
  search: (query, portalIds) => ipcRenderer.invoke('search:run', query, portalIds),

  // עדכוני poll מהרקע (מונה דואר / רענון)
  onPoll: (cb) => {
    const h = (_e, data) => cb(data);
    ipcRenderer.on('poll:update', h);
    return () => ipcRenderer.removeListener('poll:update', h);
  },
  onPollRefreshed: (cb) => {
    const h = () => cb();
    ipcRenderer.on('poll:refreshed', h);
    return () => ipcRenderer.removeListener('poll:refreshed', h);
  }
});
