'use strict';

// עטיפה דקה סביב Microsoft Graph REST API עבור מייל ויומן.
// כל הקריאות משתמשות ב-fetch המובנה של Node 18+/Electron.

const GRAPH = 'https://graph.microsoft.com/v1.0';

class GraphClient {
  /** @param {() => Promise<string>} getToken - פונקציה שמחזירה access token תקף */
  constructor(getToken) {
    this.getToken = getToken;
  }

  async _req(method, url, body) {
    const token = await this.getToken();
    if (!token) throw new Error('אין טוקן גישה. יש להתחבר למיקרוסופט.');
    const res = await fetch(url.startsWith('http') ? url : GRAPH + url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    });
    if (res.status === 204) return null;
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (_) {
      data = text;
    }
    if (!res.ok) {
      const msg =
        (data && data.error && data.error.message) || `שגיאת Graph ${res.status}`;
      throw new Error(msg);
    }
    return data;
  }

  /** פרופיל המשתמש המחובר */
  async me() {
    return this._req('GET', '/me?$select=displayName,mail,userPrincipalName');
  }

  /**
   * הודעות אחרונות מתיבת הדואר הנכנס.
   * @param {number} top כמה הודעות להחזיר
   */
  async inbox(top = 15) {
    const select =
      'id,subject,from,receivedDateTime,bodyPreview,isRead,webLink,conversationId';
    const data = await this._req(
      'GET',
      `/me/mailFolders/inbox/messages?$top=${top}&$orderby=receivedDateTime desc&$select=${select}`
    );
    return (data && data.value) || [];
  }

  /** מספר ההודעות שלא נקראו בתיבת הדואר הנכנס */
  async unreadCount() {
    const data = await this._req(
      'GET',
      '/me/mailFolders/inbox?$select=unreadItemCount'
    );
    return data ? data.unreadItemCount : 0;
  }

  /** גוף הודעה מלא (טקסט) לפי מזהה */
  async messageBody(id) {
    const data = await this._req(
      'GET',
      `/me/messages/${id}?$select=subject,from,toRecipients,receivedDateTime,body`
    );
    return data;
  }

  /**
   * תגובה מהירה להודעה קיימת (שומר על השרשור).
   * @param {string} id מזהה ההודעה
   * @param {string} comment תוכן התגובה (טקסט)
   */
  async reply(id, comment) {
    return this._req('POST', `/me/messages/${id}/reply`, { comment });
  }

  /**
   * שליחת מייל חדש.
   * @param {string[]} to כתובות נמענים
   * @param {string} subject נושא
   * @param {string} content תוכן
   */
  async sendMail(to, subject, content) {
    const toRecipients = (Array.isArray(to) ? to : [to]).map((address) => ({
      emailAddress: { address }
    }));
    return this._req('POST', '/me/sendMail', {
      message: {
        subject,
        body: { contentType: 'Text', content },
        toRecipients
      },
      saveToSentItems: true
    });
  }

  /**
   * אירועי יומן בטווח הימים הקרובים.
   * @param {number} days כמה ימים קדימה
   */
  async upcomingEvents(days = 7) {
    // startDateTime חייב להיות בפורמט ISO ללא אזור זמן ב-query
    const now = new Date();
    const end = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    const start = now.toISOString();
    const endIso = end.toISOString();
    const select = 'id,subject,start,end,location,organizer,isAllDay,webLink';
    const data = await this._req(
      'GET',
      `/me/calendarView?startDateTime=${start}&endDateTime=${endIso}` +
        `&$orderby=start/dateTime&$top=25&$select=${select}`
    );
    return (data && data.value) || [];
  }
}

module.exports = { GraphClient };
