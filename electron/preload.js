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

  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url)
});
