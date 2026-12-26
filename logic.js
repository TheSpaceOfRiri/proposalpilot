/* ProposalPilot — local smart-automation logic.
   Everything here runs locally in the browser (or Node for tests).
   No external AI APIs, no API keys, no network calls: rule-based
   templates, keyword matching, regular expressions and calculations. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.PPLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STATUSES = ['New', 'Screening', 'Drafting', 'Review', 'Submitted', 'Won', 'Lost'];
  var ACTIVE_STATUSES = ['Screening', 'Drafting', 'Review', 'Submitted'];
  var REQ_CATEGORIES = ['Eligibility', 'Document', 'Proposal Section', 'Budget', 'Deadline Rule', 'Other'];
  var REQ_STATUSES = ['Met', 'Partial', 'Missing'];
  var DOC_CATEGORIES = ['Registration', 'Audit', 'Tax', 'Profile', 'Past Report', 'Policy', 'Other'];
  var ROLES = ['Proposal Lead', 'Writer', 'Finance', 'Reviewer', 'Coordinator'];
  var SECTION_TYPES = ['Executive Summary', 'Problem Statement', 'Objectives',
    'Methodology / Approach', 'Budget Narrative', 'Monitoring & Evaluation',
    'Sustainability', 'Organization Capacity'];
  var SECTION_STATUSES = ['Not Started', 'Drafting', 'In Review', 'Completed'];
  var TONES = ['Formal', 'Persuasive', 'Concise'];
  var RFP_MAX_LENGTH = 20000;

  /* ---------- dates (Asia/Dhaka) ---------- */
  function todayDhaka(now) {
    var d = now || new Date();
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(d);
    } catch (e) { return d.toISOString().slice(0, 10); }
  }
  function addDays(iso, n) {
    var p = iso.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
    return d.toISOString().slice(0, 10);
  }
  function daysBetween(fromIso, toIso) {
    var a = Date.parse(fromIso + 'T00:00:00Z'), b = Date.parse(toIso + 'T00:00:00Z');
    return Math.round((b - a) / 86400000);
  }
  var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  function formatDate(iso) {
    if (!iso) return '—';
    var p = iso.split('-').map(Number);
    if (p.length !== 3 || !p[0]) return String(iso);
    return p[2] + ' ' + MONTHS[p[1] - 1] + ' ' + p[0];
  }
  function deadlineLabel(iso, today) {
    if (!iso) return 'No deadline';
    var d = daysBetween(today, iso);
    var when = d < 0 ? Math.abs(d) + (Math.abs(d) === 1 ? ' day overdue' : ' days overdue')
      : d === 0 ? 'due today' : d === 1 ? '1 day left' : d + ' days left';
    return formatDate(iso) + ' · ' + when;
  }
  function formatMoney(n, symbol) {
    var v = Number(n) || 0;
    return (symbol || '$') + v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  }
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------- readiness & totals ---------- */
  function calculateReadiness(requirements) {
    var total = requirements.length;
    var met = requirements.filter(function (r) { return r.status === 'Met'; }).length;
    var partial = requirements.filter(function (r) { return r.status === 'Partial'; }).length;
    var missing = requirements.filter(function (r) { return r.status === 'Missing'; }).length;
    var pct = total === 0 ? 0 : Math.round(((met + 0.5 * partial) / total) * 100);
    return { total: total, met: met, partial: partial, missing: missing, pct: pct };
  }
  function reqsFor(state, oppId) {
    return state.requirements.filter(function (r) { return r.oppId === oppId; });
  }
  function readinessFor(state, oppId) { return calculateReadiness(reqsFor(state, oppId)); }
  function isActive(opp) { return ACTIVE_STATUSES.indexOf(opp.status) !== -1; }

  function dashboardTotals(state, today) {
    var active = state.opportunities.filter(isActive);
    var pipeline = active.reduce(function (s, o) { return s + (Number(o.value) || 0); }, 0);
    var submitted = state.opportunities.filter(function (o) { return o.status === 'Submitted'; })
      .reduce(function (s, o) { return s + (Number(o.value) || 0); }, 0);
    var won = state.opportunities.filter(function (o) { return o.status === 'Won'; })
      .reduce(function (s, o) { return s + (Number(o.value) || 0); }, 0);
    var avg = active.length === 0 ? 0 : Math.round(active.reduce(function (s, o) {
      return s + readinessFor(state, o.id).pct;
    }, 0) / active.length);
    var deadlines14 = active.filter(function (o) {
      if (!o.deadline) return false;
      var d = daysBetween(today, o.deadline);
      return d >= 0 && d <= 14;
    }).length;
    var activeIds = active.map(function (o) { return o.id; });
    var missingActive = state.requirements.filter(function (r) {
      return r.status === 'Missing' && activeIds.indexOf(r.oppId) !== -1;
    }).length;
    var expiring = state.documents.filter(function (doc) {
      return documentStatus(doc, today) === 'Expiring Soon';
    }).length;
    return {
      activeCount: active.length, pipelineValue: pipeline, submittedValue: submitted,
      wonValue: won, averageReadiness: avg, deadlinesWithin14: deadlines14,
      missingRequirements: missingActive, expiringDocuments: expiring
    };
  }

  function documentStatus(doc, today) {
    if (!doc.expiryDate) return 'Valid';
    var d = daysBetween(today, doc.expiryDate);
    if (d < 0) return 'Expired';
    if (d <= 30) return 'Expiring Soon';
    return 'Valid';
  }

  /* ---------- validation ---------- */
  function validateOpportunity(o) {
    var errors = [];
    if (!o.title || !String(o.title).trim()) errors.push('Title is required.');
    if (!o.donor || !String(o.donor).trim()) errors.push('Donor / issuing organization is required.');
    if (o.value === '' || o.value == null || isNaN(Number(o.value))) errors.push('Value must be a number.');
    else if (Number(o.value) < 0) errors.push('Opportunity value cannot be negative.');
    if (!o.deadline) errors.push('Deadline is required.');
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(o.deadline)) errors.push('Deadline must be a valid date.');
    if (STATUSES.indexOf(o.status) === -1) errors.push('Status is not recognised.');
    return errors;
  }
  function validateRequirement(r, state) {
    var errors = [];
    if (!r.text || !String(r.text).trim()) errors.push('Requirement text is required.');
    if (REQ_CATEGORIES.indexOf(r.category) === -1) errors.push('Category is not recognised.');
    if (REQ_STATUSES.indexOf(r.status) === -1) errors.push('Status is not recognised.');
    if (r.status === 'Met') {
      var linkedDoc = r.linkedDocumentId && state.documents.some(function (d) { return d.id === r.linkedDocumentId; });
      var linkedSection = r.linkedSectionId && state.sections.some(function (s) {
        return s.id === r.linkedSectionId && s.status === 'Completed';
      });
      if (!linkedDoc && !linkedSection) {
        errors.push('A requirement marked Met must link to a document or a completed proposal section.');
      }
    }
    return errors;
  }
  function validateImport(data) {
    var errors = [];
    if (!data || typeof data !== 'object' || Array.isArray(data)) return ['Imported file is not a ProposalPilot data object.'];
    ['opportunities', 'requirements', 'documents', 'team', 'sections', 'statusEvents'].forEach(function (k) {
      if (!Array.isArray(data[k])) errors.push('Missing or invalid "' + k + '" list.');
    });
    if (!data.org || typeof data.org !== 'object') errors.push('Missing organization profile.');
    if (errors.length) return errors;
    data.opportunities.forEach(function (o, i) {
      validateOpportunity(o).forEach(function (e) { errors.push('Opportunity ' + (i + 1) + ': ' + e); });
      if (!o.id) errors.push('Opportunity ' + (i + 1) + ' has no ID.');
    });
    data.documents.forEach(function (d, i) {
      if (!d.name) errors.push('Document ' + (i + 1) + ' has no name.');
    });
    data.team.forEach(function (m, i) {
      if (!m.name) errors.push('Team member ' + (i + 1) + ' has no name.');
    });
    return errors;
  }

  /* ---------- RFP text parser (local rules) ---------- */
  var DOC_KEYWORDS = [
    [/registration certificate|certificate of registration/i, 'Registration certificate'],
    [/audit(ed)? (report|statement|financial)/i, 'Audit report'],
    [/tax (certificate|return|identification|id)/i, 'Tax certificate'],
    [/bank statement/i, 'Bank statement'],
    [/\bcvs?\b|curriculum vitae|résumé|resume/i, 'CV'],
    [/organi[sz]ation(al)? profile/i, 'Organization profile'],
    [/annual report/i, 'Annual report'],
    [/budget (sheet|template|breakdown)/i, 'Budget sheet'],
    [/concept note/i, 'Concept note'],
    [/letter of (support|intent|commitment)/i, 'Letter of support'],
    [/memorandum of understanding|\bmou\b/i, 'Memorandum of understanding'],
    [/trade licen[cs]e/i, 'Trade license'],
    [/passport|national id/i, 'National ID / passport copy']
  ];
  var SECTOR_KEYWORDS = [
    [/\beducation|school|student|learning|literacy\b/i, 'Education'],
    [/\byouth|young people|adolescent\b/i, 'Youth'],
    [/\bdigital|ict|technology|software|internet\b/i, 'Digital'],
    [/\bwater|sanitation|hygiene|wash\b/i, 'Water & Sanitation'],
    [/\bhealth|clinic|nutrition|medical\b/i, 'Health'],
    [/\bclimate|environment|resilience|carbon\b/i, 'Climate'],
    [/\blivelihood|entrepreneur|microgrant|income|employment\b/i, 'Livelihoods'],
    [/\bwomen|gender|girls\b/i, 'Women & Gender'],
    [/\bagriculture|farm|crop|food security\b/i, 'Agriculture']
  ];
  var MONTH_NAMES = { january:1, february:2, march:3, april:4, may:5, june:6, july:7,
    august:8, september:9, october:10, november:11, december:12,
    jan:1, feb:2, mar:3, apr:4, jun:6, jul:7, aug:8, sep:9, sept:9, oct:10, nov:11, dec:12 };
  function isoDate(y, m, d) {
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  function parseRfpText(text) {
    var out = {
      donor: null, value: null, deadline: null, sectors: [], eligibility: [],
      requiredDocuments: [], missingFields: [], confidenceNotes: []
    };
    if (!text || !String(text).trim()) {
      out.missingFields = ['Donor', 'Value', 'Deadline', 'Sector', 'Eligibility', 'Required documents'];
      out.confidenceNotes.push('No text was provided. Paste RFP text or enter details manually.');
      return out;
    }
    var t = String(text).slice(0, RFP_MAX_LENGTH);

    var donorMatch = t.match(/(?:^|\n)\s*(?:[Tt]he\s+)?([A-Z][A-Za-z&'’.\- ]{2,60}?)\s+(?:invites|announces|seeks|requests|is calling|calls for)\b/)
      || t.match(/(?:issued by|funded by|donor[:\s]+|organizer[:\s]+|organisation[:\s]+|organization[:\s]+)\s*([A-Z][A-Za-z&'’.\- ]{2,60}?)(?:[.,\n]|$)/i);
    if (donorMatch) {
      out.donor = donorMatch[1].trim().replace(/\s+/g, ' ');
      out.confidenceNotes.push('Donor matched from an "invites/announces" phrase — please confirm.');
    }

    var money = t.match(/\$\s?([\d,]+(?:\.\d+)?)\s*(million|thousand|k)?/i)
      || t.match(/(?:USD|US\$)\s?([\d,]+(?:\.\d+)?)\s*(million|thousand|k)?/i);
    if (money) {
      var v = parseFloat(money[1].replace(/,/g, ''));
      if (/million/i.test(money[2] || '')) v *= 1000000;
      else if (/thousand|k/i.test(money[2] || '')) v *= 1000;
      out.value = Math.round(v);
      out.confidenceNotes.push('Value matched from the first money amount in the text — check whether it is a ceiling or a total budget.');
    }

    var dm = t.match(/(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{4})/i)
      || t.match(/(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i)
      || t.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (dm) {
      if (/^\d{4}$/.test(dm[1]) && dm[2] && /^\d{2}$/.test(dm[2])) out.deadline = isoDate(+dm[1], +dm[2], +dm[3]);
      else if (/^\d{1,2}$/.test(dm[1])) out.deadline = isoDate(+dm[3], MONTH_NAMES[dm[2].toLowerCase()], +dm[1]);
      else out.deadline = isoDate(+dm[3], MONTH_NAMES[dm[1].toLowerCase()], +dm[2]);
      out.confidenceNotes.push('Deadline matched from a written date — confirm it is the submission deadline, not another date.');
    }

    SECTOR_KEYWORDS.forEach(function (pair) {
      if (pair[0].test(t) && out.sectors.indexOf(pair[1]) === -1) out.sectors.push(pair[1]);
    });
    if (out.sectors.length) out.confidenceNotes.push('Sector tags matched by keywords — remove any that do not fit.');

    var sentences = t.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/);
    sentences.forEach(function (s) {
      var clean = s.trim().replace(/\.$/, '');
      if (/\b(must|required|eligible|at least|minimum)\b/i.test(clean) &&
          !/required documents/i.test(clean) && clean.length > 12) {
        var years = clean.match(/at least\s+(\d+)\s+years?(?:\s+of)?\s*(experience)?/i);
        var ngo = /registered\s+(ngo|non-?profit|organi[sz]ation)/i.test(clean);
        if (ngo) out.eligibility.push('Registered NGO');
        if (years) out.eligibility.push('at least ' + years[1] + ' years of experience');
        if (!ngo && !years) out.eligibility.push(clean);
      }
    });
    out.eligibility = out.eligibility.filter(function (v, i, a) { return a.indexOf(v) === i; });

    DOC_KEYWORDS.forEach(function (pair) {
      if (pair[0].test(t) && out.requiredDocuments.indexOf(pair[1]) === -1) {
        out.requiredDocuments.push(pair[1]);
      }
    });

    if (!out.donor) out.missingFields.push('Donor');
    if (out.value == null) out.missingFields.push('Value');
    if (!out.deadline) out.missingFields.push('Deadline');
    if (!out.sectors.length) out.missingFields.push('Sector');
    if (!out.eligibility.length) out.missingFields.push('Eligibility');
    if (!out.requiredDocuments.length) out.missingFields.push('Required documents');
    if (out.missingFields.length) {
      out.confidenceNotes.push('Not found in the text (marked for manual review, never invented): ' +
        out.missingFields.join(', ') + '.');
    }
    return out;
  }

  /* ---------- proposal section generator (templates) ---------- */
  function yearsOperating(org, today) {
    if (!org || !org.yearFounded) return null;
    var y = Number(String(today).slice(0, 4)) - Number(org.yearFounded);
    return y >= 0 ? y : null;
  }
  var SECTION_TEMPLATES = {
    'Executive Summary': [
      '{org} proposes "{title}", a {sector} initiative submitted to {donor}. {missionSentence} This proposal requests {value} to deliver measurable results for the communities we serve. {keyPoints} [ADD: one sentence on the main outcome and who benefits]',
      'This proposal from {org} responds to {donor}\'s call under "{title}". Working in {sector}, we request {value} to [ADD: state the core activity in one line]. {missionSentence} {keyPoints}',
      '{title} — {org} seeks {value} from {donor} for work in {sector}. {missionSentence} [ADD: headline result you commit to] {keyPoints}'
    ],
    'Problem Statement': [
      'Communities in our working area face persistent challenges in {sector}. [ADD: describe the specific problem with a source or local observation] Without intervention, [ADD: consequence for the target group]. {keyPoints} This proposal, "{title}", is designed to address that gap.',
      'The problem this proposal addresses is clear: [ADD: one-paragraph problem description]. {org} has observed this directly through [ADD: how you know — field visits, partner reports, or data you hold]. {keyPoints}',
      'In {sector}, [ADD: target group] continue to face [ADD: barrier]. {keyPoints} "{title}" responds to this need with a focused, practical intervention.'
    ],
    'Objectives': [
      'The overall objective of "{title}" is [ADD: overall objective in one sentence]. Specific objectives: (1) [ADD: objective 1]; (2) [ADD: objective 2]; (3) [ADD: objective 3]. Each objective is measurable and time-bound within the project period. {keyPoints}',
      '"{title}" will pursue three objectives: [ADD: objective 1]; [ADD: objective 2]; and [ADD: objective 3]. Progress against each will be tracked through the indicators in the Monitoring & Evaluation section. {keyPoints}',
      'Objectives — Overall: [ADD: overall objective]. Specific: [ADD: list 2–4 specific, measurable objectives]. {keyPoints}'
    ],
    'Methodology / Approach': [
      '{org} will implement "{title}" in phases: (1) inception and community engagement; (2) [ADD: main delivery activities]; (3) monitoring, learning and close-out. Activities are sequenced so that [ADD: why this order works]. {keyPoints} Risks will be managed through [ADD: main risk mitigation].',
      'Our approach combines [ADD: approach element 1] with [ADD: approach element 2]. {org} will work directly with [ADD: community or partner groups you have actually agreed with]. {keyPoints}',
      'Methodology: Phase 1 — [ADD: phase 1]. Phase 2 — [ADD: phase 2]. Phase 3 — [ADD: phase 3]. {keyPoints} Safeguarding and inclusion are built into every phase: [ADD: how].'
    ],
    'Budget Narrative': [
      'The total request to {donor} is {value}. Funds will be allocated across [ADD: main budget lines, e.g. personnel, activities, equipment, monitoring]. Each line is costed from [ADD: basis of costing, e.g. current salary scales or supplier quotations]. {keyPoints} {org} will report expenditure against this budget [ADD: reporting frequency].',
      'Budget summary for "{title}": {value} requested from {donor}. The largest cost drivers are [ADD: top 2–3 budget lines and why]. Administrative costs are kept to [ADD: percentage or amount from your actual budget]. {keyPoints}',
      'We request {value}. [ADD: table or list of budget lines with amounts from your prepared budget] Costs reflect [ADD: value-for-money note based on real quotations or past spending]. {keyPoints}'
    ],
    'Monitoring & Evaluation': [
      '{org} will track progress on "{title}" against [ADD: 3–5 indicators]. Data will be collected through [ADD: tools, e.g. attendance records, surveys, field visits] at [ADD: frequency]. Findings will be reviewed with [ADD: who reviews] and used to adjust activities. {keyPoints}',
      'Monitoring plan: baseline at start, [ADD: mid-point check], and endline review. Indicators: [ADD: indicator list]. Responsibility sits with [ADD: role or named staff member]. {keyPoints}',
      'We will measure [ADD: outcome indicators] and report to {donor} [ADD: reporting schedule]. [ADD: how beneficiary feedback will be collected] {keyPoints}'
    ],
    'Sustainability': [
      'After "{title}" ends, results will be sustained through [ADD: sustainability mechanism, e.g. trained community volunteers, local ownership, follow-on funding you are pursuing]. {org}\'s ongoing presence in the area supports continuity: {missionSentence} {keyPoints}',
      'Sustainability rests on three elements: [ADD: element 1]; [ADD: element 2]; and [ADD: element 3]. Recurrent costs after the grant period are [ADD: honest estimate or "minimal because…"]. {keyPoints}',
      'We design for continuity from day one: [ADD: how assets, skills or systems remain with the community]. {keyPoints}'
    ],
    'Organization Capacity': [
      '{org} has operated since {founded}{yearsPhrase}. {missionSentence} {pastResults} Our team includes [ADD: key staff roles relevant to this proposal]. Financial management follows [ADD: your actual finance policy or audit arrangement]. {keyPoints}',
      'About {org}: founded in {founded}{yearsPhrase}, we work to advance our mission — {mission} {pastResults} {keyPoints} [ADD: governance structure in one line]',
      '{org} brings direct experience in {sector}. {pastResults} {missionSentence} [ADD: systems for finance, safeguarding and reporting that you actually have] {keyPoints}'
    ]
  };
  function generateProposalSection(input) {
    var opp = input.opportunity || {};
    var org = input.org || {};
    var section = SECTION_TYPES.indexOf(input.section) !== -1 ? input.section : 'Executive Summary';
    var tone = TONES.indexOf(input.tone) !== -1 ? input.tone : 'Formal';
    var templates = SECTION_TEMPLATES[section];
    var variant = Math.abs(Number(input.variant) || 0) % templates.length;
    var today = input.today || todayDhaka();
    var years = yearsOperating(org, today);
    var factsUsed = [];
    function fact(label, value) { if (value) factsUsed.push(label + ': ' + value); return value; }
    var orgName = fact('Organization', org.name) || '[ADD: organization name]';
    var mission = fact('Mission', org.mission);
    var founded = fact('Year founded', org.yearFounded ? String(org.yearFounded) : null);
    var past = fact('Past results (as entered by you)', org.pastResults);
    var title = fact('Opportunity', opp.title) || '[ADD: opportunity title]';
    var donor = fact('Donor', opp.donor) || '[ADD: donor name]';
    var sector = fact('Sector', opp.sector) || '[ADD: sector]';
    var value = opp.value != null && opp.value !== '' ? fact('Value requested', formatMoney(opp.value)) : '[ADD: amount requested]';
    var keyPoints = (input.keyPoints || '').trim();
    if (keyPoints) factsUsed.push('Your key points (as entered)');
    var text = templates[variant]
      .replace(/\{org\}/g, orgName)
      .replace(/\{title\}/g, title)
      .replace(/\{donor\}/g, donor)
      .replace(/\{sector\}/g, sector)
      .replace(/\{value\}/g, value)
      .replace(/\{missionSentence\}/g, mission ? 'Our mission is: ' + mission.replace(/\.$/, '') + '.' : '[ADD: organization mission]')
      .replace(/\{mission\}/g, mission || '[ADD: organization mission]')
      .replace(/\{founded\}/g, founded || '[ADD: year founded]')
      .replace(/\{yearsPhrase\}/g, years != null ? ' (' + years + ' years of operation)' : '')
      .replace(/\{pastResults\}/g, past || '[ADD: past results — only figures you can evidence]')
      .replace(/\{keyPoints\}/g, keyPoints);
    text = text.replace(/\s{2,}/g, ' ').trim();
    if (tone === 'Persuasive') {
      text = text + ' We are ready to begin, and we respectfully ask ' + donor +
        ' to partner with ' + orgName + ' on this work.';
    } else if (tone === 'Concise') {
      text = text.split(/(?<=[.!?])\s+/).slice(0, 4).join(' ');
    }
    return { section: section, tone: tone, variant: variant, text: text, factsUsed: factsUsed };
  }

  /* ---------- compliance gap summary ---------- */
  function generateComplianceSummary(state, oppId, today) {
    var opp = state.opportunities.filter(function (o) { return o.id === oppId; })[0];
    if (!opp) return 'Opportunity not found.';
    var reqs = reqsFor(state, oppId);
    var r = calculateReadiness(reqs);
    var lines = [];
    lines.push(opp.title + ' — compliance summary');
    lines.push('Readiness: ' + r.pct + '%  (' + r.met + ' Met + 0.5 × ' + r.partial +
      ' Partial, out of ' + r.total + ' requirements).');
    lines.push('Status: ' + opp.status + ' · Deadline: ' + deadlineLabel(opp.deadline, today) + '.');
    var missing = reqs.filter(function (x) { return x.status === 'Missing'; });
    var partial = reqs.filter(function (x) { return x.status === 'Partial'; });
    if (missing.length) {
      lines.push('', 'Missing requirements:');
      REQ_CATEGORIES.forEach(function (cat) {
        var inCat = missing.filter(function (x) { return x.category === cat; });
        if (inCat.length) {
          lines.push('  ' + cat + ':');
          inCat.forEach(function (x) { lines.push('    - ' + x.text); });
        }
      });
    } else lines.push('', 'No missing requirements.');
    if (partial.length) {
      lines.push('', 'Partial requirements (link a document or finish the section to complete each):');
      partial.forEach(function (x) {
        lines.push('  - ' + x.text + (x.note ? ' (' + x.note + ')' : ''));
      });
    }
    var d = opp.deadline ? daysBetween(today, opp.deadline) : null;
    if (d != null && d < 0 && opp.status !== 'Submitted' && opp.status !== 'Won') {
      lines.push('', 'Deadline risk: the deadline passed ' + Math.abs(d) + ' day(s) ago and the status is ' + opp.status + '.');
    } else if (d != null && d <= 7 && r.pct < 80) {
      lines.push('', 'Deadline risk: only ' + d + ' day(s) left and readiness is ' + r.pct + '% — focus the team here first.');
    } else if (d != null) {
      lines.push('', 'Nearest deadline risk: ' + d + ' day(s) remaining at ' + r.pct + '% readiness.');
    }
    return lines.join('\n');
  }
  function bestNextChange(state, oppId) {
    var reqs = reqsFor(state, oppId);
    var r = calculateReadiness(reqs);
    if (r.total === 0) return 'Add requirements to start scoring readiness.';
    if (r.missing === 0 && r.partial === 0) return 'All requirements are Met — readiness is 100%.';
    var gainMissing = Math.round(((r.met + 1 + 0.5 * r.partial) / r.total) * 100) - r.pct;
    var gainPartial = Math.round(((r.met + 0.5 * (r.partial + 1) + 0) / r.total) * 100) - r.pct;
    if (r.missing > 0) {
      var first = reqs.filter(function (x) { return x.status === 'Missing'; })[0];
      return 'Completing one Missing requirement ("' + first.text + '") raises readiness by about ' +
        gainMissing + ' points, to ' + (r.pct + gainMissing) + '%.';
    }
    var p = reqs.filter(function (x) { return x.status === 'Partial'; })[0];
    return 'Finishing one Partial requirement ("' + p.text + '") raises readiness by about ' +
      gainPartial + ' points, to ' + (r.pct + gainPartial) + '%.';
  }

  /* ---------- reminder generator ---------- */
  function generateReminder(input) {
    var member = input.member || {};
    var opp = input.opportunity || {};
    var today = input.today || todayDhaka();
    var firstName = (member.name || 'there').split(' ')[0];
    var due = input.dueDate || opp.deadline;
    var days = due ? daysBetween(today, due) : null;
    var when = days == null ? '' : days < 0 ? ' (it was due ' + Math.abs(days) + ' day(s) ago)'
      : days === 0 ? ' (due today)' : ' (due in ' + days + ' day' + (days === 1 ? '' : 's') +
        ', deadline ' + formatDate(due) + ')';
    var readiness = input.readinessPct != null ? ' The opportunity is currently ' + input.readinessPct + '% ready.' : '';
    switch (input.kind) {
      case 'missing-document':
        return 'Hi ' + firstName + ', friendly reminder — we still need "' + (input.item || '[document name]') +
          '" for ' + (opp.title || '[opportunity]') + when + '.' + readiness +
          ' Could you share it or update its status when you can? Thanks!';
      case 'review-requested':
        return 'Hi ' + firstName + ', could you please review ' + (input.item || 'the draft') + ' for ' +
          (opp.title || '[opportunity]') + when + '?' + readiness +
          ' Your comments will help us finalise in time. Thanks!';
      case 'submission-day':
        return 'Hi ' + firstName + ', today is submission day for ' + (opp.title || '[opportunity]') +
          ' (deadline ' + formatDate(opp.deadline) + ').' + readiness +
          ' Please do a final check of your part and confirm once submitted. Thanks!';
      default: /* section-deadline */
        return 'Hi ' + firstName + ', friendly reminder — the ' + (input.item || 'section') + ' for ' +
          (opp.title || '[opportunity]') + ' is due' + (days != null && days >= 0
            ? ' in ' + days + ' day' + (days === 1 ? '' : 's') + ' (deadline ' + formatDate(due) + ')'
            : when) + '.' + readiness + ' Please update your section status when done. Thanks!';
    }
  }

  /* ---------- daily briefing ---------- */
  function generateDailyBriefing(state, today) {
    var t = dashboardTotals(state, today);
    var lines = ["Today's proposal briefing (" + formatDate(today) + ', Asia/Dhaka)'];
    lines.push('Active pipeline: ' + formatMoney(t.pipelineValue) + ' across ' + t.activeCount +
      ' opportunit' + (t.activeCount === 1 ? 'y' : 'ies') + '. Submitted: ' +
      formatMoney(t.submittedValue) + '. Won: ' + formatMoney(t.wonValue) +
      '. Average readiness (active): ' + t.averageReadiness + '%.');
    var upcoming = state.opportunities.filter(function (o) {
      return isActive(o) && o.deadline && daysBetween(today, o.deadline) >= 0;
    }).sort(function (a, b) { return a.deadline < b.deadline ? -1 : 1; });
    var within14 = upcoming.filter(function (o) { return daysBetween(today, o.deadline) <= 14; });
    if (within14.length) {
      lines.push(within14.length + ' deadline(s) within 14 days — nearest: ' + within14[0].title +
        ' in ' + daysBetween(today, within14[0].deadline) + ' day(s) (' + formatDate(within14[0].deadline) + ').');
    } else lines.push('No deadlines within the next 14 days.');
    var urgent = upcoming.filter(function (o) {
      return daysBetween(today, o.deadline) <= 7 && readinessFor(state, o.id).pct < 80;
    })[0];
    var focus = urgent || upcoming.filter(function (o) { return readinessFor(state, o.id).missing > 0; })[0];
    if (focus) {
      var fr = readinessFor(state, focus.id);
      lines.push(focus.title + ' is ' + fr.pct + '% ready; ' + fr.missing +
        ' requirement(s) still missing, ' + fr.partial + ' partial.');
    }
    if (t.missingRequirements > 0) {
      lines.push(t.missingRequirements + ' missing requirement(s) across active opportunities.');
    }
    var expiring = state.documents.filter(function (d) {
      return documentStatus(d, today) !== 'Valid';
    }).sort(function (a, b) { return (a.expiryDate || '') < (b.expiryDate || '') ? -1 : 1; });
    expiring.slice(0, 3).forEach(function (d) {
      var dd = daysBetween(today, d.expiryDate);
      lines.push(dd < 0 ? d.name + ' expired ' + Math.abs(dd) + ' day(s) ago.'
        : d.name + ' expires in ' + dd + ' day(s) (' + formatDate(d.expiryDate) + ').');
    });
    var rec = null;
    if (urgent) {
      rec = 'Recommendation: ' + urgent.title + ' has a deadline within 7 days and readiness below 80% — focus the team there first.';
    } else if (expiring.length) {
      rec = 'Recommendation: renew ' + expiring[0].name + ' before your next submission so it does not block compliance.';
    } else {
      var stale = state.opportunities.filter(function (o) {
        return o.status === 'Screening' && o.updatedAt &&
          daysBetween(String(o.updatedAt).slice(0, 10), today) > 14;
      })[0];
      var ready100 = upcoming.filter(function (o) { return readinessFor(state, o.id).pct === 100; })[0];
      if (stale) rec = 'Recommendation: ' + stale.title + ' has been in Screening for over 14 days — make a go / no-go decision.';
      else if (ready100) rec = 'Recommendation: ' + ready100.title + ' is 100% ready before its deadline — consider an early submission review.';
      else rec = 'Recommendation: keep requirements updated so readiness scores stay honest.';
    }
    lines.push(rec);
    return lines.join('\n');
  }

  /* ---------- reports ---------- */
  function reportData(state, today) {
    function sumBy(keyFn) {
      var map = {};
      state.opportunities.forEach(function (o) {
        var k = keyFn(o);
        if (!map[k]) map[k] = { count: 0, value: 0 };
        map[k].count++; map[k].value += Number(o.value) || 0;
      });
      return map;
    }
    var won = state.opportunities.filter(function (o) { return o.status === 'Won'; }).length;
    var lost = state.opportunities.filter(function (o) { return o.status === 'Lost'; }).length;
    var avgByStatus = {};
    STATUSES.forEach(function (s) {
      var list = state.opportunities.filter(function (o) { return o.status === s; });
      avgByStatus[s] = list.length ? Math.round(list.reduce(function (sum, o) {
        return sum + readinessFor(state, o.id).pct;
      }, 0) / list.length) : null;
    });
    var missingByCat = {};
    REQ_CATEGORIES.forEach(function (c) { missingByCat[c] = 0; });
    state.requirements.forEach(function (r) {
      if (r.status === 'Missing') missingByCat[r.category] = (missingByCat[r.category] || 0) + 1;
    });
    var docSummary = { Valid: 0, 'Expiring Soon': 0, Expired: 0 };
    state.documents.forEach(function (d) { docSummary[documentStatus(d, today)]++; });
    var workload = state.team.map(function (m) {
      return {
        member: m,
        sections: state.sections.filter(function (s) { return s.ownerId === m.id && s.status !== 'Completed'; }).length,
        requirements: state.requirements.filter(function (r) { return r.ownerId === m.id && r.status !== 'Met'; }).length
      };
    });
    return {
      byStatus: sumBy(function (o) { return o.status; }),
      bySector: sumBy(function (o) { return o.sector || 'Other'; }),
      winRate: (won + lost) === 0 ? null : Math.round((won / (won + lost)) * 100),
      won: won, lost: lost, avgReadinessByStatus: avgByStatus,
      deadlines30: state.opportunities.filter(function (o) {
        if (!o.deadline || o.status === 'Won' || o.status === 'Lost') return false;
        var d = daysBetween(today, o.deadline);
        return d >= 0 && d <= 30;
      }).sort(function (a, b) { return a.deadline < b.deadline ? -1 : 1; }),
      missingByCategory: missingByCat, documentSummary: docSummary, workload: workload
    };
  }

  /* ---------- CSV ---------- */
  function csvEscape(v) {
    var s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(headers, rows) {
    return [headers.join(',')].concat(rows.map(function (r) {
      return r.map(csvEscape).join(',');
    })).join('\n');
  }

  /* ---------- demo seed (exact spec §2.8, relative to today) ---------- */
  function seedDemo(today) {
    var now = today + 'T09:00:00+06:00';
    var docs = [
      { id: 'D-1', name: 'NGO Registration Certificate', category: 'Registration', issueDate: '2018-04-12', expiryDate: '' },
      { id: 'D-2', name: 'Audit Report 2025', category: 'Audit', issueDate: addDays(today, -345), expiryDate: addDays(today, 20) },
      { id: 'D-3', name: 'Tax Certificate 2026', category: 'Tax', issueDate: addDays(today, -30), expiryDate: addDays(today, 180) },
      { id: 'D-4', name: 'Organization Profile', category: 'Profile', issueDate: addDays(today, -60), expiryDate: '' },
      { id: 'D-5', name: 'Annual Report 2025', category: 'Past Report', issueDate: addDays(today, -90), expiryDate: '' }
    ];
    var team = [
      { id: 'T-1', name: 'Farhana Ahmed', role: 'Proposal Lead', contact: '' },
      { id: 'T-2', name: 'Rahim Uddin', role: 'Writer', contact: '' },
      { id: 'T-3', name: 'Nusrat Jahan', role: 'Finance', contact: '' },
      { id: 'T-4', name: 'Tanvir Hasan', role: 'Reviewer', contact: '' }
    ];
    function opp(id, title, donor, sector, value, status, offset, summary) {
      return { id: id, title: title, donor: donor, sector: sector, value: value, status: status,
        deadline: addDays(today, offset), source: '', summary: summary,
        createdAt: addDays(today, -20) + 'T09:00:00+06:00', updatedAt: now };
    }
    var opportunities = [
      opp('O-2001', 'Youth Digital Skills Grant', 'Global Education Fund', 'Education', 120000, 'Drafting', 9,
        'Digital skills training for youth, submitted as a grant proposal.'),
      opp('O-2002', 'Rural Clean Water Initiative', 'BluePlanet Trust', 'Water & Sanitation', 85000, 'Review', 5,
        'Clean water access for rural communities.'),
      opp('O-2003', 'Women Entrepreneurs Microgrant', 'HerFuture Foundation', 'Livelihoods', 40000, 'Submitted', -2,
        'Microgrants and mentoring for women entrepreneurs.'),
      opp('O-2004', 'Climate Resilience Research Grant', 'GreenEarth Alliance', 'Climate', 200000, 'Screening', 21,
        'Research on climate resilience in vulnerable districts.'),
      opp('O-2005', 'School Nutrition Program Tender', 'City Education Board', 'Education', 65000, 'Won', -30,
        'School nutrition program tender — awarded.')
    ];
    var sections = [];
    var requirements = [];
    var seq = 0;
    function section(oppId, title, ownerId, status, dueOffset, content) {
      seq++;
      var s = { id: 'S-' + seq, oppId: oppId, title: title, ownerId: ownerId, status: status,
        dueDate: addDays(today, dueOffset), content: content || '' };
      sections.push(s); return s;
    }
    function req(oppId, text, category, status, link, ownerId, note, dueOffset) {
      seq++;
      requirements.push({ id: 'R-' + seq, oppId: oppId, text: text, category: category, status: status,
        linkedDocumentId: link && link.doc ? link.doc : '', linkedSectionId: link && link.sec ? link.sec : '',
        ownerId: ownerId || '', note: note || '', dueDate: dueOffset == null ? '' : addDays(today, dueOffset) });
    }
    /* O-2001: 8 req — 5 Met, 2 Partial, 1 Missing → 75% */
    var s1 = section('O-2001', 'Executive Summary', 'T-2', 'Completed', -2, 'Draft saved by the team (demo).');
    var s2 = section('O-2001', 'Budget Narrative', 'T-3', 'Drafting', 3, '');
    var s3 = section('O-2001', 'Methodology / Approach', 'T-2', 'In Review', 2, '');
    req('O-2001', 'Registered NGO with at least 3 years of experience', 'Eligibility', 'Met', { doc: 'D-1' }, 'T-1', '', -5);
    req('O-2001', 'Registration certificate attached', 'Document', 'Met', { doc: 'D-1' }, 'T-1', '', -5);
    req('O-2001', 'Latest audit report attached', 'Document', 'Met', { doc: 'D-2' }, 'T-3', '', -4);
    req('O-2001', 'Organization profile attached', 'Document', 'Met', { doc: 'D-4' }, 'T-1', '', -4);
    req('O-2001', 'Executive Summary section completed', 'Proposal Section', 'Met', { sec: s1.id }, 'T-2', '', -2);
    req('O-2001', 'Budget Narrative section', 'Budget', 'Partial', null, 'T-3', 'Draft started; figures being finalised.', 3);
    req('O-2001', 'Methodology / Approach section', 'Proposal Section', 'Partial', null, 'T-2', 'In review with Tanvir.', 2);
    req('O-2001', 'CVs of key staff attached', 'Document', 'Missing', null, 'T-2', 'Collect updated CVs.', 4);
    /* O-2002: 6 req — 5 Met, 1 Partial → 92% */
    var s4 = section('O-2002', 'Problem Statement', 'T-2', 'Completed', -3, 'Draft saved by the team (demo).');
    var s5 = section('O-2002', 'Monitoring & Evaluation', 'T-1', 'Completed', -1, 'Draft saved by the team (demo).');
    var s6 = section('O-2002', 'Budget Narrative', 'T-3', 'In Review', 1, '');
    req('O-2002', 'Registered NGO', 'Eligibility', 'Met', { doc: 'D-1' }, 'T-1', '', -6);
    req('O-2002', 'Audit report attached', 'Document', 'Met', { doc: 'D-2' }, 'T-3', '', -6);
    req('O-2002', 'Tax certificate attached', 'Document', 'Met', { doc: 'D-3' }, 'T-3', '', -5);
    req('O-2002', 'Problem Statement section completed', 'Proposal Section', 'Met', { sec: s4.id }, 'T-2', '', -3);
    req('O-2002', 'Monitoring & Evaluation section completed', 'Proposal Section', 'Met', { sec: s5.id }, 'T-1', '', -1);
    req('O-2002', 'Budget Narrative final review', 'Budget', 'Partial', null, 'T-3', 'Awaiting reviewer sign-off.', 1);
    /* O-2003: 5 req — 5 Met → 100% */
    var s7 = section('O-2003', 'Executive Summary', 'T-1', 'Completed', -6, 'Submitted version (demo).');
    req('O-2003', 'Registered NGO', 'Eligibility', 'Met', { doc: 'D-1' }, 'T-1', '', -8);
    req('O-2003', 'Organization profile attached', 'Document', 'Met', { doc: 'D-4' }, 'T-1', '', -8);
    req('O-2003', 'Annual report attached', 'Document', 'Met', { doc: 'D-5' }, 'T-1', '', -7);
    req('O-2003', 'Executive Summary section completed', 'Proposal Section', 'Met', { sec: s7.id }, 'T-1', '', -6);
    req('O-2003', 'Submitted before deadline', 'Deadline Rule', 'Met', { sec: s7.id }, 'T-1', 'Recorded manually after submission.', -2);
    /* O-2004: 10 req — 3 Met, 3 Partial, 4 Missing → 45% */
    var s8 = section('O-2004', 'Organization Capacity', 'T-1', 'Completed', -4, 'Draft saved by the team (demo).');
    var s9 = section('O-2004', 'Objectives', 'T-2', 'Drafting', 10, '');
    req('O-2004', 'Registered NGO', 'Eligibility', 'Met', { doc: 'D-1' }, 'T-1', '', -10);
    req('O-2004', 'Organization profile attached', 'Document', 'Met', { doc: 'D-4' }, 'T-1', '', -9);
    req('O-2004', 'Organization Capacity section completed', 'Proposal Section', 'Met', { sec: s8.id }, 'T-1', '', -4);
    req('O-2004', 'Objectives section', 'Proposal Section', 'Partial', null, 'T-2', 'Outline drafted.', 10);
    req('O-2004', 'Research methodology outline', 'Proposal Section', 'Partial', null, 'T-2', 'Needs reviewer input.', 12);
    req('O-2004', 'Draft budget ceiling check', 'Budget', 'Partial', null, 'T-3', 'Rough estimate only.', 12);
    req('O-2004', 'Audit report attached', 'Document', 'Missing', null, 'T-3', '', 14);
    req('O-2004', 'CVs of research team attached', 'Document', 'Missing', null, 'T-2', '', 14);
    req('O-2004', 'Partner letter of support', 'Document', 'Missing', null, 'T-1', 'Partner not yet confirmed — do not invent.', 15);
    req('O-2004', 'Eligibility self-check signed', 'Eligibility', 'Missing', null, 'T-1', '', 8);
    /* O-2005: 6 req — 6 Met → 100% */
    var s10 = section('O-2005', 'Executive Summary', 'T-1', 'Completed', -35, 'Winning submission (demo).');
    req('O-2005', 'Registered NGO', 'Eligibility', 'Met', { doc: 'D-1' }, 'T-1', '', -40);
    req('O-2005', 'Registration certificate attached', 'Document', 'Met', { doc: 'D-1' }, 'T-1', '', -40);
    req('O-2005', 'Tax certificate attached', 'Document', 'Met', { doc: 'D-3' }, 'T-3', '', -39);
    req('O-2005', 'Audit report attached', 'Document', 'Met', { doc: 'D-2' }, 'T-3', '', -39);
    req('O-2005', 'Executive Summary section completed', 'Proposal Section', 'Met', { sec: s10.id }, 'T-1', '', -35);
    req('O-2005', 'Submitted before deadline', 'Deadline Rule', 'Met', { sec: s10.id }, 'T-1', 'Recorded manually; tender awarded.', -30);

    var statusEvents = opportunities.map(function (o, i) {
      return { id: 'E-' + (i + 1), oppId: o.id, from: '', to: o.status,
        note: 'Demo data seeded.', at: now };
    });
    return {
      version: 1,
      org: {
        name: 'BrightPath Foundation',
        mission: 'Expanding access to education, clean water, and livelihoods for underserved communities.',
        yearFounded: 2018, pastResults: ''
      },
      settings: { currency: '$', warningDays: 14, theme: 'light' },
      opportunities: opportunities, requirements: requirements, documents: docs,
      team: team, sections: sections, statusEvents: statusEvents,
      seededForDate: today
    };
  }

  return {
    STATUSES: STATUSES, ACTIVE_STATUSES: ACTIVE_STATUSES, REQ_CATEGORIES: REQ_CATEGORIES,
    REQ_STATUSES: REQ_STATUSES, DOC_CATEGORIES: DOC_CATEGORIES, ROLES: ROLES,
    SECTION_TYPES: SECTION_TYPES, SECTION_STATUSES: SECTION_STATUSES, TONES: TONES,
    RFP_MAX_LENGTH: RFP_MAX_LENGTH,
    todayDhaka: todayDhaka, addDays: addDays, daysBetween: daysBetween,
    formatDate: formatDate, deadlineLabel: deadlineLabel, formatMoney: formatMoney,
    escapeHtml: escapeHtml, calculateReadiness: calculateReadiness, reqsFor: reqsFor,
    readinessFor: readinessFor, isActive: isActive, dashboardTotals: dashboardTotals,
    documentStatus: documentStatus, validateOpportunity: validateOpportunity,
    validateRequirement: validateRequirement, validateImport: validateImport,
    parseRfpText: parseRfpText, generateProposalSection: generateProposalSection,
    generateComplianceSummary: generateComplianceSummary, bestNextChange: bestNextChange,
    generateReminder: generateReminder, generateDailyBriefing: generateDailyBriefing,
    reportData: reportData, toCsv: toCsv, seedDemo: seedDemo
  };
});
