'use strict';

// אחסון מקומי פשוט מבוסס JSON. נשמר בתיקיית userData של המשתמש (לא ב-git).
// משמש להגדרות (רשימת הפורטלים, פרטי מיקרוסופט) ולמטמון טוקנים.

const fs = require('fs');
const path = require('path');

class JsonStore {
  constructor(dir, fileName) {
    this.file = path.join(dir, fileName);
    this._ensureDir(dir);
    this.data = this._load();
  }

  _ensureDir(dir) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (_) {
      /* קיים */
    }
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      return JSON.parse(raw);
    } catch (_) {
      return {};
    }
  }

  get(key, fallback) {
    return Object.prototype.hasOwnProperty.call(this.data, key)
      ? this.data[key]
      : fallback;
  }

  set(key, value) {
    this.data[key] = value;
    this._persist();
  }

  delete(key) {
    delete this.data[key];
    this._persist();
  }

  _persist() {
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2), 'utf8');
    } catch (err) {
      console.error('[store] כשל בשמירה:', err.message);
    }
  }
}

module.exports = { JsonStore };
