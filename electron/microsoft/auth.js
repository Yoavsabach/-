'use strict';

// אימות מול Microsoft 365 באמצעות MSAL (זרימת Device Code).
// היתרון: לא דורש הגדרת Redirect URI מורכבת – המשתמש מזין קוד קצר בדפדפן.
// הטוקנים נשמרים מקומית במטמון מוצפן-לוגית (קובץ ב-userData, מחוץ ל-git).

const fs = require('fs');
const path = require('path');

let msal;
try {
  msal = require('@azure/msal-node');
} catch (_) {
  msal = null; // התלות טרם הותקנה (npm install)
}

const DEFAULT_SCOPES = [
  'User.Read',
  'Mail.Read',
  'Mail.Send',
  'Calendars.Read',
  'offline_access'
];

class MicrosoftAuth {
  /**
   * @param {object} opts
   * @param {string} opts.clientId  - Application (client) ID מרישום ה-App ב-Azure
   * @param {string} [opts.tenant]  - 'common' (ברירת מחדל) או מזהה דייר ספציפי
   * @param {string} opts.cachePath - נתיב לקובץ מטמון הטוקנים
   */
  constructor(opts) {
    this.clientId = opts.clientId;
    this.tenant = opts.tenant || 'common';
    this.cachePath = opts.cachePath;
    this.scopes = opts.scopes || DEFAULT_SCOPES;
    this.pca = null;
  }

  available() {
    return Boolean(msal) && Boolean(this.clientId);
  }

  _cachePlugin() {
    const cachePath = this.cachePath;
    return {
      beforeCacheAccess: async (ctx) => {
        try {
          if (fs.existsSync(cachePath)) {
            ctx.tokenCache.deserialize(fs.readFileSync(cachePath, 'utf8'));
          }
        } catch (_) {
          /* מטמון פגום – מתחילים נקי */
        }
      },
      afterCacheAccess: async (ctx) => {
        if (ctx.cacheHasChanged) {
          try {
            fs.mkdirSync(path.dirname(cachePath), { recursive: true });
            fs.writeFileSync(cachePath, ctx.tokenCache.serialize(), 'utf8');
          } catch (err) {
            console.error('[ms-auth] כשל בשמירת מטמון:', err.message);
          }
        }
      }
    };
  }

  _client() {
    if (!msal) throw new Error('חבילת @azure/msal-node אינה מותקנת. הריצו: npm install');
    if (!this.clientId) throw new Error('חסר Client ID של Azure. הגדירו אותו במסך ההגדרות.');
    if (this.pca) return this.pca;
    this.pca = new msal.PublicClientApplication({
      auth: {
        clientId: this.clientId,
        authority: `https://login.microsoftonline.com/${this.tenant}`
      },
      cache: { cachePlugin: this._cachePlugin() }
    });
    return this.pca;
  }

  /**
   * ניסיון להשיג טוקן בשקט מהמטמון (ללא אינטראקציה).
   * @returns {Promise<string|null>} access token או null אם צריך התחברות מחדש
   */
  async getTokenSilent() {
    const pca = this._client();
    const accounts = await pca.getTokenCache().getAllAccounts();
    if (!accounts.length) return null;
    try {
      const res = await pca.acquireTokenSilent({
        account: accounts[0],
        scopes: this.scopes
      });
      return res ? res.accessToken : null;
    } catch (_) {
      return null;
    }
  }

  /**
   * התחברות אינטראקטיבית ב-Device Code.
   * @param {(info:{userCode:string,verificationUri:string,message:string})=>void} onCode
   * @returns {Promise<string>} access token
   */
  async signIn(onCode) {
    const pca = this._client();
    const res = await pca.acquireTokenByDeviceCode({
      scopes: this.scopes,
      deviceCodeCallback: (resp) => {
        if (typeof onCode === 'function') {
          onCode({
            userCode: resp.userCode,
            verificationUri: resp.verificationUri,
            message: resp.message
          });
        }
      }
    });
    if (!res) throw new Error('ההתחברות למיקרוסופט נכשלה.');
    return res.accessToken;
  }

  async signOut() {
    try {
      const pca = this._client();
      const cache = pca.getTokenCache();
      const accounts = await cache.getAllAccounts();
      for (const acc of accounts) {
        await cache.removeAccount(acc);
      }
    } catch (_) {
      /* אין מה לנקות */
    }
    try {
      if (fs.existsSync(this.cachePath)) fs.unlinkSync(this.cachePath);
    } catch (_) {
      /* ignore */
    }
    this.pca = null;
  }

  async getAccount() {
    try {
      const pca = this._client();
      const accounts = await pca.getTokenCache().getAllAccounts();
      return accounts[0] || null;
    } catch (_) {
      return null;
    }
  }
}

module.exports = { MicrosoftAuth, DEFAULT_SCOPES };
