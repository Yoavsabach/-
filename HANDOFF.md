# מסמך העברה — "מייצג – Desktop" (Handoff לשיחה חדשה בקלוד)

> העתק את כל המסמך הזה לשיחה חדשה בקלוד כדי שתמשיך מהנקודה הזו. הוא מתאר את
> **מה הפרויקט**, **מה כבר נבנה**, **הארכיטקטורה**, **ה-API הפנימי** ו**מה הלאה**.

---

## 1. מהות הפרויקט

אפליקציית **דסקטופ (Electron)** בעברית (RTL) עבור **מייצג משפטי**. מטרה: מסך שליטה
אחד שמרכז את כל הפורטלים הממשלתיים שבהם המשתמש עובד כמייצג + חיבור **Microsoft 365**
(מייל ויומן) עם **תגובה מהירה**. הדגש: נגישות מידע ומהירות תגובה.

**ריפו:** `Yoavsabach/-` · **ענף עבודה:** `claude/desktop-representative-platform-0l3g2t`
**Stack:** Electron 32 + `@azure/msal-node` (בלי framework, Vanilla JS ברינדור).

### אילוץ מרכזי (חשוב להבנת התכנון)
לפורטלים הממשלתיים (נט המשפט, מקרקעין ברשת, כלים שלובים, מיסוי מקרקעין, רמ"י שלי)
**אין API ציבורי** ורובם דורשים כרטיס חכם / הזדהות ממשלתית. לכן אי אפשר "לשאוב"
מהם נתונים אוטומטית בצורה חוקית/יציבה. הפתרון: כל פורטל מוצג ב-**`<webview>` מוטמע
עם `partition: persist:portal-<id>`** — התחברות פעם אחת, ה-session נשמר בין הפעלות.
מיקרוסופט 365 לעומת זאת **מחובר אמיתית** דרך Microsoft Graph.

---

## 2. פונקציות שכבר נבנו (מלא)

### דשבורד / מסך בית
- **דואר נכנס** מ-Microsoft 365 (15 אחרונות) + מונה הודעות שלא-נקראו.
- **תגובה מהירה** על מייל במודאל — נשמרת בשרשור המקורי (`/me/messages/{id}/reply`).
- **שליחת מייל חדש** (`/me/sendMail`).
- **יומן** — אירועי 7 הימים הקרובים.
- **אריחי גישה מהירה** לכל פורטל.
- **חיפוש חוצה-פורטלים**: מזינים מזהה (מס' תיק / גוש-חלקה) → מועתק ללוח + נפתחים
  הפורטלים הנבחרים ב-webview המחובר; deep-link אם הוגדר `searchUrl` עם `{q}`.

### פורטלים
- ניווט (אחורה/קדימה/רענון/פתיחה בדפדפן חיצוני).
- webview חי לכל פורטל (נשמר בזיכרון כדי לא לאבד session במעבר).
- ניהול בהגדרות: הוספה/עריכה/מחיקה/כיבוי, עדכון כתובת, שדה `searchUrl`, ו"נקה
  התחברות" (מוחק את ה-session של אותו פורטל).

### רקע והתראות (רץ במגש המערכת)
- **Poller** מחזורי (ברירת מחדל 180 שנ') שבודק דואר/יומן.
- **Tray**: אייקון במגש, מונה שלא-נקראו ב-tooltip/תפריט, "רענון עכשיו", "יציאה".
- **התראות desktop**: מייל חדש (בודד/מרובה) + פגישה מתקרבת (זמן מראש להגדרה).
- סגירת חלון = מזעור למגש (ניתן לכיבוי), כדי שההתראות ימשיכו.

### פרודוקטיביות
- **תבניות תגובה (snippets)**: ניהול בהגדרות + הזרקה בלחיצה במודאל תגובה/חיבור.
- **פלטת פקודות** (`Ctrl+K`) — חיפוש/הרצת פורטל או פעולה.
- **קיצורי מקלדת**: `Ctrl+1…9` פורטלים, `Ctrl+M` בית, `Ctrl+,` הגדרות.
- **העדפות**: מרווח רענון, זמן התראה מראש, הפעלה/כיבוי התראות מייל/פגישות, מזעור למגש.

### אבטחה/פרטיות
- `contextIsolation: true`, `nodeIntegration: false`, גשר `preload` בלבד.
- כל הנתונים הרגישים (טוקנים, sessions, הגדרות) **מקומיים ב-userData** ולא ב-git.
- מטמון טוקנים של MSAL בקובץ נפרד (`msal-cache.json`), מסונן ב-`.gitignore`.

---

## 3. מבנה הקבצים

```
package.json                 סקריפטים (start/dev/lint/dist), תלויות, קונפיג electron-builder
README.md                    תיעוד למשתמש + מדריך רישום Azure
HANDOFF.md                   המסמך הזה
.gitignore                   מסתיר node_modules, userdata, טוקנים
config/portals.default.json  5 הפורטלים המובנים (ניתנים לעריכה בממשק)
assets/icon.png, tray.png    אייקונים (נוצרו תוכנתית)
electron/
  main.js                    תהליך ראשי: חלון, tray, poller, התראות, כל ה-IPC
  preload.js                 גשר מאובטח (window.api.*)
  store.js                   JsonStore — אחסון JSON מקומי ב-userData
  microsoft/
    auth.js                  MicrosoftAuth — MSAL Device Code + מטמון טוקנים
    graph.js                 GraphClient — קריאות Graph: inbox, reply, sendMail, events…
renderer/
  index.html                 3 מסכים: בית / פורטל / הגדרות (RTL)
  styles.css                 עיצוב כהה, RTL
  app.js                     כל לוגיקת הממשק
```

---

## 4. ה-API הפנימי (`window.api` — מוגדר ב-preload.js)

```
portals.list() / save(portals) / reset() / clearSession(id)
ms.getSettings() / saveSettings({clientId,tenant})
ms.status() / signIn() / signOut()
ms.inbox(top) -> {ok,messages,unread}
ms.events(days) -> {ok,events}
ms.messageBody(id) / reply(id,comment) / sendMail(to,subject,content)
ms.onDeviceCode(cb)                 // מקבל את הקוד להזנה בדפדפן
templates.list() / save(templates)
prefs.get() / save(prefs)
search(query, portalIds) -> {ok,copied,results:[{id,name,url,deep}]}
copy(text) / openExternal(url)
onPoll(cb) / onPollRefreshed(cb)    // עדכוני רקע: מונה דואר, רענון
```

**מודל נתונים (נשמר ב-`userData/settings.json`):**
- `portals[]`: `{id,name,description,url,color,icon,enabled,searchUrl?}`
- `microsoft`: `{clientId,tenant}`
- `prefs`: `{pollSeconds,notifyMail,notifyEvents,eventLeadMinutes,minimizeToTray}`
- `templates[]`: `{id,title,body}`

**הרשאות Graph הנדרשות (Delegated):** `User.Read, Mail.Read, Mail.Send, Calendars.Read, offline_access`.

---

## 5. הרצה והגדרה

```bash
npm install      # electron + msal (הורדת הבינארי של electron דורשת רשת חופשית)
npm start
```
חיבור מיקרוסופט = רישום App חד-פעמי ב-Azure (Public client + Device Code) והדבקת
ה-Client ID בהגדרות. השלבים המדויקים ב-README, סעיף "חיבור Microsoft 365".

**סטטוס בנייה בסביבת הפיתוח:** כל ה-JS עובר `node --check`; המודולים
(store/auth/graph) נטענים ונבדקו. ה-GUI לא הורץ בסביבה כי הורדת הבינארי של Electron
נחסמה ע"י ה-proxy — אצל המשתמש `npm install` יוריד אותו כרגיל.

---

## 6. כתובות ברירת המחדל של הפורטלים (ניתנות לעריכה בממשק)

| id | שם | url (לאימות/עדכון) |
|---|---|---|
| net_hamishpat | נט המשפט | https://www.court.gov.il/NGCS.Web.Site/ |
| mekarkein_bareshet | מקרקעין ברשת | https://www.gov.il/he/service/land_registration_extract |
| kelim_shluvim | כלים שלובים | https://kelim.mlinhal.gov.il/ |
| misui_mekarkein | מיסוי מקרקעין | https://www.misim.gov.il/ |
| rami_sheli | רמ"י שלי | https://www.gov.il/he/departments/israel_land_authority |

> חלק מהכתובות הן ניחוש-על-בסיס-ידע ועשויות להשתנות. הן ניתנות לעריכה במסך ההגדרות.
> **מטלה פתוחה:** לאמת כל URL מול דף הכניסה האמיתי של המייצג ולעדכן.

---

## 7. מה הלאה (הצעות שלא מומשו)

- **אימות כתובות הפורטלים** מול דפי הכניסה האמיתיים.
- **תזכורות דיונים** — זיהוי אירועי יומן שהם דיונים/מועדים והתראה מוקדמת.
- **מרכז "פעולות פתוחות"** — ריכוז מה שממתין בכל פורטל (דורש הגדרת דף המשימות לכל אתר).
- **אריזת התקנה** `.exe/.dmg/.AppImage` דרך `npm run dist` (electron-builder כבר מוגדר).
- **סנכרון תבניות** בין מכשירים.

---

## 8. פרומפט מוצע לשיחה החדשה

> "אני ממשיך פרויקט קיים: אפליקציית Electron בעברית בשם 'מייצג – Desktop' בענף
> `claude/desktop-representative-platform-0l3g2t` בריפו `Yoavsabach/-`. המסמך
> המצורף (HANDOFF.md) מתאר את כל מה שנבנה. אני רוצה ש[תוסיף X / תתקן Y / תארוז
> להתקנה]. שמור על אותה ארכיטקטורה (webviews עם persist partition, IPC דרך
> window.api, אחסון ב-JsonStore) ועל עברית RTL."
