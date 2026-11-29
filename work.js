/* Labora — "My work" modules: Calendar, Notebook, Projects, Profile.
   Vanilla JS, no Lab AI, no fake data. All data lives in Labora.state
   (persisted to the visitor's own browser localStorage by Labora.save()).
   Exposes window.LaboraWork = { render } and Labora.renderCalendar.
*/
(function () {
  'use strict';

  // Event types (Phase 3): the original four plus pre/post-lab
  // deadlines, reports, practical exams, assignments, meetings and
  // study sessions. An unknown type from an old event still renders —
  // typeLabel falls back to the stored string.
  var TYPE_COLORS = {
    lab: '#46E8B1',        // mint
    lecture: '#A28AFF',    // violet
    deadline: '#F3B96B',   // gold
    experiment: '#7ED957', // green-ish
    prelab: '#6EC6FF',     // blue
    postlab: '#9AA5B1',    // grey
    report: '#FF8A7A',     // coral
    exam: '#E8B1FF',       // pink-violet
    assignment: '#F3B96B', // gold (label distinguishes it from deadline)
    meeting: '#9AA5B1',    // grey (label distinguishes it from post-lab)
    study: '#6EC6FF'       // blue (label distinguishes it from pre-lab)
  };
  var TYPE_LABELS = { lab: 'Lab', lecture: 'Lecture', deadline: 'Deadline', experiment: 'Experiment', prelab: 'Pre-lab deadline', postlab: 'Post-lab deadline', report: 'Lab report', exam: 'Practical exam', assignment: 'Assignment', meeting: 'Meeting', study: 'Study session' };
  // Event link fields (Phase 3): an event may link to a My Courses
  // workspace (courseId), an uploaded manual (manualId) and a generated
  // virtual lab (labId + labTitle). remindMe is an IN-APP reminder
  // only — Labora has no browser or push notifications, so a reminder
  // pins the event to the Home dashboard's upcoming list and marks it
  // with a bell; it never claims to notify outside the app.
  function normaliseEvent(e) {
    if (!e || typeof e !== 'object') return null;
    if (typeof e.id !== 'string' || !e.id) return null;
    return {
      id: e.id,
      title: String(e.title || 'Untitled session').slice(0, 120),
      course: String(e.course || ''),
      courseId: String(e.courseId || ''),
      type: String(e.type || 'lab'),
      date: String(e.date || ''),
      time: String(e.time || ''),
      manualId: String(e.manualId || ''),
      labId: String(e.labId || ''),
      labTitle: String(e.labTitle || ''),
      remindMe: e.remindMe === true
    };
  }
  // Resolve what an event opens: the manual wins when present, because
  // a generated lab's id ('gen-…') is minted fresh on every Generate
  // and is not stable across sessions, while the manual id is. A
  // lab-only event opens its pre/post-lab workflow; a course-only
  // event opens the course. Pure — exported for tests.
  function resolveEventLink(ev) {
    var e = normaliseEvent(ev);
    if (!e) return { kind: 'none' };
    if (e.manualId) return { kind: 'manual', manualId: e.manualId, labId: e.labId, labTitle: e.labTitle, courseId: e.courseId };
    if (e.labId) return { kind: 'lab', labId: e.labId, labTitle: e.labTitle, courseId: e.courseId, manualId: '' };
    if (e.courseId) return { kind: 'course', courseId: e.courseId };
    return { kind: 'none' };
  }
  function openLinkedEvent(ev) {
    var link = resolveEventLink(ev);
    if (link.kind === 'manual' && window.LaboraManuals && typeof window.LaboraManuals.openDoc === 'function') {
      return window.LaboraManuals.openDoc(link.manualId);
    }
    if (link.kind === 'lab' && window.LaboraWorkflow && typeof window.LaboraWorkflow.openForLab === 'function') {
      return window.LaboraWorkflow.openForLab({ labId: link.labId, labTitle: link.labTitle || (ev && ev.title) || '', courseId: link.courseId || '', manualId: '' });
    }
    if (link.kind === 'course' && window.LaboraCourses && typeof window.LaboraCourses.openCourse === 'function') {
      return window.LaboraCourses.openCourse(link.courseId);
    }
    if (link.kind === 'manual' || link.kind === 'lab') { toast('That linked lab did not load — press Retry on the page banner and try again.'); return false; }
    toast('This event is not linked to a course, manual or lab yet — edit it to add a link.');
    return false;
  }
  // ---- ICS export (pure) ----
  // One VEVENT per event; all-day when no time is set, otherwise a
  // 1-hour block from the start time. No invented end times: the
  // 1-hour default is labelled as such in the description.
  function icsEscape(s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }
  function icsFold(line) {
    // RFC 5545: lines over 75 octets are folded with CRLF + one space.
    var out = '';
    while (line.length > 75) { out += line.slice(0, 75) + '\r\n '; line = line.slice(75); }
    return out + line;
  }
  function buildICS(events, opts) {
    opts = opts || {};
    var list = (Array.isArray(events) ? events : []).map(normaliseEvent).filter(Boolean);
    if (opts.courseId) list = list.filter(function (e) { return e.courseId === opts.courseId; });
    list.sort(function (a, b) { return ((a.date || '') + ' ' + (a.time || '')) < ((b.date || '') + ' ' + (b.time || '')) ? -1 : 1; });
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Labora//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    list.forEach(function (e) {
      var d = parseDate(e.date);
      if (!d) return; // undated events cannot be placed on a calendar
      var start, end;
      if (e.time && /^\d{2}:\d{2}/.test(e.time)) {
        var hm = e.time.split(':');
        start = e.date.replace(/-/g, '') + 'T' + hm[0] + hm[1] + '00';
        var endH = (parseInt(hm[0], 10) + 1) % 24;
        end = e.date.replace(/-/g, '') + 'T' + String(endH).padStart(2, '0') + hm[1] + '00';
      } else {
        start = e.date.replace(/-/g, '');
        var next = new Date(d); next.setDate(next.getDate() + 1);
        end = dateKey(next).replace(/-/g, '');
      }
      var desc = typeLabel(e.type) + (e.course ? ' · ' + e.course : '') +
        (e.labTitle ? ' · Lab: ' + e.labTitle : '') +
        (e.time ? '' : '') +
        (e.time && /^\d{2}:\d{2}/.test(e.time) ? '' : ' · All-day event') +
        (e.time && /^\d{2}:\d{2}/.test(e.time) ? ' · Ends 1 hour after the start time (Labora default — edit the end time in your calendar app if it runs longer)' : '');
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + e.id + '@labora');
      lines.push('DTSTAMP:' + stamp);
      lines.push('DTSTART' + (e.time ? '' : ';VALUE=DATE') + ':' + start);
      lines.push('DTEND' + (e.time ? '' : ';VALUE=DATE') + ':' + end);
      lines.push('SUMMARY:' + icsEscape(e.title));
      lines.push('DESCRIPTION:' + icsEscape(desc));
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }
  function downloadICS(events, opts, filename) {
    try {
      var text = buildICS(events, opts);
      var blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename || 'labora-calendar.ics';
      document.body.appendChild(a); a.click();
      setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
      return true;
    } catch (e) { toast('Calendar export failed in this browser.'); return false; }
  }
  var WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

  // Calendar view state (local, not persisted).
  var calView = 'month'; // 'month' | 'week' | 'day'
  var calCursor = new Date(); // the month/week/day currently shown
  calCursor.setHours(0, 0, 0, 0);
  var editingEventId = null;

  /* ---------- helpers ---------- */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function $(id) { return document.getElementById(id); }

  function state() { return window.Labora.state; }

  function ensureArrays() {
    var s = state();
    if (!Array.isArray(s.events)) s.events = [];
    // Phase 3: normalise stored events so old events (no link fields)
    // and new ones share one shape; nothing is dropped.
    s.events = s.events.map(normaliseEvent).filter(Boolean);
    if (!Array.isArray(s.notes)) s.notes = [];
    if (!Array.isArray(s.projects)) s.projects = [];
    if (!s.profile || typeof s.profile !== 'object') s.profile = {};
    if (!s.profile) s.profile = {};
    // Notebook 2.0 migration (idempotent): legacy notes gain id,
    // timestamps, tags, kind, history and attachments — nothing lost.
    if (typeof migrateNote === 'function') {
      var before = JSON.stringify(s.notes);
      s.notes = s.notes.map(migrateNote).filter(Boolean);
      if (JSON.stringify(s.notes) !== before) { try { window.Labora.save(); } catch (e) { /* save is best-effort here */ } }
    }
    // Notebook folders: stored in state.noteFolders and synced like
    // notes. Notes pointing at a folder that no longer exists are
    // moved to "No folder" — their content is never dropped.
    if (typeof normaliseFolders === 'function') {
      s.noteFolders = normaliseFolders(s.noteFolders);
      var folderIds = {};
      s.noteFolders.forEach(function (f) { folderIds[f.id] = true; });
      s.notes.forEach(function (n) {
        if (n && n.folderId && !folderIds[n.folderId]) n.folderId = '';
      });
    }
  }

  // Parse 'YYYY-MM-DD' as a local date (avoids UTC shift).
  function parseDate(str) {
    var p = String(str || '').split('-');
    if (p.length !== 3) return null;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(d.getTime()) ? null : d;
  }

  function dateKey(d) {
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  function todayKey() { return dateKey(new Date()); }

  function fmtDate(str) {
    var d = parseDate(str);
    if (!d) return esc(str || '');
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  function fmtTime(t) { return esc(t || ''); }

  function daysUntil(str) {
    var d = parseDate(str);
    if (!d) return null;
    var now = new Date(); now.setHours(0, 0, 0, 0);
    return Math.round((d.getTime() - now.getTime()) / 86400000);
  }

  function typeColor(type) { return TYPE_COLORS[type] || '#A28AFF'; }
  function typeLabel(type) { return TYPE_LABELS[type] || type || 'Session'; }

  function sortedEvents() {
    return state().events.slice().sort(function (a, b) {
      var da = (a.date || '') + ' ' + (a.time || '');
      var db = (b.date || '') + ' ' + (b.time || '');
      return da < db ? -1 : da > db ? 1 : 0;
    });
  }

  function upcomingEvents() {
    var t = todayKey();
    return sortedEvents().filter(function (e) { return (e.date || '') >= t; });
  }

  function newId() { return 'id-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36); }

  function save() { window.Labora.save(); }

  function toast(msg) {
    if (window.Labora.toast) window.Labora.toast(msg);
  }

  /* ---------- Home banner: #next-up and #home-sessions ---------- */

  function renderHome() {
    var nextUp = $('next-up');
    var homeSessions = $('home-sessions');
    if (!nextUp && !homeSessions) return;

    var upcoming = upcomingEvents();
    var next = upcoming[0] || null;

    if (nextUp) {
      if (!next) {
        nextUp.textContent = 'No upcoming sessions yet — add one in Calendar.';
      } else {
        var n = daysUntil(next.date);
        var when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days';
        nextUp.textContent = 'Next up — ' + next.title + ' ' + when +
          (next.time ? ' at ' + next.time : '') +
          (next.course ? ' (' + next.course + ')' : '');
      }
    }

    if (homeSessions) {
      var list = upcoming.slice(0, 5);
      if (!list.length) {
        homeSessions.innerHTML = '<p class="muted">No upcoming sessions. Add your first one in Calendar.</p>';
        return;
      }
      var t = todayKey();
      homeSessions.innerHTML = list.map(function (e) {
        var isToday = e.date === t;
        var style = isToday
          ? 'border-left: 4px solid ' + typeColor(e.type) + '; background: rgba(70,232,177,0.08);'
          : 'border-left: 4px solid ' + typeColor(e.type) + ';';
        return '<div class="home-session" style="' + style + '">' +
          '<strong>' + esc(e.title) + '</strong>' +
          (e.remindMe ? ' <span title="Reminder set — this event is pinned to your upcoming list. Labora has no browser or push notifications.">🔔</span>' : '') +
          (isToday ? ' <span class="badge-today">Today</span>' : '') +
          '<span class="muted"> — ' + fmtDate(e.date) +
          (e.time ? ' at ' + fmtTime(e.time) : '') +
          (e.course ? ' · ' + esc(e.course) : '') +
          ' · ' + esc(typeLabel(e.type)) + '</span></div>';
      }).join('');
    }
  }

  /* ---------- Calendar ---------- */

  function rangeStartEnd() {
    var start, end;
    if (calView === 'month') {
      start = new Date(calCursor.getFullYear(), calCursor.getMonth(), 1);
      end = new Date(calCursor.getFullYear(), calCursor.getMonth() + 1, 0);
    } else if (calView === 'week') {
      start = new Date(calCursor);
      start.setDate(start.getDate() - start.getDay()); // Sunday
      end = new Date(start); end.setDate(end.getDate() + 6);
    } else {
      start = new Date(calCursor);
      end = new Date(calCursor);
    }
    start.setHours(0, 0, 0, 0); end.setHours(0, 0, 0, 0);
    return { start: start, end: end };
  }

  function calTitle() {
    var r = rangeStartEnd();
    if (calView === 'month') return MONTHS[calCursor.getMonth()] + ' ' + calCursor.getFullYear();
    if (calView === 'week') {
      var s = r.start, e = r.end;
      var sameMonth = s.getMonth() === e.getMonth();
      return MONTHS[s.getMonth()] + ' ' + s.getDate() + ' – ' +
        (sameMonth ? '' : MONTHS[e.getMonth()] + ' ') + e.getDate() + ', ' + e.getFullYear();
    }
    return calCursor.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }

  function eventsOn(key) {
    return sortedEvents().filter(function (e) { return e.date === key; });
  }

  function eventChip(e) {
    return '<div class="cal-chip" data-event-id="' + esc(e.id) + '" title="' + esc(e.title) + '"' +
      ' style="background:' + typeColor(e.type) + ';">' +
      (e.time ? esc(e.time) + ' ' : '') + esc(e.title) + '</div>';
  }

  function monthGrid() {
    var year = calCursor.getFullYear(), month = calCursor.getMonth();
    var first = new Date(year, month, 1);
    var daysInMonth = new Date(year, month + 1, 0).getDate();
    var t = todayKey();
    var html = '<div class="cal-grid">' +
      WEEKDAYS.map(function (d) { return '<div class="cal-weekday">' + d + '</div>'; }).join('');
    var i;
    for (i = 0; i < first.getDay(); i++) html += '<div class="cal-cell cal-cell-empty"></div>';
    for (var day = 1; day <= daysInMonth; day++) {
      var d = new Date(year, month, day);
      var key = dateKey(d);
      var isToday = key === t;
      html += '<div class="cal-cell' + (isToday ? ' cal-today' : '') + '" data-date="' + key + '">' +
        '<div class="cal-daynum">' + day + '</div>' +
        eventsOn(key).map(eventChip).join('') +
        '</div>';
    }
    html += '</div>';
    return html;
  }

  function weekGrid() {
    var r = rangeStartEnd();
    var t = todayKey();
    var html = '<div class="cal-grid cal-week-grid">';
    for (var i = 0; i < 7; i++) {
      var d = new Date(r.start); d.setDate(d.getDate() + i);
      var key = dateKey(d);
      html += '<div class="cal-cell' + (key === t ? ' cal-today' : '') + '" data-date="' + key + '">' +
        '<div class="cal-daynum">' + WEEKDAYS[d.getDay()] + ' ' + d.getDate() + '</div>' +
        eventsOn(key).map(eventChip).join('') + '</div>';
    }
    html += '</div>';
    return html;
  }

  function dayGrid() {
    var key = dateKey(calCursor);
    var t = todayKey();
    var evs = eventsOn(key);
    var html = '<div class="cal-day">' +
      '<div class="cal-daynum' + (key === t ? ' cal-today-label' : '') + '">' +
      calCursor.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) +
      (key === t ? ' — Today' : '') + '</div>';
    if (!evs.length) html += '<p class="muted">No sessions on this day.</p>';
    else html += evs.map(eventChip).join('');
    html += '</div>';
    return html;
  }

  function sessionRow(e) {
    var link = resolveEventLink(e);
    return '<li class="session-row" style="border-left: 4px solid ' + typeColor(e.type) + ';">' +
      '<div class="session-main"><strong>' + esc(e.title) + '</strong>' +
      (e.remindMe ? ' <span title="Reminder set — pinned to your Home upcoming list. Labora has no browser or push notifications.">🔔</span>' : '') +
      '<span class="muted"> ' + fmtDate(e.date) +
      (e.time ? ' at ' + fmtTime(e.time) : '') +
      (e.course ? ' · ' + esc(e.course) : '') + '</span> ' +
      '<span class="type-tag" style="background:' + typeColor(e.type) + ';">' + esc(typeLabel(e.type)) + '</span>' +
      (e.labTitle ? ' <span class="muted">· ' + esc(e.labTitle) + '</span>' : '') + '</div>' +
      '<div class="session-actions">' +
      (link.kind !== 'none' ? '<button type="button" class="btn-small" data-open-event="' + esc(e.id) + '">Open ' + (link.kind === 'manual' ? 'lab' : link.kind === 'lab' ? 'workflow' : 'course') + ' →</button> ' : '') +
      '<button type="button" class="btn-small" data-edit-event="' + esc(e.id) + '">Edit</button> ' +
      '<button type="button" class="btn-small btn-danger" data-delete-event="' + esc(e.id) + '">Delete</button>' +
      '</div></li>';
  }

  // Options for the event form's Manual picker (uploaded manuals) and
  // Lab picker (generated labs assigned to a course, plus the lab
  // currently open in Manual-to-Lab). Labels carry the course name so
  // two labs with the same title stay distinguishable.
  function manualOptionsHtml(selectedId) {
    var opts = '<option value="">— No manual —</option>';
    var docs = [];
    try { if (window.LaboraManuals && typeof window.LaboraManuals.listDocs === 'function') docs = window.LaboraManuals.listDocs(); } catch (e) { docs = []; }
    docs.forEach(function (d) {
      var label = d.name;
      try { if (window.LaboraManuals && typeof window.LaboraManuals.docLabel === 'function') label = window.LaboraManuals.docLabel(d, docs); } catch (e) { /* keep the plain name */ }
      opts += '<option value="' + esc(d.id) + '"' + (d.id === selectedId ? ' selected' : '') + '>' + esc(label) + '</option>';
    });
    return opts;
  }
  function labOptionsHtml(selectedId) {
    var opts = '<option value="">— No lab —</option>';
    var seen = {};
    function addLab(id, title, courseName) {
      if (!id || seen[id]) return; seen[id] = true;
      opts += '<option value="' + esc(id) + '"' + (id === selectedId ? ' selected' : '') + ' data-lab-title="' + esc(title) + '">' + esc(title) + (courseName ? ' (' + esc(courseName) + ')' : '') + '</option>';
    }
    try {
      if (window.LaboraCourses && typeof window.LaboraCourses.list === 'function') {
        window.LaboraCourses.list().forEach(function (c) {
          var cname = '';
          try { cname = window.LaboraCourses.displayName(c); } catch (e) { cname = c.name || ''; }
          (c.labs || []).forEach(function (l) { addLab(l.id, l.title, cname); });
          (c.sessions || []).forEach(function (s) { if (s.labId) addLab(s.labId, s.labTitle || s.title, cname); });
        });
      }
    } catch (e) { /* no course labs available */ }
    try {
      if (window.LaboraManuals && typeof window.LaboraManuals.getCurrentSpec === 'function') {
        var spec = window.LaboraManuals.getCurrentSpec();
        if (spec && spec.id) addLab(spec.id, spec.title, 'Manual-to-Lab');
      }
    } catch (e) { /* no current spec */ }
    return opts;
  }

  function renderCalendar() {
    var host = $('calendar');
    if (!host) return;
    ensureArrays();

    var r = rangeStartEnd();
    var inRange = sortedEvents().filter(function (e) {
      var d = parseDate(e.date);
      return d && d >= r.start && d <= r.end;
    });

    var editing = editingEventId
      ? state().events.find(function (e) { return e.id === editingEventId; })
      : null;
    // Course picker: My Courses workspaces when any exist; a legacy
    // free-text course name on an old event is kept as its own option
    // so editing it never silently drops the name.
    var courseOptions = '';
    if (window.LaboraCourses && window.LaboraCourses.courseOptionsHtml) {
      courseOptions = window.LaboraCourses.courseOptionsHtml(editing ? (editing.courseId || '') : '');
    } else {
      courseOptions = '<option value="">— No course —</option>';
    }
    if (editing && editing.course && !editing.courseId) {
      courseOptions += '<option value="__legacy__" selected>' + esc(editing.course) + ' (not a My Courses workspace)</option>';
    }

    var grid = calView === 'month' ? monthGrid() : calView === 'week' ? weekGrid() : dayGrid();

    host.innerHTML =
      '<h2>Calendar</h2>' +
      '<div class="cal-controls">' +
        '<button type="button" class="btn-small" data-cal-nav="prev">‹ Prev</button>' +
        '<button type="button" class="btn-small" data-cal-nav="today">Today</button>' +
        '<button type="button" class="btn-small" data-cal-nav="next">Next ›</button>' +
        '<span class="cal-title">' + esc(calTitle()) + '</span>' +
        '<span class="cal-views">' +
          ['month', 'week', 'day'].map(function (v) {
            return '<button type="button" class="btn-small' + (calView === v ? ' active' : '') +
              '" data-cal-view="' + v + '">' + v.charAt(0).toUpperCase() + v.slice(1) + '</button>';
          }).join(' ') +
        '</span>' +
      '</div>' +
      '<div class="cal-legend">' +
        Object.keys(TYPE_COLORS).map(function (t) {
          return '<span class="legend-item"><span class="legend-dot" style="background:' + TYPE_COLORS[t] + ';"></span>' + esc(typeLabel(t)) + '</span>';
        }).join(' ') +
      '</div>' +
      grid +
      '<h3>Sessions ' + (calView === 'month' ? 'this month' : calView === 'week' ? 'this week' : 'on this day') + '</h3>' +
      (inRange.length
        ? '<ul class="session-list">' + inRange.map(sessionRow).join('') + '</ul>'
        : '<p class="muted">No sessions in this view yet.</p>') +
      '<h3>Reminders</h3>' +
      (function () {
        var rem = upcomingEvents().filter(function (e) { return e.remindMe; });
        if (!rem.length) return '<p class="muted">No reminders set. Tick “Remind me” on a session and it is pinned to your Home dashboard’s upcoming list — Labora has no browser or push notifications, so nothing is sent outside the app.</p>';
        return '<ul class="session-list">' + rem.map(function (e) {
          return '<li class="session-row" style="border-left: 4px solid ' + typeColor(e.type) + ';"><div class="session-main">🔔 <strong>' + esc(e.title) + '</strong><span class="muted"> ' + fmtDate(e.date) + (e.time ? ' at ' + fmtTime(e.time) : '') + (e.course ? ' · ' + esc(e.course) : '') + '</span></div>' +
            '<div class="session-actions">' + (resolveEventLink(e).kind !== 'none' ? '<button type="button" class="btn-small" data-open-event="' + esc(e.id) + '">Open →</button> ' : '') + '<button type="button" class="btn-small" data-edit-event="' + esc(e.id) + '">Edit</button></div></li>';
        }).join('') + '</ul>';
      })() +
      '<h3>Export calendar</h3>' +
      '<p class="muted">Download your events as an .ics file and import it into Google Calendar, Apple Calendar or Outlook. Timed events export as a 1-hour block (Labora’s default — adjust the end time in your calendar app if the session runs longer); all-day events export as full days.</p>' +
      '<div class="row"><button type="button" class="btn" id="cal-export-all">Download all events (.ics)</button> ' +
      '<label style="display:inline-flex;gap:6px;align-items:center">Per course <select id="cal-export-course">' +
        '<option value="">— pick a course —</option>' +
        (window.LaboraCourses && window.LaboraCourses.list ? window.LaboraCourses.list().map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(window.LaboraCourses.displayName(c)) + '</option>'; }).join('') : '') +
      '</select></label> <button type="button" class="btn" id="cal-export-course-btn">Download course (.ics)</button></div>' +
      '<h3>' + (editing ? 'Edit session' : 'Add a session') + '</h3>' +
      '<form id="event-form" class="form-stack">' +
        '<label>Title <input type="text" name="title" required maxlength="120" placeholder="e.g. MBG*3350 lab — qPCR" value="' + esc(editing ? editing.title : '') + '"></label>' +
        '<label>Course <select name="courseId">' + courseOptions + '</select></label>' +
        '<label>Manual (optional) <select name="manualId">' + manualOptionsHtml(editing ? (editing.manualId || '') : '') + '</select></label>' +
        '<label>Generated lab (optional) <select name="labId">' + labOptionsHtml(editing ? (editing.labId || '') : '') + '</select></label>' +
        '<label>Type <select name="type">' +
          Object.keys(TYPE_LABELS).map(function (t) {
            return '<option value="' + t + '"' + ((editing ? editing.type : 'lab') === t ? ' selected' : '') + '>' + esc(TYPE_LABELS[t]) + '</option>';
          }).join('') +
        '</select></label>' +
        '<label>Date <input type="date" name="date" required value="' + esc(editing ? editing.date : '') + '"></label>' +
        '<label>Time <input type="time" name="time" value="' + esc(editing ? (editing.time || '') : '') + '"></label>' +
        '<label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="remindMe" value="1"' + (editing && editing.remindMe ? ' checked' : '') + ' style="margin-top:4px"> <span>Remind me — pin this event to the Home dashboard’s upcoming list.<br><span class="muted">In-app only: Labora has no browser or push notifications, so this never sends anything outside the app.</span></span></label>' +
        '<div class="form-actions">' +
          '<button type="submit" class="btn-primary">' + (editing ? 'Save changes' : 'Add session') + '</button>' +
          (editing ? ' <button type="button" class="btn-small" data-cancel-edit>Cancel</button>' : '') +
        '</div>' +
      '</form>';

    // --- bind calendar controls ---
    host.querySelectorAll('[data-cal-nav]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var dir = btn.getAttribute('data-cal-nav');
        if (dir === 'today') {
          calCursor = new Date(); calCursor.setHours(0, 0, 0, 0);
        } else {
          var step = dir === 'next' ? 1 : -1;
          if (calView === 'month') calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + step, 1);
          else if (calView === 'week') calCursor.setDate(calCursor.getDate() + 7 * step);
          else calCursor.setDate(calCursor.getDate() + step);
        }
        render();
      });
    });
    host.querySelectorAll('[data-cal-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        calView = btn.getAttribute('data-cal-view');
        render();
      });
    });
    host.querySelectorAll('[data-delete-event]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-delete-event');
        state().events = state().events.filter(function (e) { return e.id !== id; });
        if (editingEventId === id) editingEventId = null;
        save(); render(); toast('Session deleted.');
      });
    });
    host.querySelectorAll('[data-edit-event]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        editingEventId = btn.getAttribute('data-edit-event');
        render();
        var titleInput = host.querySelector('#event-form input[name="title"]');
        if (titleInput) titleInput.focus();
      });
    });
    // Deep links: an event chip, or its Open button, opens the linked
    // manual (regenerating its virtual lab), the lab workflow, or the
    // course. An unlinked event says so instead of going nowhere.
    function openEventById(id) {
      var ev = state().events.filter(function (e) { return e.id === id; })[0];
      if (ev) openLinkedEvent(ev);
    }
    host.querySelectorAll('[data-open-event]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) { ev.stopPropagation(); openEventById(btn.getAttribute('data-open-event')); });
    });
    host.querySelectorAll('.cal-chip[data-event-id]').forEach(function (chip) {
      chip.addEventListener('click', function (ev) { ev.stopPropagation(); openEventById(chip.getAttribute('data-event-id')); });
    });
    var exportAllBtn = $('cal-export-all');
    if (exportAllBtn) exportAllBtn.addEventListener('click', function () {
      if (downloadICS(state().events, {}, 'labora-calendar.ics')) toast('Calendar exported — ' + state().events.length + ' event' + (state().events.length === 1 ? '' : 's') + ' in the .ics file.');
    });
    var exportCourseBtn = $('cal-export-course-btn');
    if (exportCourseBtn) exportCourseBtn.addEventListener('click', function () {
      var sel = $('cal-export-course');
      var courseId = sel ? sel.value : '';
      if (!courseId) { toast('Pick a course first.'); return; }
      var n = state().events.filter(function (e) { return e.courseId === courseId; }).length;
      if (downloadICS(state().events, { courseId: courseId }, 'labora-calendar-' + courseId + '.ics')) toast('Course calendar exported — ' + n + ' event' + (n === 1 ? '' : 's') + ' in the .ics file.');
    });
    var cancelBtn = host.querySelector('[data-cancel-edit]');
    if (cancelBtn) cancelBtn.addEventListener('click', function () {
      editingEventId = null; render();
    });
    host.querySelectorAll('.cal-cell[data-date]').forEach(function (cell) {
      cell.addEventListener('click', function (ev) {
        if (ev.target.closest('[data-edit-event],[data-delete-event],[data-open-event],.cal-chip')) return;
        var d = parseDate(cell.getAttribute('data-date'));
        if (!d) return;
        calCursor = d; calView = 'day'; render();
      });
    });

    var form = $('event-form');
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var fd = new FormData(form);
      var title = String(fd.get('title') || '').trim();
      var date = String(fd.get('date') || '').trim();
      if (!title || !date) { toast('Title and date are required.'); return; }
      var courseIdVal = String(fd.get('courseId') || '').trim();
      var courseName = '';
      var courseId = '';
      if (courseIdVal === '__legacy__' && editing) {
        courseName = editing.course || '';
      } else if (courseIdVal && window.LaboraCourses && window.LaboraCourses.get) {
        var picked = window.LaboraCourses.get(courseIdVal);
        if (picked) { courseId = picked.id; courseName = window.LaboraCourses.displayName(picked); }
      }
      var data = {
        title: title,
        course: courseName,
        courseId: courseId,
        type: String(fd.get('type') || 'lab'),
        date: date,
        time: String(fd.get('time') || '').trim(),
        manualId: String(fd.get('manualId') || '').trim(),
        labId: String(fd.get('labId') || '').trim(),
        labTitle: '',
        remindMe: fd.get('remindMe') === '1'
      };
      // Keep the lab's display title with the event so the calendar can
      // name it without depending on the course workspace still existing.
      if (data.labId) {
        var labSel = form.querySelector('select[name="labId"]');
        var labOpt = labSel ? labSel.querySelector('option[value="' + data.labId.replace(/"/g, '') + '"]') : null;
        data.labTitle = labOpt ? (labOpt.getAttribute('data-lab-title') || labOpt.textContent || '') : (editing ? editing.labTitle || '' : '');
      }
      if (editing) {
        // Editing an event keeps its links unless the form changed them;
        // the selects above always carry the current values.
        Object.assign(editing, data);
        toast('Session updated.');
      } else {
        data.id = newId();
        state().events.push(data);
        toast('Session added.');
      }
      editingEventId = null;
      save(); render();
    });

    renderHome();
  }

  /* ---------- Notebook 2.0 ---------- */
  // Notebook 2.0 — extends the v1 Notebook without losing any entry.
  // Migration (migrateNote/sanitiseNote, run in ensureArrays): every
  // legacy note {title, body, date, courseId} gains an id, createdAt /
  // updatedAt timestamps, tags, a kind label, an empty revision
  // history and an empty attachment list. Nothing is dropped: the
  // original body is kept verbatim as bodyText and as escaped bodyHtml.
  //
  // Real vs simulated: every entry carries a kind — 'general',
  // 'simulated' (from the Virtual Lab / Play Lab) or 'real' (a
  // measurement or observation from the physical lab). The two are
  // labelled on the card and never mixed: a simulated result is never
  // presented as a real measurement (same rule as workflow.js).
  // Rich text: a contenteditable editor with Bold / Italic / List /
  // Equation buttons. Saved HTML is passed through sanitizeRichHtml
  // (whitelist of b, strong, i, em, ul, ol, li, p, br, code and span
  // with class nb-eq only; every other tag/attribute is stripped, so
  // no raw HTML or script can be injected). Equations are LaTeX-style
  // $...$ input rendered as styled monospace text — never
  // fake-rendered as real typeset maths.
  // Attachments: small files only, 200 KB each, max 5 per entry,
  // stored as data URLs in state. PDF export: a print-friendly view
  // of a single entry via window.print with print CSS.

  var MAX_ATTACHMENT_BYTES = 200 * 1024;
  var MAX_ATTACHMENTS_PER_NOTE = 5;
  var MAX_HISTORY = 20;
  var MAX_TAGS = 20;
  var KIND_LABELS = {
    general: 'General note',
    simulated: 'Simulated — from Virtual Lab / Play Lab',
    real: 'Real measurement — from physical lab'
  };
  var TEMPLATES = {
    observation: {
      label: 'Observation',
      bodyHtml: '<p><strong>Aim:</strong> </p><p><strong>What I observed:</strong> </p><p><strong>Conditions:</strong> </p><p><strong>What it might mean:</strong> </p>'
    },
    calculation: {
      label: 'Calculation',
      bodyHtml: '<p><strong>Given:</strong> </p><p><strong>Formula:</strong> $ $</p><p><strong>Working:</strong> </p><p><strong>Result (with units):</strong> </p><p><strong>Check:</strong> does the answer make sense?</p>'
    },
    results: {
      label: 'Results',
      bodyHtml: '<p><strong>Result:</strong> </p><p><strong>Expected:</strong> </p><p><strong>Difference:</strong> </p><p><strong>What it means:</strong> </p>'
    },
    reflection: {
      label: 'Reflection',
      bodyHtml: '<p><strong>What went well:</strong> </p><p><strong>What was tricky:</strong> </p><p><strong>What I would change:</strong> </p><p><strong>Next step:</strong> </p>'
    }
  };

  // Notebook UI state (local, not persisted).
  var nbQuery = '', nbCourse = '', nbTag = '', nbKind = '';
  var nbFolder = ''; // '' = all folders, '__none__' = no folder, else a folder id
  var nbRenamingId = null, nbDeletingId = null;
  var nbEditingId = null, nbHistoryId = null;
  var nbPendingAttachments = [];

  function newFolderId() { return 'folder-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36); }

  // ---- Notebook folders (pure model) ----
  // A folder is { id, name, courseId, createdAt }. Notes carry a
  // folderId ('' = no folder). Folders live in state.noteFolders, so
  // they persist and sync exactly like notes do. Deleting a folder
  // never deletes its notes — they move to "No folder".
  function normaliseFolder(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var name = String(raw.name == null ? '' : raw.name).trim().slice(0, 80);
    if (!name) return null;
    return {
      id: String(raw.id || newFolderId()),
      name: name,
      courseId: String(raw.courseId || ''),
      createdAt: String(raw.createdAt || new Date().toISOString())
    };
  }
  function normaliseFolders(list) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (raw) {
      var f = normaliseFolder(raw);
      if (f && !seen[f.id]) { seen[f.id] = true; out.push(f); }
    });
    return out;
  }
  function createFolder(folders, name, courseId) {
    var clean = String(name == null ? '' : name).trim().slice(0, 80);
    if (!clean) return { ok: false, error: 'Give the folder a name first.' };
    var list = normaliseFolders(folders);
    var dup = list.filter(function (f) { return f.name.toLowerCase() === clean.toLowerCase(); })[0];
    if (dup) return { ok: false, error: 'A folder called "' + dup.name + '" already exists.' };
    var folder = { id: newFolderId(), name: clean, courseId: String(courseId || ''), createdAt: new Date().toISOString() };
    list.push(folder);
    return { ok: true, folders: list, folder: folder };
  }
  function renameFolder(folders, id, name) {
    var clean = String(name == null ? '' : name).trim().slice(0, 80);
    if (!clean) return { ok: false, error: 'Give the folder a name first.' };
    var list = normaliseFolders(folders);
    var target = list.filter(function (f) { return f.id === id; })[0];
    if (!target) return { ok: false, error: 'That folder no longer exists.' };
    var dup = list.filter(function (f) { return f.id !== id && f.name.toLowerCase() === clean.toLowerCase(); })[0];
    if (dup) return { ok: false, error: 'A folder called "' + dup.name + '" already exists.' };
    target.name = clean;
    return { ok: true, folders: list, folder: target };
  }
  // Delete a folder: its notes are moved to "No folder", never deleted.
  function deleteFolder(folders, notes, id) {
    var list = normaliseFolders(folders);
    var kept = list.filter(function (f) { return f.id !== id; });
    var moved = 0;
    var updated = (Array.isArray(notes) ? notes : []).map(function (n) {
      if (n && n.folderId === id) { moved++; var c = Object.assign({}, n); c.folderId = ''; return c; }
      return n;
    });
    return { folders: kept, notes: updated, moved: moved };
  }
  function folderCounts(notes, folders) {
    var counts = { __none__: 0 };
    normaliseFolders(folders).forEach(function (f) { counts[f.id] = 0; });
    (Array.isArray(notes) ? notes : []).forEach(function (n) {
      var fid = n && n.folderId ? String(n.folderId) : '';
      if (fid && Object.prototype.hasOwnProperty.call(counts, fid)) counts[fid]++;
      else counts.__none__++;
    });
    return counts;
  }
  function folderById(folders, id) {
    if (!id) return null;
    return normaliseFolders(folders).filter(function (f) { return f.id === id; })[0] || null;
  }

  function noteId() { return 'note-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36); }

  function plainTextFromHtml(html) {
    var h = String(html || '');
    if (typeof document !== 'undefined' && document.createElement) {
      var d = document.createElement('div');
      d.innerHTML = h;
      return (d.textContent || '').replace(/\s+\n/g, '\n').trim();
    }
    return h.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
  }

  // Whitelist sanitiser for rich-text HTML. Allowed: b, strong, i, em,
  // ul, ol, li, p, br, code, span (class "nb-eq" only). Everything else
  // is unwrapped (children kept) and every attribute is dropped except
  // that one class. Falls back to plain-text escaping with no DOM.
  var RICH_TAGS = { B: 1, STRONG: 1, I: 1, EM: 1, UL: 1, OL: 1, LI: 1, P: 1, BR: 1, CODE: 1, SPAN: 1 };
  function sanitizeRichHtml(html) {
    var h = String(html || '');
    if (typeof document === 'undefined' || !document.createElement) {
      return esc(plainTextFromHtml(h)).replace(/\n/g, '<br>');
    }
    var wrap = document.createElement('div');
    wrap.innerHTML = h;
    function clean(node) {
      var kids = Array.prototype.slice.call(node.childNodes);
      kids.forEach(function (child) {
        if (child.nodeType === 3) return; // text: keep as-is
        if (child.nodeType !== 1) { node.removeChild(child); return; }
        if (!RICH_TAGS[child.tagName]) {
          // Unwrap: move its (cleaned) children up, drop the tag.
          clean(child);
          while (child.firstChild) node.insertBefore(child.firstChild, child);
          node.removeChild(child);
          return;
        }
        // Allowed tag: drop all attributes except span.nb-eq.
        var keepClass = child.tagName === 'SPAN' && child.getAttribute('class') === 'nb-eq';
        var attrs = Array.prototype.slice.call(child.attributes || []);
        attrs.forEach(function (a) { child.removeAttribute(a.name); });
        if (keepClass) child.setAttribute('class', 'nb-eq');
        clean(child);
      });
    }
    clean(wrap);
    return wrap.innerHTML;
  }

  // $...$ segments (single line, no tags inside) become styled
  // monospace "equation" spans. The content is already escaped by the
  // sanitiser, so this never injects HTML. It is labelled as styled
  // text, not typeset maths.
  function renderEquations(safeHtml) {
    return String(safeHtml || '').replace(/\$([^$<>\n]{1,120})\$/g, function (m, inner) {
      return '<code class="nb-eq">$' + inner + '$</code>';
    });
  }

  function renderNoteBody(note) {
    var html = note.bodyHtml || esc(note.bodyText || note.body || '').replace(/\n/g, '<br>');
    return renderEquations(sanitizeRichHtml(html));
  }

  function parseTags(str) {
    var out = [];
    String(str || '').split(',').forEach(function (t) {
      t = t.trim().toLowerCase().slice(0, 40);
      if (t && out.indexOf(t) === -1) out.push(t);
    });
    return out.slice(0, MAX_TAGS);
  }

  function cleanAttachments(list) {
    return (Array.isArray(list) ? list : []).filter(function (a) {
      return a && typeof a === 'object' && typeof a.name === 'string' && a.name &&
        typeof a.size === 'number' && a.size > 0 && a.size <= MAX_ATTACHMENT_BYTES &&
        typeof a.dataUrl === 'string' && a.dataUrl.indexOf('data:') === 0;
    }).slice(0, MAX_ATTACHMENTS_PER_NOTE).map(function (a) {
      return { name: String(a.name).slice(0, 120), size: a.size, type: String(a.type || '').slice(0, 80), dataUrl: a.dataUrl };
    });
  }

  function validateAttachment(file) {
    if (!file || !file.name) return { ok: false, error: 'No file chosen.' };
    if (typeof file.size === 'number' && file.size > MAX_ATTACHMENT_BYTES) {
      return { ok: false, error: '"' + file.name + '" is over the 200 KB limit (' + Math.round(file.size / 1024) + ' KB) — it was not attached.' };
    }
    return { ok: true };
  }

  // Migrate one stored note (v1 or v2) to the v2 shape. Returns null
  // for anything without a usable title/body (never invents content).
  function migrateNote(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var title = String(raw.title == null ? '' : raw.title).slice(0, 120);
    var bodyText = String(raw.bodyText != null ? raw.bodyText : (raw.body || '')).slice(0, 50000);
    if (!title && !bodyText) return null;
    var created = String(raw.createdAt || raw.date || new Date().toISOString());
    var updated = String(raw.updatedAt || raw.createdAt || raw.date || created);
    var bodyHtml = raw.bodyHtml
      ? sanitizeRichHtml(String(raw.bodyHtml))
      : esc(bodyText).replace(/\n/g, '<br>');
    var history = (Array.isArray(raw.history) ? raw.history : []).filter(function (h) {
      return h && typeof h === 'object' && (h.bodyText || h.bodyHtml);
    }).slice(0, MAX_HISTORY).map(function (h) {
      return { title: String(h.title || '').slice(0, 120), bodyHtml: h.bodyHtml ? sanitizeRichHtml(String(h.bodyHtml)) : '', bodyText: String(h.bodyText || '').slice(0, 50000), at: String(h.at || '') };
    });
    return {
      id: String(raw.id || noteId()),
      title: title || 'Untitled note',
      body: bodyText,
      bodyText: bodyText,
      bodyHtml: bodyHtml,
      date: created,
      createdAt: created,
      updatedAt: updated,
      courseId: String(raw.courseId || ''),
      folderId: String(raw.folderId || ''),
      tags: parseTags((Array.isArray(raw.tags) ? raw.tags : []).join(',')),
      kind: KIND_LABELS[raw.kind] ? raw.kind : 'general',
      template: String(raw.template || ''),
      history: history,
      attachments: cleanAttachments(raw.attachments)
    };
  }

  function sanitiseNote(raw) { return migrateNote(raw); }

  // Build a new v2 note from editor fields (pure; does not touch state).
  function buildNote(fields) {
    fields = fields || {};
    var now = new Date().toISOString();
    var bodyHtml = sanitizeRichHtml(fields.bodyHtml || esc(fields.bodyText || '').replace(/\n/g, '<br>'));
    return {
      id: noteId(),
      title: String(fields.title || 'Untitled note').slice(0, 120),
      body: plainTextFromHtml(bodyHtml),
      bodyText: plainTextFromHtml(bodyHtml),
      bodyHtml: bodyHtml,
      date: now, createdAt: now, updatedAt: now,
      courseId: String(fields.courseId || ''),
      folderId: String(fields.folderId || ''),
      tags: parseTags(fields.tags || ''),
      kind: KIND_LABELS[fields.kind] ? fields.kind : 'general',
      template: String(fields.template || ''),
      history: [],
      attachments: cleanAttachments(fields.attachments || [])
    };
  }

  function applyTemplate(templateId) {
    var t = TEMPLATES[templateId];
    if (!t) return null;
    return { template: templateId, label: t.label, bodyHtml: t.bodyHtml, bodyText: plainTextFromHtml(t.bodyHtml) };
  }

  // Push the current version onto the history before overwriting it.
  // Returns the updated note; the previous values are never lost.
  function updateNote(note, patch) {
    if (!note) return null;
    note.history = note.history || [];
    note.history.unshift({ title: note.title, bodyHtml: note.bodyHtml || '', bodyText: note.bodyText || note.body || '', at: note.updatedAt || note.createdAt || '' });
    if (note.history.length > MAX_HISTORY) note.history.length = MAX_HISTORY;
    if (patch.title != null) note.title = String(patch.title).slice(0, 120) || note.title;
    if (patch.bodyHtml != null) {
      note.bodyHtml = sanitizeRichHtml(patch.bodyHtml);
      note.bodyText = plainTextFromHtml(note.bodyHtml);
      note.body = note.bodyText;
    }
    if (patch.courseId != null) note.courseId = String(patch.courseId);
    if (patch.folderId != null) note.folderId = String(patch.folderId);
    if (patch.tags != null) note.tags = parseTags(patch.tags);
    if (patch.kind != null && KIND_LABELS[patch.kind]) note.kind = patch.kind;
    if (patch.template != null) note.template = String(patch.template);
    if (patch.attachments != null) note.attachments = cleanAttachments(patch.attachments);
    note.updatedAt = new Date().toISOString();
    note.date = note.updatedAt;
    return note;
  }

  function restoreVersion(note, index) {
    var v = (note.history || [])[index];
    if (!note || !v) return null;
    note.history.unshift({ title: note.title, bodyHtml: note.bodyHtml || '', bodyText: note.bodyText || note.body || '', at: note.updatedAt || note.createdAt || '' });
    if (note.history.length > MAX_HISTORY) note.history.length = MAX_HISTORY;
    note.title = v.title || note.title;
    note.bodyHtml = v.bodyHtml || '';
    note.bodyText = v.bodyText || plainTextFromHtml(v.bodyHtml || '');
    note.body = note.bodyText;
    note.history.splice(index + 1, 1); // the restored version leaves history
    note.updatedAt = new Date().toISOString();
    note.date = note.updatedAt;
    return note;
  }

  function searchNotes(notes, query) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return (notes || []).slice();
    return (notes || []).filter(function (n) {
      var hay = ((n.title || '') + ' ' + (n.bodyText || n.body || '') + ' ' + (n.tags || []).join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  function filterNotes(notes, f) {
    f = f || {};
    var out = (notes || []).slice();
    if (f.courseId) out = out.filter(function (n) { return n.courseId === f.courseId; });
    // Folder filter composes with the course filter: '__none__' means
    // notes with no folder; a folder id means only that folder.
    if (f.folderId === '__none__') out = out.filter(function (n) { return !n.folderId; });
    else if (f.folderId) out = out.filter(function (n) { return n.folderId === f.folderId; });
    if (f.kind) out = out.filter(function (n) { return (n.kind || 'general') === f.kind; });
    if (f.tag) out = out.filter(function (n) { return (n.tags || []).indexOf(f.tag) !== -1; });
    if (f.query) out = searchNotes(out, f.query);
    return out;
  }

  function sortedNotes(notes) {
    return (notes || []).slice().sort(function (a, b) {
      var da = String(a.updatedAt || a.createdAt || a.date || ''), db = String(b.updatedAt || b.createdAt || b.date || '');
      return da < db ? 1 : da > db ? -1 : 0;
    });
  }

  function fmtStamp(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return esc(String(iso).slice(0, 10));
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function courseNameFor(note) {
    if (!note.courseId || !window.LaboraCourses || !window.LaboraCourses.get) return '';
    var c = window.LaboraCourses.get(note.courseId);
    return c ? window.LaboraCourses.displayName(c) : '';
  }

  function courseColorFor(note) {
    if (!note.courseId || !window.LaboraCourses || !window.LaboraCourses.get) return '';
    var c = window.LaboraCourses.get(note.courseId);
    return c ? c.color : '';
  }

  function kindBadge(note) {
    if (note.kind === 'simulated') return ' <span class="type-tag" style="background:#A28AFF;color:#0B141A;">Simulated</span>';
    if (note.kind === 'real') return ' <span class="type-tag" style="background:#46E8B1;color:#0B141A;">Real measurement</span>';
    return '';
  }

  // Print-friendly HTML for ONE entry (used for PDF export via the
  // browser's Print → Save as PDF). Attachments are listed by name
  // and size only — their data is not embedded in the printout.
  function printableEntryHtml(note) {
    var n = migrateNote(note) || note;
    var course = courseNameFor(n);
    var folder = null;
    try {
      if (n.folderId && window.Labora && window.Labora.state) folder = folderById(window.Labora.state.noteFolders, n.folderId);
    } catch (e) { folder = null; }
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(n.title || 'Notebook entry') + ' — Labora</title>' +
      '<style>body{font-family:Georgia,serif;color:#111;max-width:700px;margin:32px auto;padding:0 16px;line-height:1.5}' +
      'h1{font-size:22px;border-bottom:2px solid #46E8B1;padding-bottom:8px}' +
      '.meta{color:#555;font-size:13px;margin:8px 0 16px}' +
      '.nb-eq{font-family:monospace;background:#f0f0f0;padding:1px 4px;border-radius:4px}' +
      '.tag{display:inline-block;border:1px solid #999;border-radius:10px;padding:1px 8px;font-size:12px;margin-right:4px}' +
      '@media print{body{margin:0}}</style></head><body>' +
      '<h1>' + esc(n.title || 'Untitled note') + '</h1>' +
      '<p class="meta">Labora Notebook · ' + esc(KIND_LABELS[n.kind] || 'General note') +
      (course ? ' · Course: ' + esc(course) : '') +
      (folder ? ' · Folder: ' + esc(folder.name) : '') +
      '<br>Created: ' + esc(fmtStamp(n.createdAt)) + ' · Last edited: ' + esc(fmtStamp(n.updatedAt)) + '</p>' +
      ((n.tags || []).length ? '<p>' + n.tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</p>' : '') +
      '<div>' + renderNoteBody(n) + '</div>' +
      ((n.attachments || []).length ? '<h3>Attachments</h3><ul>' + n.attachments.map(function (a) { return '<li>' + esc(a.name) + ' (' + Math.round(a.size / 1024) + ' KB)</li>'; }).join('') + '</ul>' : '') +
      '<p class="meta">Exported from Labora. ' + esc(n.kind === 'simulated' ? 'This entry is labelled simulated — it comes from the Virtual Lab / Play Lab, not a physical lab.' : n.kind === 'real' ? 'This entry is labelled a real measurement — recorded from a physical lab.' : '') + '</p>' +
      '</body></html>';
  }

  function printEntry(note) {
    try {
      var w = window.open('', '_blank');
      if (!w || !w.document) { toast('Pop-up blocked — allow pop-ups for this site to export, or use Export all (JSON) below.'); return false; }
      w.document.write(printableEntryHtml(note));
      w.document.close();
      w.focus();
      setTimeout(function () { try { w.print(); } catch (e) { /* print cancelled */ } }, 100);
      return true;
    } catch (e) { toast('Could not open the print view.'); return false; }
  }

  function downloadJson(filename, text) {
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click();
      setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
      return true;
    } catch (e) { toast('Export failed in this browser.'); return false; }
  }

  function allTags(notes) {
    var seen = {};
    (notes || []).forEach(function (n) { (n.tags || []).forEach(function (t) { seen[t] = true; }); });
    return Object.keys(seen).sort();
  }

  function renderNotebook() {
    var host = $('notebook');
    if (!host) return;
    ensureArrays();
    // Migrate legacy entries in place (idempotent; preserves everything).
    state().notes = state().notes.map(migrateNote).filter(Boolean);
    var all = sortedNotes(state().notes);
    var folders = normaliseFolders(state().noteFolders);
    var counts = folderCounts(all, folders);
    var visible = filterNotes(all, { query: nbQuery, courseId: nbCourse, tag: nbTag, kind: nbKind, folderId: nbFolder });
    var tags = allTags(all);
    var editing = nbEditingId ? all.filter(function (n) { return n.id === nbEditingId; })[0] || null : null;
    var editAttachments = editing ? (editing.attachments || []).slice() : nbPendingAttachments;

    function noteCard(n) {
      var courseTag = '';
      var cname = courseNameFor(n), ccolor = courseColorFor(n);
      if (cname) courseTag = ' <span class="type-tag" style="background:' + esc(ccolor || '#A28AFF') + ';color:#0B141A;">' + esc(cname) + '</span>';
      var tagChips = (n.tags || []).map(function (t) { return '<button type="button" class="btn-small nb-tag" data-nb-tag="' + esc(t) + '">#' + esc(t) + '</button>'; }).join(' ');
      var folderTag = '';
      var noteFolder = folderById(folders, n.folderId);
      if (noteFolder) folderTag = ' <span class="type-tag" style="background:#30434C;">' + esc(noteFolder.name) + '</span>';
      var atts = (n.attachments || []).length
        ? '<p class="muted">Attachments: ' + n.attachments.map(function (a) { return '<a href="' + esc(a.dataUrl) + '" download="' + esc(a.name) + '">' + esc(a.name) + ' (' + Math.round(a.size / 1024) + ' KB)</a>'; }).join(', ') + '</p>' : '';
      var hist = '';
      if (nbHistoryId === n.id && (n.history || []).length) {
        hist = '<div class="nb-history"><h4>Revision history — ' + n.history.length + ' previous version' + (n.history.length === 1 ? '' : 's') + '</h4>' +
          '<p class="muted">Earlier versions are kept, never overwritten. Restoring one keeps the current version in history too.</p>' +
          '<ul>' + n.history.map(function (h, i) {
            return '<li><strong>' + esc(fmtStamp(h.at)) + '</strong> — ' + esc(h.title || '') + '<br><span class="muted">' + esc((h.bodyText || '').slice(0, 200)) + ((h.bodyText || '').length > 200 ? '…' : '') + '</span><br>' +
              '<button type="button" class="btn-small" data-restore-note="' + esc(n.id) + '" data-restore-idx="' + i + '">Restore this version</button></li>';
          }).join('') + '</ul></div>';
      } else if (nbHistoryId === n.id) {
        hist = '<p class="muted">No previous versions yet — edit this entry and the version before your edit will be kept here.</p>';
      }
      return '<li class="note-card"><div class="note-head"><strong>' + esc(n.title || 'Untitled note') + '</strong>' +
        '<span class="muted">Created ' + esc(fmtStamp(n.createdAt)) + ' · Edited ' + esc(fmtStamp(n.updatedAt)) + '</span>' + courseTag + folderTag + kindBadge(n) + '</div>' +
        '<div class="nb-body">' + renderNoteBody(n) + '</div>' +
        (tagChips ? '<p>' + tagChips + '</p>' : '') + atts + hist +
        '<div class="row">' +
        '<button type="button" class="btn-small" data-edit-note="' + esc(n.id) + '">' + (editing && editing.id === n.id ? 'Editing…' : 'Edit') + '</button> ' +
        '<button type="button" class="btn-small" data-history-note="' + esc(n.id) + '">History (' + (n.history || []).length + ')</button> ' +
        '<button type="button" class="btn-small" data-print-note="' + esc(n.id) + '">Export PDF / Print</button> ' +
        '<button type="button" class="btn-small btn-danger" data-delete-note="' + esc(n.id) + '">Delete</button></div></li>';
    }

    // Folder panel rows: filter, rename (inline) and delete (two-step
    // in-app confirm — deleting a folder moves its notes to No folder,
    // it never deletes the notes themselves).
    function folderRow(f) {
      var n = counts[f.id] || 0;
      var course = '';
      if (f.courseId && window.LaboraCourses && window.LaboraCourses.get) {
        var c = window.LaboraCourses.get(f.courseId);
        if (c) course = ' · ' + esc(window.LaboraCourses.displayName(c));
      }
      if (nbRenamingId === f.id) {
        return '<li class="nb-folder-row"><input type="text" id="nb-rename-input" maxlength="80" value="' + esc(f.name) + '" aria-label="Rename folder"> ' +
          '<button type="button" class="btn-small" data-nb-rename-save="' + esc(f.id) + '">Save</button> ' +
          '<button type="button" class="btn-small" data-nb-rename-cancel>Cancel</button></li>';
      }
      if (nbDeletingId === f.id) {
        return '<li class="nb-folder-row">Delete "' + esc(f.name) + '"? Its ' + n + ' note' + (n === 1 ? '' : 's') + ' move' + (n === 1 ? 's' : '') + ' to No folder — nothing is deleted. ' +
          '<button type="button" class="btn-small btn-danger" data-nb-delete-confirm="' + esc(f.id) + '">Delete folder</button> ' +
          '<button type="button" class="btn-small" data-nb-delete-cancel>Cancel</button></li>';
      }
      return '<li class="nb-folder-row"><button type="button" class="btn-small' + (nbFolder === f.id ? ' active' : '') + '" data-nb-folder="' + esc(f.id) + '">' + esc(f.name) + ' (' + n + ')' + course + '</button> ' +
        '<button type="button" class="btn-small" data-nb-rename="' + esc(f.id) + '">Rename</button> ' +
        '<button type="button" class="btn-small btn-danger" data-nb-delete="' + esc(f.id) + '">Delete</button></li>';
    }
    // A new folder created while a course filter is active defaults to
    // that course's name — the "course folder" from the spec.
    function defaultFolderName() {
      if (!nbCourse || !window.LaboraCourses || !window.LaboraCourses.get) return '';
      var c = window.LaboraCourses.get(nbCourse);
      return c ? window.LaboraCourses.displayName(c) : '';
    }

    host.innerHTML =
      '<h2>Notebook</h2>' +
      '<p class="muted">Notes you save here are kept in this browser' + (window.LaboraAuth && window.LaboraAuth.user ? ' and synced to your account' : ' — log in to sync them to your account') + '. Simulated observations and real measurements are labelled and kept separate.</p>' +
      '<div class="nb-toolbar">' +
        '<input type="search" id="nb-search" placeholder="Search notes, tags…" value="' + esc(nbQuery) + '" aria-label="Search notes">' +
        '<select id="nb-course-filter" aria-label="Filter by course"><option value="">All courses</option>' +
          (window.LaboraCourses && window.LaboraCourses.list ? window.LaboraCourses.list().map(function (c) { return '<option value="' + esc(c.id) + '"' + (nbCourse === c.id ? ' selected' : '') + '>' + esc(window.LaboraCourses.displayName(c)) + '</option>'; }).join('') : '') +
        '</select>' +
        '<select id="nb-kind-filter" aria-label="Filter by type"><option value="">All types</option>' +
          Object.keys(KIND_LABELS).map(function (k) { return '<option value="' + k + '"' + (nbKind === k ? ' selected' : '') + '>' + esc(KIND_LABELS[k]) + '</option>'; }).join('') +
        '</select>' +
        '<select id="nb-tag-filter" aria-label="Filter by tag"><option value="">All tags</option>' +
          tags.map(function (t) { return '<option value="' + esc(t) + '"' + (nbTag === t ? ' selected' : '') + '>#' + esc(t) + '</option>'; }).join('') +
        '</select>' +
        '<select id="nb-folder-filter" aria-label="Filter by folder"><option value="">All folders</option>' +
          '<option value="__none__"' + (nbFolder === '__none__' ? ' selected' : '') + '>No folder (' + counts.__none__ + ')</option>' +
          folders.map(function (f) { return '<option value="' + esc(f.id) + '"' + (nbFolder === f.id ? ' selected' : '') + '>' + esc(f.name) + ' (' + (counts[f.id] || 0) + ')</option>'; }).join('') +
        '</select>' +
        '<button type="button" class="btn-small" id="nb-export-all">Export all (JSON)</button>' +
      '</div>' +
      '<div class="nb-folders"><h3>Folders</h3>' +
      '<ul class="nb-folder-list">' +
        '<li><button type="button" class="btn-small' + (nbFolder === '' ? ' active' : '') + '" data-nb-folder="">All notes (' + all.length + ')</button></li>' +
        '<li><button type="button" class="btn-small' + (nbFolder === '__none__' ? ' active' : '') + '" data-nb-folder="__none__">No folder (' + counts.__none__ + ')</button></li>' +
        folders.map(folderRow).join('') +
      '</ul>' +
      '<form id="nb-folder-form" class="form-stack">' +
        '<label>New folder <input type="text" id="nb-new-folder-name" maxlength="80" placeholder="e.g. MBG*3350" value="' + esc(defaultFolderName()) + '"></label>' +
        '<label>Course (optional — names the folder after the course) <select id="nb-new-folder-course">' +
          (window.LaboraCourses && window.LaboraCourses.courseOptionsHtml ? window.LaboraCourses.courseOptionsHtml(nbCourse || '') : '<option value="">— No course —</option>') +
        '</select></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Create folder</button></div>' +
      '</form></div>' +
      '<p class="muted">' + visible.length + ' of ' + all.length + ' note' + (all.length === 1 ? '' : 's') + (nbQuery || nbCourse || nbTag || nbKind || nbFolder ? ' matching the filters' : '') + '.</p>' +
      (visible.length
        ? '<ul class="note-list">' + visible.map(noteCard).join('') + '</ul>'
        : (all.length
          ? '<p class="muted">No notes match these filters — clear the search or filters above.</p>'
          : '<p class="muted">No notes yet. Lab results and experiment notes you save will appear here.</p>')) +
      '<h3>' + (editing ? 'Edit note' : 'Add a note') + '</h3>' +
      '<p class="muted">Templates prefill a structure — pick one, then write in your own words. Use the Equation button to write a formula as $…$ text; it is shown as styled text, not typeset maths.</p>' +
      '<div class="row" style="margin-bottom:8px">' + Object.keys(TEMPLATES).map(function (tid) {
        return '<button type="button" class="btn-small' + (editing && editing.template === tid ? ' active' : '') + '" data-nb-template="' + tid + '">' + esc(TEMPLATES[tid].label) + '</button>';
      }).join(' ') + '</div>' +
      '<form id="note-form" class="form-stack">' +
        '<label>Title <input type="text" name="title" required maxlength="120" placeholder="e.g. qPCR run — MBG*3350" value="' + esc(editing ? editing.title : '') + '"></label>' +
        '<label>Course (optional) <select name="courseId">' +
          (window.LaboraCourses && window.LaboraCourses.courseOptionsHtml ? window.LaboraCourses.courseOptionsHtml(editing ? (editing.courseId || '') : '') : '<option value="">— No course —</option>') +
        '</select></label>' +
        '<label>Folder (optional) <select name="folderId">' +
          '<option value="">— No folder —</option>' +
          folders.map(function (f) {
            var sel = editing ? editing.folderId === f.id : nbFolder === f.id;
            return '<option value="' + esc(f.id) + '"' + (sel ? ' selected' : '') + '>' + esc(f.name) + '</option>';
          }).join('') +
        '</select></label>' +
        '<label>Type <select name="kind">' +
          Object.keys(KIND_LABELS).map(function (k) { return '<option value="' + k + '"' + ((editing ? editing.kind : 'general') === k ? ' selected' : '') + '>' + esc(KIND_LABELS[k]) + '</option>'; }).join('') +
        '</select> <span class="muted">Simulated = Virtual Lab / Play Lab. Real = measured in the physical lab. Never label a simulated result as real.</span></label>' +
        '<label>Tags (comma-separated, optional) <input type="text" name="tags" maxlength="300" placeholder="e.g. qpcr, mbg3350, revision" value="' + esc(editing ? (editing.tags || []).join(', ') : '') + '"></label>' +
        '<label>Note</label>' +
        '<div class="nb-editor-bar">' +
          '<button type="button" class="btn-small" data-nb-fmt="bold"><strong>B</strong></button> ' +
          '<button type="button" class="btn-small" data-nb-fmt="italic"><em>I</em></button> ' +
          '<button type="button" class="btn-small" data-nb-fmt="list">• List</button> ' +
          '<button type="button" class="btn-small" data-nb-fmt="equation">Equation $…$</button>' +
        '</div>' +
        '<div id="note-editor" class="nb-editor" contenteditable="true" aria-label="Note text">' + (editing ? renderNoteBody(editing) : '') + '</div>' +
        '<label>Attachments (optional, max 5 files, 200 KB each) <input type="file" id="nb-attach" multiple></label>' +
        (editAttachments.length ? '<p class="muted">Attached: ' + editAttachments.map(function (a, i) { return esc(a.name) + ' (' + Math.round(a.size / 1024) + ' KB) <button type="button" class="btn-small" data-nb-del-attach="' + i + '">Remove</button>'; }).join(', ') + '</p>' : '') +
        '<input type="hidden" name="template" value="' + esc(editing ? (editing.template || '') : '') + '">' +
        '<div class="form-actions"><button type="submit" class="btn-primary">' + (editing ? 'Save changes (previous version kept)' : 'Save note') + '</button>' +
        (editing ? ' <button type="button" class="btn-small" data-nb-cancel-edit>Cancel</button>' : '') + '</div>' +
      '</form>';

    // --- toolbar bindings ---
    var searchInput = $('nb-search');
    if (searchInput) searchInput.addEventListener('input', function () { nbQuery = searchInput.value; renderNotebook(); var s2 = $('nb-search'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } });
    var cf = $('nb-course-filter');
    if (cf) cf.addEventListener('change', function () { nbCourse = cf.value; renderNotebook(); });
    var kf = $('nb-kind-filter');
    if (kf) kf.addEventListener('change', function () { nbKind = kf.value; renderNotebook(); });
    var tf = $('nb-tag-filter');
    if (tf) tf.addEventListener('change', function () { nbTag = tf.value; renderNotebook(); });
    var ff = $('nb-folder-filter');
    if (ff) ff.addEventListener('change', function () { nbFolder = ff.value; renderNotebook(); });
    host.querySelectorAll('[data-nb-folder]').forEach(function (b) {
      b.addEventListener('click', function () { nbFolder = b.getAttribute('data-nb-folder'); renderNotebook(); });
    });
    // Folder create / rename / delete — all in-app, no native dialogs.
    var folderForm = $('nb-folder-form');
    if (folderForm) folderForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var nameInput = $('nb-new-folder-name');
      var courseSel = $('nb-new-folder-course');
      var name = nameInput ? nameInput.value : '';
      var courseId = courseSel ? courseSel.value : '';
      if (!name.trim() && courseId && window.LaboraCourses && window.LaboraCourses.get) {
        var cc = window.LaboraCourses.get(courseId);
        if (cc) name = window.LaboraCourses.displayName(cc);
      }
      var res = createFolder(state().noteFolders, name, courseId);
      if (!res.ok) { toast(res.error); return; }
      state().noteFolders = res.folders;
      save(); render(); toast('Folder "' + res.folder.name + '" created.');
    });
    var newFolderCourse = $('nb-new-folder-course');
    if (newFolderCourse) newFolderCourse.addEventListener('change', function () {
      var nameInput = $('nb-new-folder-name');
      if (nameInput && !nameInput.value.trim() && newFolderCourse.value && window.LaboraCourses && window.LaboraCourses.get) {
        var c = window.LaboraCourses.get(newFolderCourse.value);
        if (c) nameInput.value = window.LaboraCourses.displayName(c);
      }
    });
    host.querySelectorAll('[data-nb-rename]').forEach(function (b) {
      b.addEventListener('click', function () {
        nbRenamingId = b.getAttribute('data-nb-rename'); nbDeletingId = null; renderNotebook();
        var inp = $('nb-rename-input'); if (inp) { inp.focus(); inp.select(); }
      });
    });
    host.querySelectorAll('[data-nb-rename-save]').forEach(function (b) {
      b.addEventListener('click', function () {
        var inp = $('nb-rename-input');
        var res = renameFolder(state().noteFolders, b.getAttribute('data-nb-rename-save'), inp ? inp.value : '');
        if (!res.ok) { toast(res.error); return; }
        state().noteFolders = res.folders; nbRenamingId = null; save(); render(); toast('Folder renamed.');
      });
    });
    host.querySelectorAll('[data-nb-rename-cancel]').forEach(function (b) {
      b.addEventListener('click', function () { nbRenamingId = null; renderNotebook(); });
    });
    host.querySelectorAll('[data-nb-delete]').forEach(function (b) {
      b.addEventListener('click', function () { nbDeletingId = b.getAttribute('data-nb-delete'); nbRenamingId = null; renderNotebook(); });
    });
    host.querySelectorAll('[data-nb-delete-confirm]').forEach(function (b) {
      b.addEventListener('click', function () {
        var res = deleteFolder(state().noteFolders, state().notes, b.getAttribute('data-nb-delete-confirm'));
        state().noteFolders = res.folders; state().notes = res.notes;
        if (nbFolder && nbFolder !== '__none__' && !folderById(state().noteFolders, nbFolder)) nbFolder = '';
        nbDeletingId = null; save(); render();
        toast('Folder deleted — ' + res.moved + ' note' + (res.moved === 1 ? '' : 's') + ' moved to No folder.');
      });
    });
    host.querySelectorAll('[data-nb-delete-cancel]').forEach(function (b) {
      b.addEventListener('click', function () { nbDeletingId = null; renderNotebook(); });
    });
    var expAll = $('nb-export-all');
    if (expAll) expAll.addEventListener('click', function () {
      if (downloadJson('labora-notebook.json', JSON.stringify(all, null, 2))) toast('Notebook exported as JSON.');
    });
    host.querySelectorAll('[data-nb-tag]').forEach(function (b) {
      b.addEventListener('click', function () { nbTag = b.getAttribute('data-nb-tag'); renderNotebook(); });
    });

    // --- card actions ---
    host.querySelectorAll('[data-delete-note]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-delete-note');
        state().notes = state().notes.filter(function (n) { return n.id !== id; });
        if (nbEditingId === id) { nbEditingId = null; nbPendingAttachments = []; }
        save(); render(); toast('Note deleted.');
      });
    });
    host.querySelectorAll('[data-edit-note]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        nbEditingId = btn.getAttribute('data-edit-note');
        nbHistoryId = null;
        var n = all.filter(function (x) { return x.id === nbEditingId; })[0];
        nbPendingAttachments = n ? (n.attachments || []).slice() : [];
        renderNotebook();
        var ed = $('note-editor'); if (ed) ed.focus();
      });
    });
    host.querySelectorAll('[data-history-note]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-history-note');
        nbHistoryId = nbHistoryId === id ? null : id;
        renderNotebook();
      });
    });
    host.querySelectorAll('[data-restore-note]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-restore-note');
        var idx = +btn.getAttribute('data-restore-idx');
        var n = state().notes.filter(function (x) { return x.id === id; })[0];
        if (n && restoreVersion(n, idx)) { save(); render(); toast('Previous version restored — the version before it is kept in history.'); }
      });
    });
    host.querySelectorAll('[data-print-note]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-print-note');
        var n = all.filter(function (x) { return x.id === id; })[0];
        if (n) printEntry(n);
      });
    });

    // --- editor: templates, formatting, attachments ---
    host.querySelectorAll('[data-nb-template]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = applyTemplate(b.getAttribute('data-nb-template'));
        if (!t) return;
        var ed = $('note-editor');
        if (ed) ed.innerHTML = sanitizeRichHtml(t.bodyHtml);
        var hidden = host.querySelector('#note-form input[name="template"]');
        if (hidden) hidden.value = t.template;
        if (editing) editing.template = t.template;
        toast(t.label + ' template loaded — fill in your own words.');
      });
    });
    host.querySelectorAll('[data-nb-fmt]').forEach(function (b) {
      b.addEventListener('click', function () {
        var ed = $('note-editor'); if (!ed) return;
        ed.focus();
        var fmt = b.getAttribute('data-nb-fmt');
        try {
          if (fmt === 'bold') document.execCommand('bold');
          else if (fmt === 'italic') document.execCommand('italic');
          else if (fmt === 'list') document.execCommand('insertUnorderedList');
          else if (fmt === 'equation') {
            if (!document.execCommand('insertText', false, '$ $')) ed.innerHTML += ' $ $';
          }
        } catch (e) { if (fmt === 'equation') ed.innerHTML += ' $ $'; }
      });
    });
    var attachInput = $('nb-attach');
    if (attachInput) attachInput.addEventListener('change', function () {
      var files = Array.prototype.slice.call(attachInput.files || []);
      var added = 0;
      var pending = files.length;
      if (!pending) return;
      files.forEach(function (file) {
        var check = validateAttachment(file);
        if (!check.ok) { toast(check.error); if (--pending === 0) renderNotebook(); return; }
        if (editAttachments.length + added >= MAX_ATTACHMENTS_PER_NOTE) { toast('At most ' + MAX_ATTACHMENTS_PER_NOTE + ' attachments per entry.'); if (--pending === 0) renderNotebook(); return; }
        if (typeof FileReader === 'undefined') { toast('Attachments are not supported in this browser.'); if (--pending === 0) renderNotebook(); return; }
        var reader = new FileReader();
        reader.onload = function () {
          editAttachments.push({ name: file.name, size: file.size, type: file.type || '', dataUrl: String(reader.result || '') });
          added++;
          if (editing) { editing.attachments = editAttachments.slice(); }
          else nbPendingAttachments = editAttachments.slice();
          if (--pending === 0) renderNotebook();
        };
        reader.onerror = function () { toast('Could not read "' + file.name + '".'); if (--pending === 0) renderNotebook(); };
        reader.readAsDataURL(file);
      });
    });
    host.querySelectorAll('[data-nb-del-attach]').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = +b.getAttribute('data-nb-del-attach');
        editAttachments.splice(i, 1);
        if (editing) editing.attachments = editAttachments.slice();
        else nbPendingAttachments = editAttachments.slice();
        renderNotebook();
      });
    });
    var cancelBtn = host.querySelector('[data-nb-cancel-edit]');
    if (cancelBtn) cancelBtn.addEventListener('click', function () { nbEditingId = null; nbPendingAttachments = []; renderNotebook(); });

    var form = $('note-form');
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var fd = new FormData(form);
      var title = String(fd.get('title') || '').trim();
      var noteCourseId = String(fd.get('courseId') || '').trim();
      var noteFolderId = String(fd.get('folderId') || '').trim();
      if (noteFolderId && !folderById(folders, noteFolderId)) noteFolderId = ''; // folder was deleted elsewhere
      var kind = String(fd.get('kind') || 'general');
      var tagsRaw = String(fd.get('tags') || '');
      var template = String(fd.get('template') || '');
      var ed = $('note-editor');
      var bodyHtml = ed ? ed.innerHTML : '';
      var bodyText = plainTextFromHtml(sanitizeRichHtml(bodyHtml));
      if (!title || !bodyText) { toast('Title and note text are required.'); return; }
      if (editing) {
        updateNote(editing, { title: title, bodyHtml: bodyHtml, courseId: noteCourseId, folderId: noteFolderId, tags: tagsRaw, kind: kind, template: template, attachments: editAttachments });
        nbEditingId = null; nbPendingAttachments = [];
        save(); render(); toast('Note updated — previous version kept in history.');
      } else {
        var note = buildNote({ title: title, bodyHtml: bodyHtml, courseId: noteCourseId, folderId: noteFolderId, tags: tagsRaw, kind: kind, template: template, attachments: nbPendingAttachments });
        state().notes.unshift(note);
        nbPendingAttachments = [];
        save(); render(); toast('Note saved.');
      }
    });
  }


  /* ---------- Projects ---------- */

  function renderProjects() {
    var host = $('projects');
    if (!host) return;
    ensureArrays();
    var projects = state().projects;

    host.innerHTML =
      '<h2>Projects</h2>' +
      (projects.length
        ? '<ul class="project-list">' + projects.map(function (p) {
            return '<li class="project-card"><strong>' + esc(p.title || 'Untitled project') + '</strong>' +
              (p.date ? ' <span class="muted">' + esc(p.date) + '</span>' : '') +
              (p.description ? '<p>' + esc(p.description).replace(/\n/g, '<br>') + '</p>' : '') +
              '<button type="button" class="btn-small btn-danger" data-delete-project="' + esc(p.id) + '">Delete</button></li>';
          }).join('') + '</ul>'
        : '<p class="muted">No projects yet. Add a lab project, assignment, or experiment you are working on.</p>') +
      '<h3>Add a project</h3>' +
      '<form id="project-form" class="form-stack">' +
        '<label>Title <input type="text" name="title" required maxlength="120" placeholder="e.g. Tiny Earth soil isolate screen"></label>' +
        '<label>Description <textarea name="description" rows="3" placeholder="What is it about? What is the goal?"></textarea></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Add project</button></div>' +
      '</form>';

    host.querySelectorAll('[data-delete-project]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-delete-project');
        state().projects = state().projects.filter(function (p) { return p.id !== id; });
        save(); render(); toast('Project deleted.');
      });
    });

    var form = $('project-form');
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var fd = new FormData(form);
      var title = String(fd.get('title') || '').trim();
      if (!title) { toast('A project title is required.'); return; }
      state().projects.push({
        id: newId(),
        title: title,
        description: String(fd.get('description') || '').trim(),
        date: new Date().toISOString().slice(0, 10)
      });
      save(); render(); toast('Project added.');
    });
  }

  /* ---------- Profile ---------- */

  function renderProfile() {
    var host = $('profile');
    if (!host) return;
    ensureArrays();
    var p = state().profile || {};

    host.innerHTML =
      '<h2>Profile</h2>' +
      '<p class="muted">Saved in this browser' + (window.LaboraAuth && window.LaboraAuth.user ? ' and synced to your account' : ' — log in to sync it to your account') + '.</p>' +
      '<form id="profile-form" class="form-stack">' +
        '<label>Name <input type="text" name="name" maxlength="120" placeholder="Your name" value="' + esc(p.name || '') + '"></label>' +
        '<label>Program <input type="text" name="program" maxlength="120" placeholder="e.g. Honours Molecular Biology &amp; Genetics" value="' + esc(p.program || '') + '"></label>' +
        '<label>University <input type="text" name="university" maxlength="120" placeholder="e.g. University of Guelph" value="' + esc(p.university || '') + '"></label>' +
        '<label>Interests <textarea name="interests" rows="3" placeholder="e.g. qPCR, CRISPR, microbiology…">' + esc(p.interests || '') + '</textarea></label>' +
        '<label>Real physical lab experience (self-reported) <textarea name="realLabExperience" rows="3" placeholder="What you have actually done in a real lab, in your own words — e.g. course labs completed, techniques used for real, research or volunteer lab work. Labora does not verify this; it is shown as self-reported, separate from your virtual Labora activity.">' + esc(p.realLabExperience || '') + '</textarea></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Save profile</button></div>' +
      '</form>' +
      ((p.name || p.program || p.university || p.interests)
        ? '<div class="profile-saved"><h3>Saved profile</h3>' +
          (p.name ? '<p><strong>Name:</strong> ' + esc(p.name) + '</p>' : '') +
          (p.program ? '<p><strong>Program:</strong> ' + esc(p.program) + '</p>' : '') +
          (p.university ? '<p><strong>University:</strong> ' + esc(p.university) + '</p>' : '') +
          (p.interests ? '<p><strong>Interests:</strong> ' + esc(p.interests) + '</p>' : '') +
          '</div>'
        : '<p class="muted">No profile saved yet.</p>')
      + '<div id="skill-profile"></div>';

    var form = $('profile-form');
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var fd = new FormData(form);
      state().profile = {
        name: String(fd.get('name') || '').trim(),
        program: String(fd.get('program') || '').trim(),
        university: String(fd.get('university') || '').trim(),
        interests: String(fd.get('interests') || '').trim(),
        realLabExperience: String(fd.get('realLabExperience') || '').trim()
      };
      save(); render(); toast('Profile saved.');
    });

    // Skill profile (Phase 4, part 5): rendered by skills.js when it
    // loaded; the profile form above still works without it.
    var skillHost = $('skill-profile');
    if (skillHost) {
      if (window.LaboraSkills && typeof window.LaboraSkills.renderInto === 'function') window.LaboraSkills.renderInto(skillHost);
      else skillHost.innerHTML = '<p class="muted">Skill profile did not load (skills.js). Your profile above still saved — reload the page to try again.</p>';
    }
  }

  /* ---------- master render ---------- */

  function render() {
    ensureArrays();
    renderCalendar();
    renderNotebook();
    renderProjects();
    renderProfile();
    renderHome();
  }

  window.LaboraWork = {
    render: render,
    // Calendar (Phase 3): link resolution + ICS export, pure, for tests.
    resolveEventLink: resolveEventLink, openLinkedEvent: openLinkedEvent,
    normaliseEvent: normaliseEvent, buildICS: buildICS, icsEscape: icsEscape,
    TYPE_LABELS: TYPE_LABELS, TYPE_COLORS: TYPE_COLORS,
    // Notebook 2.0 pure model, exported for tests.
    migrateNote: migrateNote, sanitiseNote: sanitiseNote, buildNote: buildNote,
    updateNote: updateNote, restoreVersion: restoreVersion,
    searchNotes: searchNotes, filterNotes: filterNotes, sortedNotes: sortedNotes,
    parseTags: parseTags, applyTemplate: applyTemplate,
    sanitizeRichHtml: sanitizeRichHtml, renderEquations: renderEquations,
    renderNoteBody: renderNoteBody, plainTextFromHtml: plainTextFromHtml,
    validateAttachment: validateAttachment, cleanAttachments: cleanAttachments,
    printableEntryHtml: printableEntryHtml, printEntry: printEntry,
    // Notebook folders (pure model), exported for tests.
    createFolder: createFolder, renameFolder: renameFolder, deleteFolder: deleteFolder,
    folderCounts: folderCounts, normaliseFolder: normaliseFolder,
    normaliseFolders: normaliseFolders, folderById: folderById,
    KIND_LABELS: KIND_LABELS, TEMPLATES: TEMPLATES,
    MAX_ATTACHMENT_BYTES: MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_NOTE: MAX_ATTACHMENTS_PER_NOTE
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.LaboraWork;
  window.Labora.renderCalendar = renderCalendar;
})();
