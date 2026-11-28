/**
 * SHOOT BOOKING  →  GOOGLE CALENDAR CONNECTOR
 * --------------------------------------------------------------
 * Links the booking page to your Google Calendar:
 *   • The page greys out times you're already busy. Only busy/free
 *     times are shared. Event names and details are never shared.
 *   • Each new request is added to your calendar as "⏳ REQUEST".
 *   • You also get an email for each new request (optional).
 *
 * SETUP (about 5 minutes, free)
 *  1. On your phone or laptop, open script.google.com, signed in to the
 *     Google account whose calendar you use. Tap "New project", delete
 *     the sample code and paste this whole file. Save.
 *  2. Project Settings (gear icon) → Time zone → Asia/Karachi (GMT+05:00).
 *  3. Deploy → New deployment → gear icon → "Web app"
 *        Execute as:      Me
 *        Who has access:  Anyone
 *     → Deploy → Authorize access → pick your account →
 *       "Advanced" → "Go to project (unsafe)" → Allow.
 *     (Google shows this warning for every personal script. It's your
 *      own script running on your own account.)
 *  4. Copy the "Web app" URL (it ends in /exec) and paste it into
 *     calendarScriptUrl at the top of the booking page's script.
 *
 * HANDLING REQUESTS
 *  • Confirm: open the event and remove "⏳ REQUEST · " from the title.
 *  • Decline: delete the event. The slot opens up again on the page.
 *  • If you change this script later: Deploy → Manage deployments →
 *    edit (pencil) → Version: New version → Deploy.
 */

const SETTINGS = {
  calendarId: 'primary',        // or a specific calendar ID
  allDayEventsBlockDay: true,   // all-day events make the whole day unavailable
  emailMeOnNewRequest: true     // send yourself an email for each new request
};

function cal_() {
  return SETTINGS.calendarId === 'primary'
    ? CalendarApp.getDefaultCalendar()
    : CalendarApp.getCalendarById(SETTINGS.calendarId);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// 'yyyy-MM-dd' → Date at 00:00 in the script's time zone
function day_(s) {
  const p = String(s || '').split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}

/** GET ?from=yyyy-MM-dd&to=yyyy-MM-dd → busy times only */
function doGet(e) {
  const tz = Session.getScriptTimeZone();
  const from = day_(e.parameter.from);
  const to = day_(e.parameter.to);
  if (isNaN(from) || isNaN(to)) return json_({ ok: false });
  to.setDate(to.getDate() + 1);
  if (to - from > 45 * 864e5 || to <= from) return json_({ ok: false });

  const key = d => Utilities.formatDate(d, tz, 'yyyy-MM-dd');
  const busy = {}, fullDays = [];

  cal_().getEvents(from, to).forEach(ev => {
    try { if (ev.getMyStatus() === CalendarApp.GuestStatus.NO) return; } catch (_) {}

    if (ev.isAllDayEvent()) {
      if (!SETTINGS.allDayEventsBlockDay) return;
      const end = ev.getAllDayEndDate();
      for (let d = new Date(ev.getAllDayStartDate()); d < end; d.setDate(d.getDate() + 1)) fullDays.push(key(d));
      return;
    }

    // timed event — split across days if it runs past midnight
    const s = ev.getStartTime(), en = ev.getEndTime();
    let d = new Date(s.getFullYear(), s.getMonth(), s.getDate());
    while (d < en) {
      const next = new Date(d); next.setDate(next.getDate() + 1);
      const a = s > d ? s : d, b = en < next ? en : next;
      (busy[key(d)] = busy[key(d)] || []).push([
        Utilities.formatDate(a, tz, 'HH:mm'),
        b.getTime() === next.getTime() ? '24:00' : Utilities.formatDate(b, tz, 'HH:mm')
      ]);
      d = next;
    }
  });

  return json_({ ok: true, busy: busy, fullDays: fullDays });
}

/** POST (from the booking page) → creates a "⏳ REQUEST" event */
function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (_) { return json_({ ok: false }); }
  const okDate = /^\d{4}-\d{2}-\d{2}$/, okTime = /^\d{2}:\d{2}$/;
  if (!okDate.test(b.date) || !okTime.test(b.start) || !okTime.test(b.end)) return json_({ ok: false });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const p = b.date.split('-').map(Number);
    const sh = b.start.split(':').map(Number), eh = b.end.split(':').map(Number);
    const start = new Date(p[0], p[1] - 1, p[2], sh[0], sh[1]);
    const end = new Date(p[0], p[1] - 1, p[2], eh[0], eh[1]);
    if (!(end > start)) return json_({ ok: false });

    const clash = cal_().getEvents(start, end).length > 0;
    const title = (clash ? '⚠️ CLASH · ' : '') + '⏳ REQUEST · Shoot – ' + String(b.client || 'Client').slice(0, 80);
    const ev = cal_().createEvent(title, start, end, {
      location: String(b.location || '').slice(0, 500),
      description: String(b.details || '').slice(0, 5000)
    });
    try { ev.setColor(CalendarApp.EventColor.PALE_RED); } catch (_) {}

    if (SETTINGS.emailMeOnNewRequest) {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(), title, String(b.details || ''));
    }
    return json_({ ok: true, clash: clash });
  } finally {
    lock.releaseLock();
  }
}
