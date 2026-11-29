/* Labora — "My work" modules: Calendar, Notebook, Projects, Profile.
   Vanilla JS, no Lab AI, no fake data. All data lives in Labora.state
   (persisted to the visitor's own browser localStorage by Labora.save()).
   Exposes window.LaboraWork = { render } and Labora.renderCalendar.
*/
(function () {
  'use strict';

  var TYPE_COLORS = {
    lab: '#46E8B1',        // mint
    lecture: '#A28AFF',    // violet
    deadline: '#F3B96B',   // gold
    experiment: '#7ED957'  // green-ish
  };
  var TYPE_LABELS = { lab: 'Lab', lecture: 'Lecture', deadline: 'Deadline', experiment: 'Experiment' };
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
    if (!Array.isArray(s.notes)) s.notes = [];
    if (!Array.isArray(s.projects)) s.projects = [];
    if (!s.profile || typeof s.profile !== 'object') s.profile = {};
    if (!s.profile) s.profile = {};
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
    return '<li class="session-row" style="border-left: 4px solid ' + typeColor(e.type) + ';">' +
      '<div class="session-main"><strong>' + esc(e.title) + '</strong>' +
      '<span class="muted"> ' + fmtDate(e.date) +
      (e.time ? ' at ' + fmtTime(e.time) : '') +
      (e.course ? ' · ' + esc(e.course) : '') + '</span> ' +
      '<span class="type-tag" style="background:' + typeColor(e.type) + ';">' + esc(typeLabel(e.type)) + '</span></div>' +
      '<div class="session-actions">' +
      '<button type="button" class="btn-small" data-edit-event="' + esc(e.id) + '">Edit</button> ' +
      '<button type="button" class="btn-small btn-danger" data-delete-event="' + esc(e.id) + '">Delete</button>' +
      '</div></li>';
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
      '<h3>' + (editing ? 'Edit session' : 'Add a session') + '</h3>' +
      '<form id="event-form" class="form-stack">' +
        '<label>Title <input type="text" name="title" required maxlength="120" placeholder="e.g. MBG*3350 lab — qPCR" value="' + esc(editing ? editing.title : '') + '"></label>' +
        '<label>Course <select name="courseId">' + courseOptions + '</select></label>' +
        '<label>Type <select name="type">' +
          Object.keys(TYPE_LABELS).map(function (t) {
            return '<option value="' + t + '"' + ((editing ? editing.type : 'lab') === t ? ' selected' : '') + '>' + esc(typeLabel(t)) + '</option>';
          }).join('') +
        '</select></label>' +
        '<label>Date <input type="date" name="date" required value="' + esc(editing ? editing.date : '') + '"></label>' +
        '<label>Time <input type="time" name="time" value="' + esc(editing ? (editing.time || '') : '') + '"></label>' +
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
    var cancelBtn = host.querySelector('[data-cancel-edit]');
    if (cancelBtn) cancelBtn.addEventListener('click', function () {
      editingEventId = null; render();
    });
    host.querySelectorAll('.cal-cell[data-date]').forEach(function (cell) {
      cell.addEventListener('click', function (ev) {
        if (ev.target.closest('[data-edit-event],[data-delete-event]')) return;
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
        time: String(fd.get('time') || '').trim()
      };
      if (editing) {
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

  /* ---------- Notebook ---------- */

  function renderNotebook() {
    var host = $('notebook');
    if (!host) return;
    ensureArrays();
    var notes = state().notes.slice().sort(function (a, b) {
      var da = String(a.date || ''), db = String(b.date || '');
      return da < db ? 1 : da > db ? -1 : 0;
    });
    function fmtNoteDate(d) {
      if (!d) return '';
      var dt = new Date(d);
      return isNaN(dt.getTime()) ? esc(d) : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }

    host.innerHTML =
      '<h2>Notebook</h2>' +
      '<p class="muted">Notes you save here are kept in this browser' + (window.LaboraAuth && window.LaboraAuth.user ? ' and synced to your account' : ' — log in to sync them to your account') + '.</p>' +
      (notes.length
        ? '<ul class="note-list">' + notes.map(function (n, i) {
            var courseTag = '';
            if (n.courseId && window.LaboraCourses && window.LaboraCourses.get) {
              var nc = window.LaboraCourses.get(n.courseId);
              if (nc) courseTag = ' <span class="type-tag" style="background:' + nc.color + ';color:#0B141A;">' + esc(window.LaboraCourses.displayName(nc)) + '</span>';
            }
            return '<li class="note-card"><div class="note-head"><strong>' + esc(n.title || 'Untitled note') + '</strong>' +
              '<span class="muted"> ' + fmtNoteDate(n.date || '') + '</span>' + courseTag + '</div>' +
              '<p>' + esc(n.body || '').replace(/\n/g, '<br>') + '</p>' +
              '<button type="button" class="btn-small btn-danger" data-delete-note="' + i + '">Delete</button></li>';
          }).join('') + '</ul>'
        : '<p class="muted">No notes yet. Lab results and experiment notes you save will appear here.</p>') +
      '<h3>Add a note</h3>' +
      '<form id="note-form" class="form-stack">' +
        '<label>Title <input type="text" name="title" required maxlength="120" placeholder="e.g. qPCR run — MBG*3350"></label>' +
        '<label>Course (optional) <select name="courseId">' +
          (window.LaboraCourses && window.LaboraCourses.courseOptionsHtml ? window.LaboraCourses.courseOptionsHtml('') : '<option value="">— No course —</option>') +
        '</select></label>' +
        '<label>Note <textarea name="body" rows="4" required placeholder="Write what you did, what you observed, and what it means…"></textarea></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Save note</button></div>' +
      '</form>';

    host.querySelectorAll('[data-delete-note]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = +btn.getAttribute('data-delete-note');
        var note = notes[idx];
        if (!note) return;
        var at = state().notes.indexOf(note);
        if (at > -1) state().notes.splice(at, 1);
        save(); render(); toast('Note deleted.');
      });
    });

    var form = $('note-form');
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var fd = new FormData(form);
      var title = String(fd.get('title') || '').trim();
      var body = String(fd.get('body') || '').trim();
      var noteCourseId = String(fd.get('courseId') || '').trim();
      if (!title || !body) { toast('Title and note text are required.'); return; }
      if (window.Labora.saveNote) window.Labora.saveNote(title, body, noteCourseId || undefined);
      else { state().notes.push({ title: title, body: body, date: new Date().toISOString().slice(0, 10), courseId: noteCourseId || undefined }); save(); }
      render(); toast('Note saved.');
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
        '<div class="form-actions"><button type="submit" class="btn-primary">Save profile</button></div>' +
      '</form>' +
      ((p.name || p.program || p.university || p.interests)
        ? '<div class="profile-saved"><h3>Saved profile</h3>' +
          (p.name ? '<p><strong>Name:</strong> ' + esc(p.name) + '</p>' : '') +
          (p.program ? '<p><strong>Program:</strong> ' + esc(p.program) + '</p>' : '') +
          (p.university ? '<p><strong>University:</strong> ' + esc(p.university) + '</p>' : '') +
          (p.interests ? '<p><strong>Interests:</strong> ' + esc(p.interests) + '</p>' : '') +
          '</div>'
        : '<p class="muted">No profile saved yet.</p>');

    var form = $('profile-form');
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var fd = new FormData(form);
      state().profile = {
        name: String(fd.get('name') || '').trim(),
        program: String(fd.get('program') || '').trim(),
        university: String(fd.get('university') || '').trim(),
        interests: String(fd.get('interests') || '').trim()
      };
      save(); render(); toast('Profile saved.');
    });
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

  window.LaboraWork = { render: render };
  window.Labora.renderCalendar = renderCalendar;
})();
