/* ProposalPilot UI — hash-routed single-page app.
   All "smart" features call PPLogic (logic.js): local templates, keyword
   matching and calculations. No external APIs are contacted. */
(function () {
  'use strict';
  var L = window.PPLogic;
  var esc = L.escapeHtml;
  var STORAGE_KEY = 'proposalpilot-v1';
  var today = L.todayDhaka();
  var state = load();
  var studioState = { variant: 0, parsed: null, tool: 'section' };
  var oppFilters = { q: '', status: '', sector: '', sort: 'deadline', missingOnly: false, activeOnly: false };
  var docFilters = { q: '', category: '', status: '', expiringOnly: false };

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (!L.validateImport(parsed).length) return parsed;
      }
    } catch (e) { /* fall through to seed */ }
    var seeded = L.seedDemo(today);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded)); } catch (e) {}
    return seeded;
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch (e) { toast('Could not save to browser storage: ' + e.message); }
  }
  function uid(prefix) {
    return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function nextOppId() {
    var max = 2000;
    state.opportunities.forEach(function (o) {
      var m = /^O-(\d+)$/.exec(o.id); if (m) max = Math.max(max, +m[1]);
    });
    return 'O-' + (max + 1);
  }
  function oppById(id) { return state.opportunities.filter(function (o) { return o.id === id; })[0]; }
  function memberName(id) {
    var m = state.team.filter(function (x) { return x.id === id; })[0];
    return m ? m.name : 'Unassigned';
  }
  function docName(id) {
    var d = state.documents.filter(function (x) { return x.id === id; })[0];
    return d ? d.name : '';
  }
  function sectionTitle(id) {
    var s = state.sections.filter(function (x) { return x.id === id; })[0];
    return s ? s.title : '';
  }
  function money(n) { return L.formatMoney(n, state.settings.currency || '$'); }
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.remove('show'); }, 3400);
  }
  function copyText(text, label) {
    function done() { toast((label || 'Text') + ' copied. Paste it wherever you need — nothing was sent automatically.'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }
  function download(filename, content, type) {
    var blob = new Blob([content], { type: type || 'text/plain' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
  }

  /* ---------- shared fragments ---------- */
  function statusPill(s) { return '<span class="pill pill-' + esc(s.replace(/\s+/g, '')) + '">' + esc(s) + '</span>'; }
  function deadlineBadge(iso) {
    if (!iso) return '<span class="deadline-badge">No deadline</span>';
    var d = L.daysBetween(today, iso);
    var warn = Number(state.settings.warningDays) || 14;
    var cls = d < 0 ? 'overdue' : d <= warn ? 'soon' : '';
    return '<span class="deadline-badge ' + cls + '">' + esc(L.deadlineLabel(iso, today)) + '</span>';
  }
  function readinessBar(pct) {
    var cls = pct < 50 ? 'low' : pct < 85 ? 'mid' : 'high';
    return '<div class="bar ' + cls + '" role="progressbar" aria-valuenow="' + pct +
      '" aria-valuemin="0" aria-valuemax="100" aria-label="Readiness ' + pct + '%">' +
      '<div style="width:' + pct + '%"></div></div>';
  }
  function oppCard(o) {
    var r = L.readinessFor(state, o.id);
    return '<article class="card opp-card">' +
      '<div class="row-between"><h3>' + esc(o.title) + '</h3>' + statusPill(o.status) + '</div>' +
      '<p class="muted small" style="margin:4px 0">' + esc(o.id) + ' · ' + esc(o.donor) + ' · ' + esc(o.sector) + '</p>' +
      '<div class="opp-meta"><span class="opp-value">' + money(o.value) + '</span>' + deadlineBadge(o.deadline) + '</div>' +
      readinessBar(r.pct) +
      '<div class="row-between small"><span><strong>' + r.pct + '% ready</strong> <span class="muted">(' +
        r.met + ' Met · ' + r.partial + ' Partial · ' + r.missing + ' Missing)</span></span>' +
      (r.missing ? '<span class="pill pill-Missing">' + r.missing + ' missing</span>' : '') + '</div>' +
      '<p style="margin:13px 0 0"><a class="btn btn-primary btn-sm" href="#/opportunity/' + encodeURIComponent(o.id) + '">Open</a></p>' +
      '</article>';
  }
  function options(list, selected, allLabel) {
    var h = allLabel ? '<option value="">' + esc(allLabel) + '</option>' : '';
    return h + list.map(function (v) {
      return '<option value="' + esc(v) + '"' + (v === selected ? ' selected' : '') + '>' + esc(v) + '</option>';
    }).join('');
  }
  function memberOptions(selected, allLabel) {
    var h = allLabel ? '<option value="">' + esc(allLabel) + '</option>' : '';
    return h + state.team.map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (m.id === selected ? ' selected' : '') + '>' +
        esc(m.name) + ' (' + esc(m.role) + ')</option>';
    }).join('');
  }
  function oppOptions(selected) {
    return state.opportunities.map(function (o) {
      return '<option value="' + esc(o.id) + '"' + (o.id === selected ? ' selected' : '') + '>' +
        esc(o.id + ' — ' + o.title) + '</option>';
    }).join('');
  }
  function tasks() {
    var list = [];
    state.sections.forEach(function (s) {
      if (s.status !== 'Completed' && s.dueDate) {
        var o = oppById(s.oppId);
        list.push({ kind: 'section', id: s.id, label: s.title + ' section', opp: o,
          ownerId: s.ownerId, dueDate: s.dueDate, status: s.status });
      }
    });
    state.requirements.forEach(function (r) {
      if (r.status !== 'Met' && r.dueDate) {
        list.push({ kind: 'requirement', id: r.id, label: r.text, opp: oppById(r.oppId),
          ownerId: r.ownerId, dueDate: r.dueDate, status: r.status });
      }
    });
    return list.sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; });
  }

  /* ---------- modal ---------- */
  function openModal(title, bodyHtml, onSubmit, submitLabel) {
    var root = document.getElementById('modalRoot');
    root.innerHTML = '<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<h2>' + esc(title) + '</h2><div class="form-error" id="modalError"></div>' +
      '<form id="modalForm">' + bodyHtml +
      '<div class="modal-actions"><button type="button" class="btn" data-close-modal>Cancel</button>' +
      '<button type="submit" class="btn btn-primary">' + esc(submitLabel || 'Save') + '</button></div></form></div></div>';
    var form = document.getElementById('modalForm');
    root.querySelector('[data-close-modal]').addEventListener('click', closeModal);
    root.querySelector('.modal-backdrop').addEventListener('click', function (e) {
      if (e.target === e.currentTarget) closeModal();
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var data = {};
      new FormData(form).forEach(function (v, k) { data[k] = v; });
      var errors = onSubmit(data);
      if (errors && errors.length) {
        var box = document.getElementById('modalError');
        box.style.display = 'block';
        box.innerHTML = errors.map(esc).join('<br>');
      } else closeModal();
    });
    var first = form.querySelector('input,select,textarea');
    if (first) first.focus();
  }
  function closeModal() { document.getElementById('modalRoot').innerHTML = ''; }
  function confirmAction(message, actionLabel, fn) {
    openModal('Please confirm', '<p>' + esc(message) + '</p>', function () { fn(); return []; }, actionLabel);
  }

  /* ---------- Dashboard ---------- */
  function viewDashboard() {
    var t = L.dashboardTotals(state, today);
    var recent = state.opportunities.slice().sort(function (a, b) {
      return String(b.updatedAt) < String(a.updatedAt) ? -1 : 1;
    }).slice(0, 4);
    var urgentTasks = tasks().filter(function (x) { return L.daysBetween(today, x.dueDate) <= 7; }).slice(0, 6);
    var expiring = state.documents.filter(function (d) { return L.documentStatus(d, today) !== 'Valid'; });
    var report = L.reportData(state, today);
    var maxVal = Math.max.apply(null, L.STATUSES.map(function (s) {
      return report.byStatus[s] ? report.byStatus[s].value : 0;
    }).concat([1]));
    var viz = L.STATUSES.filter(function (s) { return report.byStatus[s]; }).map(function (s) {
      var v = report.byStatus[s];
      var cls = s === 'Won' || s === 'Submitted' ? 'mint' : s === 'Lost' ? 'coral' : s === 'Review' ? 'gold' : '';
      return '<div class="viz-row"><span>' + statusPill(s) + '</span>' +
        '<div class="viz-track"><div class="viz-fill ' + cls + '" style="width:' + Math.round(v.value / maxVal * 100) + '%"></div></div>' +
        '<span><strong>' + money(v.value) + '</strong> <span class="muted">(' + v.count + ')</span></span></div>';
    }).join('');
    return '' +
    '<div class="quick-actions">' +
      '<a class="btn btn-primary" href="#/opportunities?new=1">+ New Opportunity</a>' +
      '<a class="btn" href="#/studio?tool=parser">Paste RFP Text</a>' +
      '<a class="btn" href="#/studio?tool=section">Generate Proposal Draft</a>' +
      '<a class="btn" href="#/documents?new=1">Add Document</a>' +
      '<button class="btn btn-gold" data-action="briefing">Daily Briefing</button>' +
    '</div>' +
    '<div id="briefingBox"></div>' +
    '<div class="grid grid-stats">' +
      statCard('#/opportunities?filter=active', 'Active pipeline value', money(t.pipelineValue), 'gold', t.activeCount + ' active opportunities (Screening → Submitted)') +
      statCard('#/opportunities?status=Submitted', 'Submitted value', money(t.submittedValue), '', 'Recorded manually after submission') +
      statCard('#/opportunities?status=Won', 'Won value', money(t.wonValue), '', 'Awarded opportunities') +
      statCard('#/opportunities?filter=active', 'Average readiness (active)', t.averageReadiness + '%', '', 'Mean of active readiness scores') +
      statCard('#/opportunities?sort=deadline', 'Deadlines within 14 days', String(t.deadlinesWithin14), t.deadlinesWithin14 ? 'coral' : '', 'Sorted by nearest deadline') +
      statCard('#/opportunities?filter=missing', 'Missing requirements (active)', String(t.missingRequirements), t.missingRequirements ? 'coral' : '', 'Across active opportunities') +
      statCard('#/documents?filter=expiring', 'Expiring documents', String(t.expiringDocuments), t.expiringDocuments ? 'coral' : '', 'Expiring within 30 days') +
    '</div>' +
    '<div class="grid grid-2" style="margin-top:16px">' +
      '<section class="card"><h2>Pipeline by status</h2>' + (viz || '<p class="muted">No opportunities yet.</p>') +
        '<p class="small muted">Pipeline value counts Screening, Drafting, Review and Submitted. Won and Lost are excluded.</p></section>' +
      '<section class="card"><h2>Overdue &amp; urgent tasks</h2>' + (urgentTasks.length ? urgentTasks.map(taskRow).join('') :
        '<p class="muted">Nothing due in the next 7 days.</p>') +
        '<p style="margin:12px 0 0"><a class="btn btn-sm" href="#/team">Open Team &amp; Tasks</a></p></section>' +
    '</div>' +
    (expiring.length ? '<div class="alert alert-amber" style="margin-top:16px"><strong>Document expiry:</strong> ' +
      expiring.map(function (d) {
        var dd = L.daysBetween(today, d.expiryDate);
        return esc(d.name) + (dd < 0 ? ' expired ' + Math.abs(dd) + ' day(s) ago' : ' expires in ' + dd + ' day(s)');
      }).join(' · ') + ' — <a href="#/documents?filter=expiring">review documents</a></div>' : '') +
    '<div class="section-head"><h2>Recent opportunities</h2><a class="btn btn-sm" href="#/opportunities">View all</a></div>' +
    '<div class="grid grid-cards">' + recent.map(oppCard).join('') + '</div>';
  }
  function statCard(href, label, value, cls, sub) {
    return '<a class="card" href="' + href + '"><div class="stat-label">' + esc(label) + '</div>' +
      '<div class="stat-value ' + cls + '">' + esc(value) + '</div><div class="stat-sub">' + esc(sub) + '</div></a>';
  }
  function taskRow(x) {
    var d = L.daysBetween(today, x.dueDate);
    return '<div class="req-row"><div class="req-main"><strong>' + esc(x.label) + '</strong>' +
      '<div class="small muted">' + esc(x.opp ? x.opp.title : '') + ' · ' + esc(memberName(x.ownerId)) + ' · ' + esc(x.status) + '</div></div>' +
      '<span class="deadline-badge ' + (d < 0 ? 'overdue' : d <= 7 ? 'soon' : '') + '">' + esc(L.deadlineLabel(x.dueDate, today)) + '</span></div>';
  }

  /* ---------- Opportunities ---------- */
  function filteredOpps() {
    var list = state.opportunities.filter(function (o) {
      if (oppFilters.activeOnly && !L.isActive(o)) return false;
      if (oppFilters.status && o.status !== oppFilters.status) return false;
      if (oppFilters.sector && o.sector !== oppFilters.sector) return false;
      if (oppFilters.missingOnly && L.readinessFor(state, o.id).missing === 0) return false;
      if (oppFilters.q) {
        var q = oppFilters.q.toLowerCase();
        if ((o.title + ' ' + o.donor + ' ' + o.sector + ' ' + o.id).toLowerCase().indexOf(q) === -1) return false;
      }
      return true;
    });
    list.sort(function (a, b) {
      if (oppFilters.sort === 'value') return b.value - a.value;
      if (oppFilters.sort === 'readiness') return L.readinessFor(state, b.id).pct - L.readinessFor(state, a.id).pct;
      return String(a.deadline) < String(b.deadline) ? -1 : 1;
    });
    return list;
  }
  function viewOpportunities() {
    var sectors = [];
    state.opportunities.forEach(function (o) { if (sectors.indexOf(o.sector) === -1) sectors.push(o.sector); });
    var list = filteredOpps();
    var activeNote = oppFilters.activeOnly ? '<div class="alert alert-info">Showing <strong>active</strong> opportunities only (Screening, Drafting, Review, Submitted). <button class="btn btn-sm" data-action="clear-opp-filters">Clear filters</button></div>' : '';
    var missingNote = oppFilters.missingOnly ? '<div class="alert alert-info">Showing opportunities with <strong>Missing</strong> requirements. <button class="btn btn-sm" data-action="clear-opp-filters">Clear filters</button></div>' : '';
    return activeNote + missingNote +
    '<div class="toolbar">' +
      '<div class="field grow"><label for="oppSearch">Search</label><input id="oppSearch" data-filter="q" placeholder="Title, donor, sector, ID…" value="' + esc(oppFilters.q) + '"></div>' +
      '<div class="field"><label for="oppStatus">Status</label><select id="oppStatus" data-filter="status">' + options(L.STATUSES, oppFilters.status, 'All statuses') + '</select></div>' +
      '<div class="field"><label for="oppSector">Sector</label><select id="oppSector" data-filter="sector">' + options(sectors, oppFilters.sector, 'All sectors') + '</select></div>' +
      '<div class="field"><label for="oppSort">Sort by</label><select id="oppSort" data-filter="sort">' +
        '<option value="deadline"' + (oppFilters.sort === 'deadline' ? ' selected' : '') + '>Deadline</option>' +
        '<option value="value"' + (oppFilters.sort === 'value' ? ' selected' : '') + '>Value</option>' +
        '<option value="readiness"' + (oppFilters.sort === 'readiness' ? ' selected' : '') + '>Readiness</option></select></div>' +
      '<button class="btn btn-primary" data-action="new-opp">+ New Opportunity</button>' +
    '</div>' +
    (list.length ? '<div class="grid grid-cards">' + list.map(oppCard).join('') + '</div>'
      : '<div class="card empty"><strong>No opportunities match</strong>Try clearing filters, or add a new opportunity.</div>');
  }
  function oppForm(o, prefill) {
    o = o || {}; prefill = prefill || {};
    var v = function (k, d) { return esc(o[k] != null ? o[k] : (prefill[k] != null ? prefill[k] : (d || ''))); };
    return '<div class="form-grid">' +
      '<div class="field full"><label>Title *</label><input name="title" required value="' + v('title') + '"></div>' +
      '<div class="field"><label>Donor / issuing organization *</label><input name="donor" required value="' + v('donor') + '"></div>' +
      '<div class="field"><label>Sector</label><input name="sector" value="' + v('sector', 'Education') + '" list="sectorList"><datalist id="sectorList">' +
        ['Education','Youth','Water & Sanitation','Health','Climate','Livelihoods','Women & Gender','Agriculture','Digital','Other'].map(function (s) { return '<option value="' + s + '">'; }).join('') + '</datalist></div>' +
      '<div class="field"><label>Value (' + esc(state.settings.currency || '$') + ') *</label><input name="value" type="number" min="0" step="any" required value="' + v('value') + '"></div>' +
      '<div class="field"><label>Deadline *</label><input name="deadline" type="date" required value="' + v('deadline') + '"></div>' +
      '<div class="field"><label>Status</label><select name="status">' + options(L.STATUSES, o.status || prefill.status || 'New') + '</select></div>' +
      '<div class="field"><label>Source link or reference (optional)</label><input name="source" value="' + v('source') + '" placeholder="Pasted manually — no portal integration"></div>' +
      '<div class="field full"><label>Summary</label><textarea name="summary" style="min-height:80px">' + v('summary') + '</textarea></div>' +
      '</div>';
  }
  function saveOpportunity(existing, data) {
    var candidate = {
      title: data.title.trim(), donor: data.donor.trim(), sector: data.sector.trim() || 'Other',
      value: Number(data.value), deadline: data.deadline, status: data.status,
      source: data.source.trim(), summary: data.summary.trim()
    };
    var errors = L.validateOpportunity(candidate);
    if (errors.length) return errors;
    var nowIso = new Date().toISOString();
    if (existing) {
      var statusChanged = existing.status !== candidate.status;
      if (statusChanged) {
        var guard = statusGuard(existing, candidate.status, data.correctionNote);
        if (guard) return [guard];
      }
      Object.assign(existing, candidate, { updatedAt: nowIso });
      if (statusChanged) recordStatus(existing, candidate.status, data.correctionNote || 'Edited opportunity.');
      toast('Opportunity updated.');
    } else {
      var opp = Object.assign({ id: nextOppId(), createdAt: nowIso, updatedAt: nowIso }, candidate);
      state.opportunities.push(opp);
      state.statusEvents.push({ id: uid('E'), oppId: opp.id, from: '', to: opp.status, note: 'Opportunity created.', at: nowIso });
      toast('Opportunity ' + opp.id + ' created.');
    }
    save(); render();
    return [];
  }
  function statusGuard(opp, newStatus, note) {
    if ((opp.status === 'Submitted' || opp.status === 'Won') && newStatus === 'Drafting' &&
        !(note && note.trim())) {
      return 'Submitted/Won opportunities cannot move back to Drafting without a recorded correction note. Add one in the correction note field.';
    }
    return null;
  }
  function recordStatus(opp, newStatus, note) {
    state.statusEvents.push({ id: uid('E'), oppId: opp.id, from: opp._prevStatus || '', to: newStatus, note: note || '', at: new Date().toISOString() });
  }

  /* ---------- Opportunity detail ---------- */
  function viewOpportunity(id) {
    var o = oppById(id);
    if (!o) return '<div class="card empty"><strong>Opportunity not found</strong><a href="#/opportunities">Back to opportunities</a></div>';
    var r = L.readinessFor(state, o.id);
    var reqs = L.reqsFor(state, o.id);
    var secs = state.sections.filter(function (s) { return s.oppId === o.id; });
    var events = state.statusEvents.filter(function (e) { return e.oppId === o.id; })
      .sort(function (a, b) { return String(a.at) < String(b.at) ? -1 : 1; });
    var d = L.daysBetween(today, o.deadline);
    return '<p><a href="#/opportunities">← All opportunities</a></p>' +
    '<section class="card"><div class="row-between"><div><h2 style="margin:0;font-size:25px">' + esc(o.title) + '</h2>' +
      '<p class="muted" style="margin:4px 0">' + esc(o.id) + ' · ' + esc(o.donor) + ' · ' + esc(o.sector) + '</p></div>' +
      '<div style="text-align:right"><div class="opp-value">' + money(o.value) + '</div>' + statusPill(o.status) + '</div></div>' +
      '<div class="opp-meta">' + deadlineBadge(o.deadline) +
      (d < 0 && o.status !== 'Submitted' && o.status !== 'Won' ? '<span class="pill pill-Missing">Overdue — not submitted</span>' : '') +
      (o.source ? '<span class="small muted">Source: ' + esc(o.source) + '</span>' : '') + '</div>' +
      (o.summary ? '<p>' + esc(o.summary) + '</p>' : '') +
      '<div class="grid grid-2"><div><h3>Readiness: ' + r.pct + '%</h3>' + readinessBar(r.pct) +
      '<p class="small muted">(' + r.met + ' Met + 0.5 × ' + r.partial + ' Partial) ÷ ' + r.total +
      ' requirements × 100. ' + esc(L.bestNextChange(state, o.id)) + '</p></div>' +
      '<div><h3>Change status (recorded)</h3><div class="toolbar" style="margin:0">' +
      '<div class="field"><label>New status</label><select id="statusSelect">' + options(L.STATUSES, o.status) + '</select></div>' +
      '<div class="field grow"><label>Note / correction note</label><input id="statusNote" placeholder="Required to move Submitted/Won back to Drafting"></div>' +
      '<button class="btn btn-primary" data-action="change-status" data-id="' + esc(o.id) + '">Record change</button></div>' +
      '<p class="small muted">Submission is recorded manually here — ProposalPilot does not submit to any donor portal.</p></div></div>' +
      '<div class="quick-actions" style="margin:14px 0 0">' +
      '<button class="btn" data-action="edit-opp" data-id="' + esc(o.id) + '">Edit opportunity</button>' +
      '<a class="btn" href="#/studio?tool=section&opp=' + encodeURIComponent(o.id) + '">Generate section draft</a>' +
      '<a class="btn" href="#/studio?tool=compliance&opp=' + encodeURIComponent(o.id) + '">Compliance summary</a>' +
      '<button class="btn btn-danger" data-action="delete-opp" data-id="' + esc(o.id) + '">Delete</button></div></section>' +

    '<div class="section-head"><h2>Compliance checklist (' + reqs.length + ')</h2>' +
      '<span><button class="btn btn-sm" data-action="new-req" data-id="' + esc(o.id) + '">+ Add requirement</button> ' +
      '<a class="btn btn-sm" href="#/studio?tool=parser&opp=' + encodeURIComponent(o.id) + '">Generate from RFP text</a></span></div>' +
    '<section class="card">' + (reqs.length ? reqs.map(function (req) { return reqRow(req, o); }).join('') :
      '<div class="empty"><strong>No requirements yet</strong>Add them manually or generate them from pasted RFP text.</div>') +
      '<p class="small muted">A requirement marked <strong>Met</strong> must link to a document or a completed proposal section. Readiness updates immediately.</p></section>' +

    '<div class="section-head"><h2>Proposal sections &amp; owners</h2>' +
      '<button class="btn btn-sm" data-action="new-section" data-id="' + esc(o.id) + '">+ Add section</button></div>' +
    '<section class="card">' + (secs.length ? secs.map(function (s) { return sectionRow(s); }).join('') :
      '<div class="empty"><strong>No sections assigned</strong>Add a section and assign an owner to create a task.</div>') + '</section>' +

    '<div class="section-head"><h2>Status history</h2></div>' +
    '<section class="card">' + (events.length ? events.map(function (e) {
      return '<div class="req-row"><div class="req-main"><strong>' +
        esc(e.from ? e.from + ' → ' + e.to : 'Created as ' + e.to) + '</strong>' +
        (e.note ? '<div class="small muted">' + esc(e.note) + '</div>' : '') + '</div>' +
        '<span class="small muted">' + esc(String(e.at).slice(0, 10)) + '</span></div>';
    }).join('') : '<p class="muted">No status events recorded.</p>') + '</section>';
  }
  function reqRow(req, o) {
    var linked = req.linkedDocumentId ? 'Document: ' + docName(req.linkedDocumentId)
      : req.linkedSectionId ? 'Section: ' + sectionTitle(req.linkedSectionId) : '';
    return '<div class="req-row"><div class="req-main"><strong>' + esc(req.text) + '</strong> ' + statusPill(req.status) +
      '<div class="small muted">' + esc(req.category) + ' · Owner: ' + esc(memberName(req.ownerId)) +
      (req.dueDate ? ' · Due ' + esc(L.deadlineLabel(req.dueDate, today)) : '') +
      (linked ? ' · ' + esc(linked) : '') + (req.note ? ' · ' + esc(req.note) : '') + '</div></div>' +
      '<div class="req-actions"><select data-req-status="' + esc(req.id) + '" aria-label="Requirement status">' +
      options(L.REQ_STATUSES, req.status) + '</select>' +
      '<button class="btn btn-sm" data-action="edit-req" data-id="' + esc(req.id) + '">Edit / link</button>' +
      '<button class="btn btn-sm btn-danger" data-action="delete-req" data-id="' + esc(req.id) + '">Delete</button></div></div>';
  }
  function sectionRow(s) {
    return '<div class="req-row"><div class="req-main"><strong>' + esc(s.title) + '</strong> ' + statusPill(s.status) +
      '<div class="small muted">Owner: ' + esc(memberName(s.ownerId)) +
      (s.dueDate ? ' · Due ' + esc(L.deadlineLabel(s.dueDate, today)) : '') +
      (s.content ? ' · Draft saved (' + s.content.length + ' chars)' : ' · No draft saved yet') + '</div></div>' +
      '<div class="req-actions"><select data-section-status="' + esc(s.id) + '" aria-label="Section status">' +
      options(L.SECTION_STATUSES, s.status) + '</select>' +
      '<button class="btn btn-sm" data-action="edit-section" data-id="' + esc(s.id) + '">Edit</button>' +
      '<button class="btn btn-sm btn-danger" data-action="delete-section" data-id="' + esc(s.id) + '">Delete</button></div></div>';
  }
  function reqForm(req, oppId) {
    req = req || {};
    var docOpts = '<option value="">— none —</option>' + state.documents.map(function (d) {
      return '<option value="' + esc(d.id) + '"' + (d.id === req.linkedDocumentId ? ' selected' : '') + '>' + esc(d.name) + '</option>';
    }).join('');
    var secOpts = '<option value="">— none —</option>' + state.sections
      .filter(function (s) { return s.oppId === oppId; }).map(function (s) {
        return '<option value="' + esc(s.id) + '"' + (s.id === req.linkedSectionId ? ' selected' : '') + '>' +
          esc(s.title + ' (' + s.status + ')') + '</option>';
      }).join('');
    return '<div class="form-grid">' +
      '<div class="field full"><label>Requirement text *</label><input name="text" required value="' + esc(req.text || '') + '"></div>' +
      '<div class="field"><label>Category</label><select name="category">' + options(L.REQ_CATEGORIES, req.category || 'Document') + '</select></div>' +
      '<div class="field"><label>Status</label><select name="status">' + options(L.REQ_STATUSES, req.status || 'Missing') + '</select></div>' +
      '<div class="field"><label>Linked document (required if Met)</label><select name="linkedDocumentId">' + docOpts + '</select></div>' +
      '<div class="field"><label>Linked completed section (alternative if Met)</label><select name="linkedSectionId">' + secOpts + '</select></div>' +
      '<div class="field"><label>Owner</label><select name="ownerId">' + memberOptions(req.ownerId, 'Unassigned') + '</select></div>' +
      '<div class="field"><label>Due date</label><input name="dueDate" type="date" value="' + esc(req.dueDate || '') + '"></div>' +
      '<div class="field full"><label>Note</label><input name="note" value="' + esc(req.note || '') + '"></div></div>';
  }
  function sectionForm(s) {
    s = s || {};
    return '<div class="form-grid">' +
      '<div class="field"><label>Section</label><select name="title">' + options(L.SECTION_TYPES, s.title || 'Executive Summary') + '</select></div>' +
      '<div class="field"><label>Owner</label><select name="ownerId">' + memberOptions(s.ownerId, 'Unassigned') + '</select></div>' +
      '<div class="field"><label>Status</label><select name="status">' + options(L.SECTION_STATUSES, s.status || 'Not Started') + '</select></div>' +
      '<div class="field"><label>Due date</label><input name="dueDate" type="date" value="' + esc(s.dueDate || '') + '"></div>' +
      '<div class="field full"><label>Saved draft (editable — review before use)</label><textarea name="content">' + esc(s.content || '') + '</textarea></div></div>';
  }

  /* ---------- Documents ---------- */
  function viewDocuments() {
    var list = state.documents.filter(function (d) {
      var st = L.documentStatus(d, today);
      if (docFilters.expiringOnly && st === 'Valid') return false;
      if (docFilters.category && d.category !== docFilters.category) return false;
      if (docFilters.status && st !== docFilters.status) return false;
      if (docFilters.q && d.name.toLowerCase().indexOf(docFilters.q.toLowerCase()) === -1) return false;
      return true;
    });
    return (docFilters.expiringOnly ? '<div class="alert alert-amber">Showing documents <strong>expiring within 30 days or expired</strong>. <button class="btn btn-sm" data-action="clear-doc-filters">Clear filters</button></div>' : '') +
    '<div class="alert alert-info">Documents are tracked by <strong>name and dates only</strong> — no file is uploaded or verified by ProposalPilot.</div>' +
    '<div class="toolbar">' +
      '<div class="field grow"><label>Search</label><input data-doc-filter="q" placeholder="Document name…" value="' + esc(docFilters.q) + '"></div>' +
      '<div class="field"><label>Category</label><select data-doc-filter="category">' + options(L.DOC_CATEGORIES, docFilters.category, 'All categories') + '</select></div>' +
      '<div class="field"><label>Status</label><select data-doc-filter="status">' + options(['Valid', 'Expiring Soon', 'Expired'], docFilters.status, 'All statuses') + '</select></div>' +
      '<button class="btn btn-primary" data-action="new-doc">+ Add Document</button></div>' +
    (list.length ? '<div class="table-wrap"><table><thead><tr><th>Document</th><th>Category</th><th>Issued</th><th>Expiry</th><th>Status</th><th></th></tr></thead><tbody>' +
      list.map(function (d) {
        var st = L.documentStatus(d, today);
        return '<tr><td><strong>' + esc(d.name) + '</strong></td><td>' + esc(d.category) + '</td>' +
          '<td>' + esc(d.issueDate ? L.formatDate(d.issueDate) : '—') + '</td>' +
          '<td>' + (d.expiryDate ? deadlineBadge(d.expiryDate) : '<span class="muted">No expiry</span>') + '</td>' +
          '<td>' + statusPill(st === 'Expiring Soon' ? 'Expiring' : st) + ' <span class="small muted">' + esc(st) + '</span></td>' +
          '<td><button class="btn btn-sm" data-action="edit-doc" data-id="' + esc(d.id) + '">Edit</button> ' +
          '<button class="btn btn-sm btn-danger" data-action="delete-doc" data-id="' + esc(d.id) + '">Delete</button></td></tr>';
      }).join('') + '</tbody></table></div>'
      : '<div class="card empty"><strong>No documents match</strong>Add a document to track its expiry.</div>');
  }
  function docForm(d) {
    d = d || {};
    return '<div class="form-grid">' +
      '<div class="field full"><label>Document name *</label><input name="name" required value="' + esc(d.name || '') + '"></div>' +
      '<div class="field"><label>Category</label><select name="category">' + options(L.DOC_CATEGORIES, d.category || 'Other') + '</select></div>' +
      '<div class="field"><label>Issue date</label><input name="issueDate" type="date" value="' + esc(d.issueDate || '') + '"></div>' +
      '<div class="field"><label>Expiry date (optional)</label><input name="expiryDate" type="date" value="' + esc(d.expiryDate || '') + '"></div>' +
      '<p class="small muted full">Status (Valid / Expiring Soon / Expired) is calculated from the expiry date. Tracked by name and dates only — nothing is uploaded.</p></div>';
  }

  /* ---------- Team & Tasks ---------- */
  function viewTeam() {
    var allTasks = tasks();
    return '<div class="section-head" style="margin-top:0"><h2>Team members</h2>' +
      '<button class="btn btn-primary btn-sm" data-action="new-member">+ Add team member</button></div>' +
    '<div class="grid grid-cards">' + state.team.map(function (m) {
      var secs = state.sections.filter(function (s) { return s.ownerId === m.id; });
      var open = allTasks.filter(function (x) { return x.ownerId === m.id; });
      return '<article class="card"><div class="row-between"><h3 style="margin:0">' + esc(m.name) + '</h3>' +
        '<span class="pill pill-Drafting">' + esc(m.role) + '</span></div>' +
        (m.contact ? '<p class="small muted">' + esc(m.contact) + '</p>' : '') +
        '<p class="small">' + secs.length + ' assigned section(s) · ' + open.length + ' open task(s)</p>' +
        (open.length ? open.slice(0, 4).map(function (x) {
          return '<div class="small">• ' + esc(x.label) + ' — ' + esc(L.deadlineLabel(x.dueDate, today)) + '</div>';
        }).join('') : '<p class="small muted">No open tasks.</p>') +
        '<p style="margin:12px 0 0"><button class="btn btn-sm" data-action="edit-member" data-id="' + esc(m.id) + '">Edit</button> ' +
        '<button class="btn btn-sm btn-danger" data-action="delete-member" data-id="' + esc(m.id) + '">Delete</button></p></article>';
    }).join('') + '</div>' +
    '<div class="section-head"><h2>Tasks (from assigned sections &amp; requirements)</h2></div>' +
    '<section class="card">' + (allTasks.length ? allTasks.map(function (x) {
      var d = L.daysBetween(today, x.dueDate);
      return '<div class="req-row"><div class="req-main"><strong>' + esc(x.label) + '</strong>' +
        (d < 0 ? ' <span class="pill pill-Missing">Overdue</span>' : '') +
        '<div class="small muted">' + esc(x.opp ? x.opp.title : '') + ' · ' + esc(memberName(x.ownerId)) + ' · ' + esc(x.status) + '</div></div>' +
        deadlineBadge(x.dueDate) +
        '<button class="btn btn-sm btn-primary" data-action="complete-task" data-kind="' + x.kind + '" data-id="' + esc(x.id) + '">Mark complete</button></div>';
    }).join('') : '<div class="empty"><strong>No open tasks</strong>Assign a section or requirement with a due date to create one.</div>') +
    '<p class="small muted">Completing a section task marks the section Completed; completing a requirement task opens it so you can link evidence and mark it Met.</p></section>';
  }
  function memberForm(m) {
    m = m || {};
    return '<div class="form-grid">' +
      '<div class="field full"><label>Name *</label><input name="name" required value="' + esc(m.name || '') + '"></div>' +
      '<div class="field"><label>Role</label><select name="role">' + options(L.ROLES, m.role || 'Writer') + '</select></div>' +
      '<div class="field"><label>Email or phone (optional)</label><input name="contact" value="' + esc(m.contact || '') + '"></div></div>';
  }

  /* ---------- Proposal Studio ---------- */
  var STUDIO_TOOLS = [
    ['section', 'Section Generator'], ['parser', 'RFP Text Parser'],
    ['compliance', 'Compliance Summary'], ['reminder', 'Team Reminder'],
    ['readiness', 'Readiness Scoring'], ['briefing', 'Daily Briefing']
  ];
  function viewStudio(params) {
    if (params.tool) studioState.tool = params.tool;
    var tool = studioState.tool;
    var tabs = '<div class="tabs" role="tablist">' + STUDIO_TOOLS.map(function (t) {
      return '<button data-action="studio-tool" data-tool="' + t[0] + '" class="' + (tool === t[0] ? 'active' : '') + '">' + t[1] + '</button>';
    }).join('') + '</div>';
    var intro = '<div class="alert alert-info"><strong>Local smart automation:</strong> templates, keyword matching, ' +
      'regular expressions and calculations running in your browser. No external AI model is used, and nothing is sent anywhere. ' +
      'Review and edit every draft — generated text never saves or sends automatically.</div>';
    var body = '';
    if (tool === 'section') body = studioSection(params);
    else if (tool === 'parser') body = studioParser(params);
    else if (tool === 'compliance') body = studioCompliance(params);
    else if (tool === 'reminder') body = studioReminder(params);
    else if (tool === 'readiness') body = studioReadiness(params);
    else body = studioBriefing();
    return intro + tabs + body;
  }
  function oppSelectField(id, selected) {
    return '<div class="field"><label>Opportunity</label><select id="' + id + '">' + oppOptions(selected) + '</select></div>';
  }
  function studioSection(params) {
    var sel = params.opp || (state.opportunities[0] && state.opportunities[0].id);
    return '<section class="card"><h2>Proposal section generator</h2>' +
    '<p class="muted small">Built from predefined templates plus your saved opportunity and organization facts. ' +
    'Missing facts appear as <strong>[ADD: …]</strong> — past results, beneficiary numbers and partnerships are never invented.</p>' +
    '<div class="form-grid">' + oppSelectField('genOpp', sel) +
    '<div class="field"><label>Section</label><select id="genSection">' + options(L.SECTION_TYPES, 'Executive Summary') + '</select></div>' +
    '<div class="field"><label>Tone</label><select id="genTone">' + options(L.TONES, 'Formal') + '</select></div>' +
    '<div class="field"><label>Your key points (optional)</label><input id="genKeyPoints" placeholder="Facts you want included, in your words"></div></div>' +
    '<div class="quick-actions"><button class="btn btn-primary" data-action="generate-section">Generate draft</button>' +
    '<button class="btn" data-action="regenerate-section">Regenerate (another template)</button>' +
    '<button class="btn" data-action="copy-output" data-target="genOutput">Copy</button>' +
    '<button class="btn btn-gold" data-action="save-draft">Save draft to opportunity</button></div>' +
    '<label>Editable draft</label><textarea class="output" id="genOutput" placeholder="Generate a draft, then edit it here before saving."></textarea>' +
    '<div id="genFacts" class="small muted" style="margin-top:10px"></div></section>';
  }
  function runGenerateSection() {
    var opp = oppById(document.getElementById('genOpp').value);
    if (!opp) { toast('Add an opportunity first.'); return; }
    var out = L.generateProposalSection({
      opportunity: opp, org: state.org,
      section: document.getElementById('genSection').value,
      tone: document.getElementById('genTone').value,
      keyPoints: document.getElementById('genKeyPoints').value,
      variant: studioState.variant, today: today
    });
    document.getElementById('genOutput').value = out.text;
    document.getElementById('genFacts').innerHTML = '<strong>Facts used:</strong> ' +
      (out.factsUsed.length ? out.factsUsed.map(esc).join(' · ') : 'none saved yet — add organization facts in Settings.') +
      '<br>Template variant ' + (out.variant + 1) + ' · Tone: ' + esc(out.tone) + ' · Review before saving.';
  }
  function studioParser(params) {
    var sel = params.opp || (state.opportunities[0] && state.opportunities[0].id);
    return '<section class="card"><h2>RFP text parser</h2>' +
    '<p class="muted small">Paste RFP text manually (max ' + L.RFP_MAX_LENGTH.toLocaleString() + ' characters). ' +
    'Local keyword matching and regular expressions extract donor, value, deadline, sector, eligibility and required documents. ' +
    'Anything unclear is marked for manual review — never invented. You confirm before anything is created.</p>' +
    '<div class="field"><label>RFP text</label><textarea id="rfpText" maxlength="' + L.RFP_MAX_LENGTH + '" style="min-height:150px" placeholder="Paste the grant / RFP announcement text here…"></textarea></div>' +
    '<div class="quick-actions"><button class="btn btn-primary" data-action="parse-rfp">Extract fields</button>' +
    '<button class="btn" data-action="rfp-example">Load example text</button></div>' +
    '<div id="parseResult"></div>' +
    '<div class="form-grid" style="margin-top:14px"><div class="field"><label>Create requirements on</label>' +
    '<select id="parseTargetOpp">' + oppOptions(sel) + '</select></div></div>' +
    '<div class="quick-actions"><button class="btn btn-gold" data-action="use-in-opportunity">Use in Opportunity (prefill form)</button>' +
    '<button class="btn" data-action="create-requirements">Create Requirements from extraction</button></div></section>';
  }
  function renderParseResult(p) {
    function row(field, value) {
      return '<tr><td><strong>' + esc(field) + '</strong></td><td>' +
        (value ? esc(value) : '<span class="pill pill-Partial">Manual review — not found</span>') + '</td></tr>';
    }
    return '<div class="table-wrap" style="margin-top:14px"><table style="min-width:0"><thead><tr><th>Field</th><th>Extracted value</th></tr></thead><tbody>' +
      row('Donor', p.donor) +
      row('Value', p.value != null ? money(p.value) : null) +
      row('Deadline', p.deadline ? L.formatDate(p.deadline) : null) +
      row('Sector', p.sectors.length ? p.sectors.join(' / ') : null) +
      row('Eligibility', p.eligibility.length ? p.eligibility.join('; ') : null) +
      row('Required documents', p.requiredDocuments.length ? p.requiredDocuments.join('; ') : null) +
      '</tbody></table></div>' +
      '<div class="alert alert-info" style="margin-top:12px"><strong>Confidence notes:</strong><br>' +
      p.confidenceNotes.map(esc).join('<br>') + '</div>';
  }
  function studioCompliance(params) {
    var sel = params.opp || (state.opportunities[0] && state.opportunities[0].id);
    return '<section class="card"><h2>Compliance gap summary</h2>' +
    '<p class="muted small">Plain-language summary from the actual checklist: readiness calculation, missing items by category, partial items and deadline risk.</p>' +
    '<div class="form-grid">' + oppSelectField('compOpp', sel) + '</div>' +
    '<div class="quick-actions"><button class="btn btn-primary" data-action="generate-compliance">Generate summary</button>' +
    '<button class="btn" data-action="copy-output" data-target="compOutput">Copy</button></div>' +
    '<label>Editable summary</label><textarea class="output" id="compOutput" placeholder="Generate a summary to see it here."></textarea></section>';
  }
  function studioReminder(params) {
    var sel = params.opp || (state.opportunities[0] && state.opportunities[0].id);
    return '<section class="card"><h2>Team reminder generator</h2>' +
    '<p class="muted small">Editable message built from real team, opportunity and deadline data. Copy and send it yourself — ProposalPilot never claims a message was sent.</p>' +
    '<div class="form-grid">' +
    '<div class="field"><label>Team member</label><select id="remMember">' + memberOptions(state.team[0] && state.team[0].id) + '</select></div>' +
    oppSelectField('remOpp', sel) +
    '<div class="field"><label>Reminder type</label><select id="remKind">' +
      '<option value="section-deadline">Section deadline approaching</option>' +
      '<option value="missing-document">Missing document</option>' +
      '<option value="review-requested">Review requested</option>' +
      '<option value="submission-day">Submission day</option></select></div>' +
    '<div class="field"><label>Item (section / document name)</label><input id="remItem" value="Budget Narrative"></div>' +
    '<div class="field"><label>Due date</label><input id="remDue" type="date" value="' + L.addDays(today, 3) + '"></div></div>' +
    '<div class="quick-actions"><button class="btn btn-primary" data-action="generate-reminder">Generate reminder</button>' +
    '<button class="btn" data-action="copy-output" data-target="remOutput">Copy message</button></div>' +
    '<label>Editable message</label><textarea class="output" id="remOutput" placeholder="Generate a reminder to see it here."></textarea></section>';
  }
  function studioReadiness(params) {
    var sel = params.opp || (state.opportunities[0] && state.opportunities[0].id);
    var o = oppById(sel);
    var body = '<section class="card"><h2>Readiness scoring</h2>' +
      '<p class="muted small">Readiness = (Met + 0.5 × Partial) ÷ Total requirements × 100, rounded.</p>' +
      '<div class="form-grid"><div class="field"><label>Opportunity</label>' +
      '<select id="readyOpp" data-action-change="readiness-opp">' + oppOptions(sel) + '</select></div></div>';
    if (o) {
      var r = L.readinessFor(state, o.id);
      body += '<h3>' + esc(o.title) + ' — ' + r.pct + '% ready</h3>' + readinessBar(r.pct) +
        '<div class="grid grid-stats" style="margin-top:12px">' +
        '<div class="card"><div class="stat-label">Met</div><div class="stat-value">' + r.met + '</div></div>' +
        '<div class="card"><div class="stat-label">Partial</div><div class="stat-value gold">' + r.partial + '</div></div>' +
        '<div class="card"><div class="stat-label">Missing</div><div class="stat-value coral">' + r.missing + '</div></div>' +
        '<div class="card"><div class="stat-label">Total</div><div class="stat-value">' + r.total + '</div></div></div>' +
        '<p style="margin-top:14px"><strong>Biggest single improvement:</strong> ' + esc(L.bestNextChange(state, o.id)) + '</p>' +
        '<p><a class="btn btn-primary btn-sm" href="#/opportunity/' + encodeURIComponent(o.id) + '">Open compliance checklist</a></p>';
    } else body += '<div class="empty"><strong>No opportunities yet</strong>Add one to score readiness.</div>';
    return body + '</section>';
  }
  function studioBriefing() {
    return '<section class="card"><h2>Daily briefing</h2>' +
    '<p class="muted small">Generated from your saved data with conditional recommendation rules (urgent deadline, expiring document, stale Screening, 100% ready).</p>' +
    '<div class="quick-actions"><button class="btn btn-primary" data-action="generate-briefing">Generate briefing</button>' +
    '<button class="btn" data-action="copy-output" data-target="briefOutput">Copy</button></div>' +
    '<label>Editable briefing</label><textarea class="output" id="briefOutput" placeholder="Generate today\'s briefing."></textarea></section>';
  }

  /* ---------- Reports ---------- */
  function vizRows(map, moneyValues) {
    var keys = Object.keys(map);
    if (!keys.length) return '<p class="muted">No data yet.</p>';
    var max = Math.max.apply(null, keys.map(function (k) { return moneyValues ? map[k].value : map[k]; }).concat([1]));
    return keys.map(function (k) {
      var v = moneyValues ? map[k].value : map[k];
      return '<div class="viz-row"><span><strong>' + esc(k) + '</strong></span>' +
        '<div class="viz-track"><div class="viz-fill" style="width:' + Math.round(v / max * 100) + '%"></div></div>' +
        '<span>' + (moneyValues ? money(v) + ' <span class="muted">(' + map[k].count + ')</span>' : v) + '</span></div>';
    }).join('');
  }
  function viewReports() {
    var r = L.reportData(state, today);
    var t = L.dashboardTotals(state, today);
    return '<div class="quick-actions">' +
      '<button class="btn" data-action="export-opps-csv">Export opportunities CSV</button>' +
      '<button class="btn" data-action="export-reqs-csv">Export requirements CSV</button>' +
      '<button class="btn btn-primary" data-action="export-json">Export data JSON</button>' +
      '<label class="btn" style="margin:0">Import data JSON<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>' +
    '<div class="grid grid-stats">' +
      statCard('#/opportunities?filter=active', 'Active pipeline', money(t.pipelineValue), 'gold', t.activeCount + ' active') +
      statCard('#/opportunities?status=Won', 'Win rate', r.winRate == null ? '—' : r.winRate + '%', '', r.won + ' won · ' + r.lost + ' lost') +
      statCard('#/opportunities?filter=active', 'Average readiness (active)', t.averageReadiness + '%', '', 'Active opportunities only') +
      statCard('#/documents?filter=expiring', 'Documents expiring / expired', String(r.documentSummary['Expiring Soon'] + r.documentSummary.Expired), '', r.documentSummary.Valid + ' valid') +
    '</div><div class="grid grid-2" style="margin-top:16px">' +
    '<section class="card"><h2>Pipeline value by status</h2>' + vizRows(r.byStatus, true) + '</section>' +
    '<section class="card"><h2>Pipeline value by sector</h2>' + vizRows(r.bySector, true) + '</section>' +
    '<section class="card"><h2>Average readiness by status</h2>' + L.STATUSES.map(function (s) {
      return '<div class="viz-row"><span>' + statusPill(s) + '</span><div class="viz-track">' +
        (r.avgReadinessByStatus[s] != null ? '<div class="viz-fill mint" style="width:' + r.avgReadinessByStatus[s] + '%"></div>' : '') +
        '</div><span>' + (r.avgReadinessByStatus[s] != null ? r.avgReadinessByStatus[s] + '%' : '—') + '</span></div>';
    }).join('') + '</section>' +
    '<section class="card"><h2>Missing requirements by category</h2>' + vizRows(r.missingByCategory, false) + '</section>' +
    '<section class="card"><h2>Deadlines in next 30 days</h2>' + (r.deadlines30.length ? r.deadlines30.map(function (o) {
      return '<div class="req-row"><div class="req-main"><a href="#/opportunity/' + encodeURIComponent(o.id) + '"><strong>' +
        esc(o.title) + '</strong></a><div class="small muted">' + esc(o.donor) + ' · ' + L.readinessFor(state, o.id).pct + '% ready</div></div>' +
        deadlineBadge(o.deadline) + '</div>';
    }).join('') : '<p class="muted">No deadlines in the next 30 days.</p>') + '</section>' +
    '<section class="card"><h2>Document expiry summary</h2>' +
      '<p><span class="pill pill-Valid">Valid</span> ' + r.documentSummary.Valid + ' &nbsp;' +
      '<span class="pill pill-Expiring">Expiring Soon</span> ' + r.documentSummary['Expiring Soon'] + ' &nbsp;' +
      '<span class="pill pill-Expired">Expired</span> ' + r.documentSummary.Expired + '</p>' +
      '<h2 style="margin-top:18px">Team workload</h2>' + r.workload.map(function (w) {
        return '<div class="req-row"><div class="req-main"><strong>' + esc(w.member.name) + '</strong>' +
          '<div class="small muted">' + esc(w.member.role) + '</div></div>' +
          '<span class="small">' + w.sections + ' open section(s) · ' + w.requirements + ' open requirement(s)</span></div>';
      }).join('') + '</section></div>' +
    '<p class="small muted" style="margin-top:14px">All figures recompute from saved data. Import validates the JSON before replacing anything.</p>';
  }

  /* ---------- Settings ---------- */
  function viewSettings() {
    var s = state.settings, org = state.org;
    return '<div class="grid grid-2">' +
    '<section class="card"><h2>Organization profile</h2>' +
    '<p class="muted small">These facts feed the section generator. Only enter results you can evidence — empty facts become [ADD: …] markers.</p>' +
    '<form id="orgForm"><div class="field"><label>Organization name</label><input name="name" value="' + esc(org.name) + '"></div>' +
    '<div class="field"><label>Mission</label><textarea name="mission" style="min-height:80px">' + esc(org.mission) + '</textarea></div>' +
    '<div class="field"><label>Year founded</label><input name="yearFounded" type="number" min="1900" max="2100" value="' + esc(org.yearFounded || '') + '"></div>' +
    '<div class="field"><label>Past results (your words, only evidenced figures)</label><textarea name="pastResults" style="min-height:80px" placeholder="Leave empty and drafts will show [ADD: past results] instead of inventing numbers.">' + esc(org.pastResults || '') + '</textarea></div>' +
    '<button class="btn btn-primary" type="submit">Save organization profile</button></form></section>' +
    '<section class="card"><h2>Preferences</h2><form id="settingsForm">' +
    '<div class="field"><label>Default currency symbol</label><input name="currency" maxlength="3" value="' + esc(s.currency || '$') + '"></div>' +
    '<div class="field"><label>Deadline warning window (days)</label><input name="warningDays" type="number" min="1" max="90" value="' + esc(s.warningDays || 14) + '"></div>' +
    '<div class="field"><label>Theme</label><select name="theme">' + options(['light', 'dark'], s.theme || 'light') + '</select></div>' +
    '<button class="btn btn-primary" type="submit">Save preferences</button></form>' +
    '<h2 style="margin-top:24px">Data</h2>' +
    '<p class="muted small">Demo data lives in this browser\'s localStorage — it is not a shared online database and other devices will not see it. Export JSON to move or back up your workspace.</p>' +
    '<div class="quick-actions"><button class="btn" data-action="export-json">Export data JSON</button>' +
    '<label class="btn" style="margin:0">Import data JSON<input type="file" id="importFile" accept="application/json,.json" hidden></label>' +
    '<button class="btn btn-danger" data-action="reset-demo">Reset demo data</button></div>' +
    '<p class="small muted">No API keys or external integration settings exist in ProposalPilot — by design.</p></section></div>';
  }

  /* ---------- Documentation ---------- */
  function viewDocs() {
    return '<section class="card docs"><h2>How ProposalPilot works</h2>' +
    '<h3>Core workflow</h3><ol><li>Add an opportunity (or paste RFP text in Proposal Studio).</li>' +
    '<li>Extract requirements and confirm them into the compliance checklist.</li>' +
    '<li>Link documents / completed sections, assign owners and due dates.</li>' +
    '<li>Generate section drafts from templates, edit them, save to the opportunity.</li>' +
    '<li>Watch readiness climb, record submission manually, review pipeline reports.</li></ol>' +
    '<h3>Opportunity management</h3><p>Statuses: New → Screening → Drafting → Review → Submitted → Won/Lost. ' +
    'Every status change is recorded with a timestamp and note. Submitted/Won cannot return to Drafting without a correction note. ' +
    'Pipeline value counts Screening + Drafting + Review + Submitted; Won/Lost are excluded.</p>' +
    '<h3>RFP text parsing</h3><p>Paste announcement text in Proposal Studio → RFP Text Parser. Local keyword matching and ' +
    'regular expressions extract donor, value, deadline, sector tags, eligibility lines and required documents, with confidence notes. ' +
    'Missing fields are flagged for manual review, never invented. Use “Use in Opportunity” to prefill the form or “Create Requirements” ' +
    'to turn eligibility/document items into checklist rows — only after you review them.</p>' +
    '<h3>Compliance &amp; readiness</h3><p>Readiness = (Met + 0.5 × Partial) ÷ Total × 100. A Met requirement must link to a ' +
    'document or a completed section, so the score reflects evidence, not optimism.</p>' +
    '<h3>Proposal Studio templates</h3><p>Eight section types, three template variants each, three tones. Drafts use only your saved ' +
    'opportunity/organization facts and your key points; gaps appear as [ADD: …]. Regenerate for another template, edit, copy, or save ' +
    'the draft to a section. Drafts never save or send automatically.</p>' +
    '<h3>Document expiry</h3><p>Documents are tracked by name, category and dates only — nothing is uploaded or verified. ' +
    'Status is calculated: Expired (past expiry), Expiring Soon (within 30 days), otherwise Valid.</p>' +
    '<h3>Team assignments</h3><p>Assign sections and requirements to team members with due dates; they appear as tasks in ' +
    'Team &amp; Tasks, overdue ones clearly marked. Reminders are generated locally for you to copy and send yourself.</p>' +
    '<h3>Data storage &amp; manual limitations</h3><p>Everything is stored in this browser (localStorage). There is no donor-portal, ' +
    'email or submission integration: RFP text is pasted manually, submission statuses are recorded manually, and reminders are copied manually.</p>' +
    '<h3>Verify dashboard totals</h3><p>With fresh demo data: Active pipeline $445,000 · Submitted $40,000 · Won $65,000 · ' +
    'Average readiness (active) 78% · Deadlines within 14 days: 2 · Missing requirements (active): 5. ' +
    'The Health Check screen re-verifies these from the records.</p>' +
    '<h3>Export &amp; restore</h3><p>Reports/Settings → Export data JSON for a full backup; Import data JSON validates the file ' +
    'before replacing your workspace. CSV exports cover opportunities and requirements. Reset demo data restores the original records ' +
    'relative to today (Asia/Dhaka).</p></section>';
  }

  /* ---------- Health Check ---------- */
  function viewHealth() {
    var checks = [];
    function check(name, pass, detail) { checks.push({ name: name, result: pass ? 'PASS' : 'FAIL', detail: detail }); }
    function manual(name, detail) { checks.push({ name: name, result: 'MANUAL', detail: detail }); }
    var demoIds = ['O-2001','O-2002','O-2003','O-2004','O-2005'];
    var demoLoaded = demoIds.every(function (id) { return !!oppById(id); }) &&
      state.org.name === 'BrightPath Foundation';
    check('Demo data loaded', demoLoaded, demoLoaded ? 'BrightPath Foundation with O-2001…O-2005 present.' :
      'Demo records were changed or removed (use Settings → Reset demo data to restore).');
    var fresh = L.seedDemo(today);
    var ft = L.dashboardTotals(fresh, today);
    check('Dashboard totals verification (fresh demo seed)',
      ft.pipelineValue === 445000 && ft.submittedValue === 40000 && ft.wonValue === 65000 &&
      ft.averageReadiness === 78 && ft.deadlinesWithin14 === 2 && ft.missingRequirements === 5,
      'Pipeline ' + L.formatMoney(ft.pipelineValue) + ' · Submitted ' + L.formatMoney(ft.submittedValue) +
      ' · Won ' + L.formatMoney(ft.wonValue) + ' · Avg readiness ' + ft.averageReadiness +
      '% · Deadlines ≤14d ' + ft.deadlinesWithin14 + ' · Missing (active) ' + ft.missingRequirements);
    var storageOk = false;
    try { localStorage.setItem('proposalpilot-health', '1'); localStorage.removeItem('proposalpilot-health'); storageOk = true; } catch (e) {}
    check('Local storage availability', storageOk, storageOk ? 'localStorage read/write works in this browser.' : 'localStorage is unavailable; data will not persist.');
    var dataErrors = [];
    state.opportunities.forEach(function (o) {
      L.validateOpportunity(o).forEach(function (e) { dataErrors.push(o.id + ': ' + e); });
    });
    state.requirements.forEach(function (r) {
      L.validateRequirement(r, state).forEach(function (e) { dataErrors.push(r.id + ': ' + e); });
    });
    check('Opportunity & requirement data validation', dataErrors.length === 0,
      dataErrors.length ? dataErrors.slice(0, 4).join(' | ') : state.opportunities.length + ' opportunities and ' + state.requirements.length + ' requirements are valid.');
    var readinessOk = demoIds.every(function (id, i) {
      return L.readinessFor(fresh, id).pct === [75, 92, 100, 45, 100][i];
    });
    check('Readiness calculation validation', readinessOk, 'Demo readiness 75 / 92 / 100 / 45 / 100 recomputed from requirement statuses.');
    var gen = L.generateProposalSection({ opportunity: fresh.opportunities[0], org: fresh.org, section: 'Executive Summary', today: today });
    check('Proposal Studio availability', !!gen.text && gen.text.indexOf('[ADD:') !== -1,
      'Section generator produced a template draft with [ADD: …] markers locally.');
    var parsed = L.parseRfpText('The Global Education Fund invites proposals for youth digital skills training. ' +
      'Grants of up to $120,000 will be awarded. Applicants must be registered NGOs with at least 3 years of experience. ' +
      'Required documents: registration certificate, latest audit report, and organization profile. Submission deadline: 12 January 2027.');
    check('RFP parser availability', parsed.donor === 'Global Education Fund' && parsed.value === 120000 &&
      parsed.deadline === '2027-01-12' && parsed.requiredDocuments.length === 3,
      'Example extraction: ' + parsed.donor + ' · ' + L.formatMoney(parsed.value || 0) + ' · ' + L.formatDate(parsed.deadline));
    manual('Responsive layout verification', 'Resize to phone width (<768px) and desktop (≥1024px): single-column stacked cards with large tap targets on mobile, sidebar + multi-column grids on desktop, no horizontal scrolling. Requires visual confirmation.');
    manual('Dark mode & deadline badges', 'Toggle dark mode in Settings/top bar and confirm it is remembered after reload; check amber (≤ warning window) and coral (overdue) deadline badges. Requires visual confirmation.');
    return '<section class="card"><h2>Health check</h2>' +
    '<p class="muted small">Automatically verifiable checks run live against the actual code and data. Visual checks are honestly marked as requiring manual verification.</p>' +
    '<div class="table-wrap"><table style="min-width:0"><thead><tr><th>Check</th><th>Result</th><th>Detail</th></tr></thead><tbody>' +
    checks.map(function (c) {
      var cls = c.result === 'PASS' ? 'check-pass' : c.result === 'FAIL' ? 'check-fail' : 'check-manual';
      var label = c.result === 'MANUAL' ? 'MANUAL VERIFICATION' : c.result;
      return '<tr><td><strong>' + esc(c.name) + '</strong></td><td class="' + cls + '">' + label + '</td><td>' + esc(c.detail) + '</td></tr>';
    }).join('') + '</tbody></table></div></section>';
  }

  /* ---------- routing ---------- */
  var NAV = [
    ['dashboard', 'Dashboard', '▦'], ['opportunities', 'Opportunities', '◎'],
    ['studio', 'Proposal Studio', '✎'], ['documents', 'Documents', '▤'],
    ['team', 'Team & Tasks', '☺'], ['reports', 'Reports', '▥'],
    ['settings', 'Settings', '⚙'], ['docs', 'Documentation', '☰'], ['health', 'Health Check', '✓']
  ];
  var TITLES = {
    dashboard: ['Dashboard', 'Pipeline, deadlines and readiness at a glance'],
    opportunities: ['Opportunities', 'Grants, RFPs and tenders in one pipeline'],
    opportunity: ['Opportunity Detail', 'Compliance checklist, sections and history'],
    studio: ['Proposal Studio', 'Local templates, parsing and scoring — no external AI'],
    documents: ['Documents', 'Tracked by name and expiry date only'],
    team: ['Team & Tasks', 'Assignments, owners and due dates'],
    reports: ['Reports', 'Recomputed from saved data · CSV / JSON export'],
    settings: ['Settings', 'Organization profile, preferences and data'],
    docs: ['Documentation', 'Workflow, rules and honest limitations'],
    health: ['Health Check', 'Real pass/fail checks, manual checks labelled']
  };
  function parseHash() {
    var hash = location.hash.replace(/^#\/?/, '') || 'dashboard';
    var parts = hash.split('?');
    var path = parts[0].split('/').filter(Boolean);
    var params = {};
    (parts[1] || '').split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('=');
      params[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
    });
    return { route: path[0] || 'dashboard', arg: path[1] ? decodeURIComponent(path[1]) : null, params: params };
  }
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.settings.theme || 'light');
    document.getElementById('themeBtn').textContent =
      state.settings.theme === 'dark' ? 'Light mode' : 'Dark mode';
  }
  function render() {
    var r = parseHash();
    var nav = document.getElementById('mainNav');
    nav.innerHTML = NAV.map(function (n) {
      var active = r.route === n[0] || (r.route === 'opportunity' && n[0] === 'opportunities');
      return '<a href="#/' + n[0] + '" class="' + (active ? 'active' : '') + '"><span aria-hidden="true">' + n[2] + '</span>' + n[1] + '</a>';
    }).join('');
    var title = TITLES[r.route] || TITLES.dashboard;
    document.getElementById('pageTitle').textContent = title[0];
    document.getElementById('pageSub').textContent = title[1];
    document.getElementById('todayChip').textContent = L.formatDate(today) + ' · Asia/Dhaka';
    applyTheme();
    var html;
    if (r.route === 'opportunities') {
      if (r.params.filter === 'active') { oppFilters.activeOnly = true; oppFilters.missingOnly = false; }
      if (r.params.filter === 'missing') { oppFilters.missingOnly = true; oppFilters.activeOnly = false; }
      if (r.params.status) oppFilters.status = r.params.status;
      if (r.params.sort) oppFilters.sort = r.params.sort;
      html = viewOpportunities();
    } else if (r.route === 'opportunity') html = viewOpportunity(r.arg);
    else if (r.route === 'studio') html = viewStudio(r.params);
    else if (r.route === 'documents') {
      if (r.params.filter === 'expiring') docFilters.expiringOnly = true;
      html = viewDocuments();
    } else if (r.route === 'team') html = viewTeam();
    else if (r.route === 'reports') html = viewReports();
    else if (r.route === 'settings') html = viewSettings();
    else if (r.route === 'docs') html = viewDocs();
    else if (r.route === 'health') html = viewHealth();
    else html = viewDashboard();
    document.getElementById('app').innerHTML = html;
    bindView(r);
    document.getElementById('sidebar').classList.remove('open');
    if (r.params.new === '1' && r.route === 'opportunities') openOppModal(null);
    if (r.params.new === '1' && r.route === 'documents') openDocModal(null);
  }
  function bindView(r) {
    document.querySelectorAll('[data-filter]').forEach(function (el) {
      el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', function () {
        oppFilters[el.getAttribute('data-filter')] = el.value;
        var pos = el.selectionStart;
        render();
        var again = document.querySelector('[data-filter="' + el.getAttribute('data-filter') + '"]');
        if (again && el.tagName === 'INPUT') { again.focus(); again.setSelectionRange(pos, pos); }
      });
    });
    document.querySelectorAll('[data-doc-filter]').forEach(function (el) {
      el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', function () {
        docFilters[el.getAttribute('data-doc-filter')] = el.value;
        var pos = el.selectionStart;
        render();
        var again = document.querySelector('[data-doc-filter="' + el.getAttribute('data-doc-filter') + '"]');
        if (again && el.tagName === 'INPUT') { again.focus(); again.setSelectionRange(pos, pos); }
      });
    });
    document.querySelectorAll('[data-req-status]').forEach(function (el) {
      el.addEventListener('change', function () {
        var req = state.requirements.filter(function (x) { return x.id === el.getAttribute('data-req-status'); })[0];
        if (!req) return;
        var candidate = Object.assign({}, req, { status: el.value });
        var errors = L.validateRequirement(candidate, state);
        if (errors.length) { toast(errors[0]); render(); return; }
        req.status = el.value;
        var o = oppById(req.oppId); if (o) o.updatedAt = new Date().toISOString();
        save(); render();
        toast('Requirement marked ' + el.value + '. Readiness updated.');
      });
    });
    document.querySelectorAll('[data-section-status]').forEach(function (el) {
      el.addEventListener('change', function () {
        var s = state.sections.filter(function (x) { return x.id === el.getAttribute('data-section-status'); })[0];
        if (!s) return;
        s.status = el.value; save(); render();
        toast('Section marked ' + el.value + '.');
      });
    });
    document.querySelectorAll('[data-action-change="readiness-opp"]').forEach(function (el) {
      el.addEventListener('change', function () {
        location.hash = '#/studio?tool=readiness&opp=' + encodeURIComponent(el.value);
      });
    });
    var orgForm = document.getElementById('orgForm');
    if (orgForm) orgForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var d = {}; new FormData(orgForm).forEach(function (v, k) { d[k] = v; });
      state.org = { name: d.name.trim(), mission: d.mission.trim(),
        yearFounded: d.yearFounded ? Number(d.yearFounded) : '', pastResults: d.pastResults.trim() };
      save(); toast('Organization profile saved.');
    });
    var settingsForm = document.getElementById('settingsForm');
    if (settingsForm) settingsForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var d = {}; new FormData(settingsForm).forEach(function (v, k) { d[k] = v; });
      state.settings.currency = d.currency.trim() || '$';
      state.settings.warningDays = Math.max(1, Number(d.warningDays) || 14);
      state.settings.theme = d.theme;
      save(); render(); toast('Preferences saved.');
    });
    var importFile = document.getElementById('importFile');
    if (importFile) importFile.addEventListener('change', function () {
      var file = importFile.files[0];
      if (!file) return;
      file.text().then(function (text) {
        var data;
        try { data = JSON.parse(text); } catch (err) { toast('Import failed: file is not valid JSON.'); return; }
        var errors = L.validateImport(data);
        if (errors.length) { toast('Import rejected: ' + errors[0]); return; }
        confirmAction('Replace the current workspace with the imported data (' +
          data.opportunities.length + ' opportunities)? Export a backup first if unsure.',
          'Import and replace', function () {
            state = data; save(); render(); toast('Data imported successfully.');
          });
      });
    });
  }

  /* ---------- modal openers ---------- */
  function openOppModal(existing, prefill) {
    var body = oppForm(existing, prefill);
    if (existing) {
      body += '<div class="field"><label>Correction note (required if moving Submitted/Won back to Drafting)</label>' +
        '<input name="correctionNote" placeholder="Reason for the correction — recorded in status history"></div>';
    }
    openModal(existing ? 'Edit opportunity ' + existing.id : 'New opportunity', body, function (data) {
      if (existing) existing._prevStatus = existing.status;
      return saveOpportunity(existing, data);
    }, existing ? 'Save changes' : 'Create opportunity');
  }
  function openDocModal(existing) {
    openModal(existing ? 'Edit document' : 'Add document', docForm(existing), function (data) {
      if (!data.name.trim()) return ['Document name is required.'];
      var rec = { name: data.name.trim(), category: data.category, issueDate: data.issueDate, expiryDate: data.expiryDate };
      if (existing) Object.assign(existing, rec);
      else state.documents.push(Object.assign({ id: uid('D') }, rec));
      save(); render(); toast('Document saved (name & dates only — nothing uploaded).');
      return [];
    });
  }
  function openReqModal(existing, oppId) {
    openModal(existing ? 'Edit requirement' : 'Add requirement', reqForm(existing, oppId), function (data) {
      var rec = { oppId: oppId, text: data.text.trim(), category: data.category, status: data.status,
        linkedDocumentId: data.linkedDocumentId, linkedSectionId: data.linkedSectionId,
        ownerId: data.ownerId, note: data.note.trim(), dueDate: data.dueDate };
      var errors = L.validateRequirement(rec, state);
      if (errors.length) return errors;
      if (existing) Object.assign(existing, rec);
      else state.requirements.push(Object.assign({ id: uid('R') }, rec));
      var o = oppById(oppId); if (o) o.updatedAt = new Date().toISOString();
      save(); render(); toast('Requirement saved. Readiness updated.');
      return [];
    });
  }
  function openSectionModal(existing, oppId) {
    openModal(existing ? 'Edit section' : 'Add section', sectionForm(existing), function (data) {
      var rec = { oppId: oppId, title: data.title, ownerId: data.ownerId, status: data.status,
        dueDate: data.dueDate, content: data.content };
      if (existing) Object.assign(existing, rec);
      else state.sections.push(Object.assign({ id: uid('S') }, rec));
      save(); render(); toast('Section saved.');
      return [];
    });
  }
  function openMemberModal(existing) {
    openModal(existing ? 'Edit team member' : 'Add team member', memberForm(existing), function (data) {
      if (!data.name.trim()) return ['Name is required.'];
      var rec = { name: data.name.trim(), role: data.role, contact: data.contact.trim() };
      if (existing) Object.assign(existing, rec);
      else state.team.push(Object.assign({ id: uid('T') }, rec));
      save(); render(); toast('Team member saved.');
      return [];
    });
  }

  /* ---------- actions ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    var id = el.getAttribute('data-id');
    if (action === 'briefing') {
      var box = document.getElementById('briefingBox');
      box.innerHTML = '<section class="card" style="margin-bottom:16px"><h2>Daily Briefing</h2>' +
        '<div class="output" id="dashBriefing"></div>' +
        '<p style="margin:12px 0 0"><button class="btn btn-sm" data-action="copy-output" data-target="dashBriefing">Copy briefing</button></p></section>';
      document.getElementById('dashBriefing').textContent = L.generateDailyBriefing(state, today);
    }
    else if (action === 'copy-output') {
      var target = document.getElementById(el.getAttribute('data-target'));
      if (target) copyText(target.value != null && target.tagName === 'TEXTAREA' ? target.value : target.textContent, 'Output');
    }
    else if (action === 'new-opp') openOppModal(null);
    else if (action === 'edit-opp') openOppModal(oppById(id));
    else if (action === 'delete-opp') {
      var o = oppById(id);
      confirmAction('Delete opportunity "' + o.title + '" with its requirements, sections and history? This cannot be undone.',
        'Delete opportunity', function () {
          state.opportunities = state.opportunities.filter(function (x) { return x.id !== id; });
          state.requirements = state.requirements.filter(function (x) { return x.oppId !== id; });
          state.sections = state.sections.filter(function (x) { return x.oppId !== id; });
          state.statusEvents = state.statusEvents.filter(function (x) { return x.oppId !== id; });
          save(); location.hash = '#/opportunities'; render(); toast('Opportunity deleted.');
        });
    }
    else if (action === 'change-status') {
      var opp = oppById(id);
      var newStatus = document.getElementById('statusSelect').value;
      var note = document.getElementById('statusNote').value.trim();
      if (newStatus === opp.status) { toast('Status is already ' + newStatus + '.'); return; }
      var guard = statusGuard(opp, newStatus, note);
      if (guard) { toast(guard); return; }
      state.statusEvents.push({ id: uid('E'), oppId: opp.id, from: opp.status, to: newStatus,
        note: note || 'Status changed (recorded manually).', at: new Date().toISOString() });
      opp.status = newStatus; opp.updatedAt = new Date().toISOString();
      save(); render(); toast('Status recorded: now ' + newStatus + '.');
    }
    else if (action === 'clear-opp-filters') {
      oppFilters = { q: '', status: '', sector: '', sort: 'deadline', missingOnly: false, activeOnly: false };
      location.hash = '#/opportunities'; render();
    }
    else if (action === 'clear-doc-filters') {
      docFilters = { q: '', category: '', status: '', expiringOnly: false };
      location.hash = '#/documents'; render();
    }
    else if (action === 'new-req') openReqModal(null, id);
    else if (action === 'edit-req') {
      var req = state.requirements.filter(function (x) { return x.id === id; })[0];
      openReqModal(req, req.oppId);
    }
    else if (action === 'delete-req') {
      confirmAction('Delete this requirement? Readiness will recalculate.', 'Delete requirement', function () {
        state.requirements = state.requirements.filter(function (x) { return x.id !== id; });
        save(); render(); toast('Requirement deleted.');
      });
    }
    else if (action === 'new-section') openSectionModal(null, id);
    else if (action === 'edit-section') {
      var sec = state.sections.filter(function (x) { return x.id === id; })[0];
      openSectionModal(sec, sec.oppId);
    }
    else if (action === 'delete-section') {
      confirmAction('Delete this section and its saved draft?', 'Delete section', function () {
        state.sections = state.sections.filter(function (x) { return x.id !== id; });
        save(); render(); toast('Section deleted.');
      });
    }
    else if (action === 'new-doc') openDocModal(null);
    else if (action === 'edit-doc') openDocModal(state.documents.filter(function (x) { return x.id === id; })[0]);
    else if (action === 'delete-doc') {
      var doc = state.documents.filter(function (x) { return x.id === id; })[0];
      confirmAction('Delete document record "' + doc.name + '"? Requirements linked to it will need re-linking before they can stay Met.',
        'Delete document', function () {
          state.documents = state.documents.filter(function (x) { return x.id !== id; });
          save(); render(); toast('Document record deleted.');
        });
    }
    else if (action === 'new-member') openMemberModal(null);
    else if (action === 'edit-member') openMemberModal(state.team.filter(function (x) { return x.id === id; })[0]);
    else if (action === 'delete-member') {
      var member = state.team.filter(function (x) { return x.id === id; })[0];
      confirmAction('Delete team member "' + member.name + '"? Their assignments will become Unassigned.',
        'Delete member', function () {
          state.team = state.team.filter(function (x) { return x.id !== id; });
          state.sections.forEach(function (s) { if (s.ownerId === id) s.ownerId = ''; });
          state.requirements.forEach(function (r) { if (r.ownerId === id) r.ownerId = ''; });
          save(); render(); toast('Team member deleted.');
        });
    }
    else if (action === 'complete-task') {
      var kind = el.getAttribute('data-kind');
      if (kind === 'section') {
        var s2 = state.sections.filter(function (x) { return x.id === id; })[0];
        if (s2) { s2.status = 'Completed'; save(); render(); toast('Section marked Completed.'); }
      } else {
        var r2 = state.requirements.filter(function (x) { return x.id === id; })[0];
        if (r2) openReqModal(r2, r2.oppId);
      }
    }
    else if (action === 'studio-tool') {
      studioState.tool = el.getAttribute('data-tool');
      location.hash = '#/studio?tool=' + studioState.tool;
      render();
    }
    else if (action === 'generate-section') { studioState.variant = 0; runGenerateSection(); }
    else if (action === 'regenerate-section') { studioState.variant++; runGenerateSection(); }
    else if (action === 'save-draft') {
      var text = document.getElementById('genOutput').value.trim();
      if (!text) { toast('Generate or write a draft first — nothing was saved.'); return; }
      var oppId = document.getElementById('genOpp').value;
      var title = document.getElementById('genSection').value;
      var existingSec = state.sections.filter(function (x) { return x.oppId === oppId && x.title === title; })[0];
      if (existingSec) { existingSec.content = text; if (existingSec.status === 'Not Started') existingSec.status = 'Drafting'; }
      else state.sections.push({ id: uid('S'), oppId: oppId, title: title, ownerId: '', status: 'Drafting', dueDate: '', content: text });
      save(); toast('Draft saved to ' + title + ' on ' + oppId + '. Review it in the opportunity before use.');
    }
    else if (action === 'rfp-example') {
      document.getElementById('rfpText').value =
        'The Global Education Fund invites proposals for youth digital skills training. ' +
        'Grants of up to $120,000 will be awarded. Applicants must be registered NGOs with at least 3 years of experience. ' +
        'Required documents: registration certificate, latest audit report, and organization profile. ' +
        'Submission deadline: 12 January 2027.';
    }
    else if (action === 'parse-rfp') {
      var rfp = document.getElementById('rfpText').value;
      if (!rfp.trim()) { toast('Paste RFP text first, or load the example.'); return; }
      if (rfp.length > L.RFP_MAX_LENGTH) { toast('RFP text is too long (max ' + L.RFP_MAX_LENGTH + ' characters).'); return; }
      studioState.parsed = L.parseRfpText(rfp);
      document.getElementById('parseResult').innerHTML = renderParseResult(studioState.parsed);
    }
    else if (action === 'use-in-opportunity') {
      var p = studioState.parsed;
      if (!p) { toast('Extract fields first, review them, then use this action.'); return; }
      openOppModal(null, {
        title: '', donor: p.donor || '', sector: p.sectors[0] || '',
        value: p.value != null ? p.value : '', deadline: p.deadline || '', status: 'Screening',
        summary: (p.sectors.length ? 'Sectors: ' + p.sectors.join(' / ') + '. ' : '') +
          (p.eligibility.length ? 'Eligibility: ' + p.eligibility.join('; ') + '.' : '')
      });
    }
    else if (action === 'create-requirements') {
      var p2 = studioState.parsed;
      if (!p2) { toast('Extract fields first, review them, then create requirements.'); return; }
      var targetId = document.getElementById('parseTargetOpp').value;
      var items = p2.eligibility.map(function (x) { return { text: x, category: 'Eligibility' }; })
        .concat(p2.requiredDocuments.map(function (x) { return { text: x + ' attached', category: 'Document' }; }));
      if (!items.length) { toast('No eligibility or document items were extracted.'); return; }
      confirmAction('Create ' + items.length + ' Missing requirement(s) on ' + targetId + ' from the reviewed extraction?',
        'Create requirements', function () {
          items.forEach(function (item) {
            state.requirements.push({ id: uid('R'), oppId: targetId, text: item.text, category: item.category,
              status: 'Missing', linkedDocumentId: '', linkedSectionId: '', ownerId: '', note: 'Created from pasted RFP text (reviewed).', dueDate: '' });
          });
          save(); toast(items.length + ' requirement(s) created on ' + targetId + '.');
          location.hash = '#/opportunity/' + encodeURIComponent(targetId);
        });
    }
    else if (action === 'generate-compliance') {
      document.getElementById('compOutput').value =
        L.generateComplianceSummary(state, document.getElementById('compOpp').value, today);
    }
    else if (action === 'generate-reminder') {
      var m = state.team.filter(function (x) { return x.id === document.getElementById('remMember').value; })[0];
      var ro = oppById(document.getElementById('remOpp').value);
      document.getElementById('remOutput').value = L.generateReminder({
        kind: document.getElementById('remKind').value, member: m, opportunity: ro,
        item: document.getElementById('remItem').value.trim(),
        dueDate: document.getElementById('remDue').value,
        readinessPct: ro ? L.readinessFor(state, ro.id).pct : null, today: today
      });
    }
    else if (action === 'generate-briefing') {
      document.getElementById('briefOutput').value = L.generateDailyBriefing(state, today);
    }
    else if (action === 'export-opps-csv') {
      download('proposalpilot-opportunities.csv', L.toCsv(
        ['ID', 'Title', 'Donor', 'Sector', 'Value', 'Deadline', 'Status', 'Readiness %', 'Missing requirements'],
        state.opportunities.map(function (o) {
          var rr = L.readinessFor(state, o.id);
          return [o.id, o.title, o.donor, o.sector, o.value, o.deadline, o.status, rr.pct, rr.missing];
        })), 'text/csv');
      toast('Opportunities CSV downloaded.');
    }
    else if (action === 'export-reqs-csv') {
      download('proposalpilot-requirements.csv', L.toCsv(
        ['Opportunity ID', 'Opportunity', 'Requirement', 'Category', 'Status', 'Owner', 'Due date', 'Linked document', 'Linked section'],
        state.requirements.map(function (req) {
          var oo = oppById(req.oppId);
          return [req.oppId, oo ? oo.title : '', req.text, req.category, req.status,
            memberName(req.ownerId), req.dueDate, docName(req.linkedDocumentId), sectionTitle(req.linkedSectionId)];
        })), 'text/csv');
      toast('Requirements CSV downloaded.');
    }
    else if (action === 'export-json') {
      download('proposalpilot-data.json', JSON.stringify(state, null, 2), 'application/json');
      toast('Full data JSON downloaded.');
    }
    else if (action === 'reset-demo') {
      confirmAction('Reset to the original BrightPath Foundation demo data (deadlines relative to today, Asia/Dhaka)? Your current workspace will be replaced.',
        'Reset demo data', function () {
          state = L.seedDemo(today); save(); render();
          toast('Demo data restored: pipeline $445,000 · avg readiness 78%.');
        });
    }
  });

  document.getElementById('menuBtn').addEventListener('click', function () {
    document.getElementById('sidebar').classList.toggle('open');
  });
  document.getElementById('themeBtn').addEventListener('click', function () {
    state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
    save(); applyTheme();
  });
  window.addEventListener('hashchange', render);
  render();
})();
