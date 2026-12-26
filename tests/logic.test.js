'use strict';
const assert = require('node:assert');
const L = require('../logic.js');
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }
const TODAY = '2026-12-26';
const state = L.seedDemo(TODAY);

test('readiness formula 5M/2P/1Miss of 8 = 75', () => {
  const r = L.calculateReadiness([
    ...Array(5).fill({ status: 'Met' }), ...Array(2).fill({ status: 'Partial' }), { status: 'Missing' }]);
  assert.strictEqual(r.pct, 75);
});
test('readiness rounding 5M/1P of 6 = 92', () => {
  assert.strictEqual(L.calculateReadiness([...Array(5).fill({ status: 'Met' }), { status: 'Partial' }]).pct, 92);
});
test('readiness empty = 0', () => assert.strictEqual(L.calculateReadiness([]).pct, 0));

test('demo readiness per opportunity 75/92/100/45/100', () => {
  const got = ['O-2001','O-2002','O-2003','O-2004','O-2005'].map(id => L.readinessFor(state, id).pct);
  assert.deepStrictEqual(got, [75, 92, 100, 45, 100]);
});
test('demo requirement counts', () => {
  const counts = ['O-2001','O-2002','O-2003','O-2004','O-2005'].map(id => L.reqsFor(state, id).length);
  assert.deepStrictEqual(counts, [8, 6, 5, 10, 6]);
});
test('demo dashboard totals exact', () => {
  const t = L.dashboardTotals(state, TODAY);
  assert.strictEqual(t.pipelineValue, 445000);
  assert.strictEqual(t.submittedValue, 40000);
  assert.strictEqual(t.wonValue, 65000);
  assert.strictEqual(t.averageReadiness, 78);
  assert.strictEqual(t.deadlinesWithin14, 2);
  assert.strictEqual(t.missingRequirements, 5);
  assert.strictEqual(t.expiringDocuments, 1);
});
test('demo deadlines relative to today', () => {
  const byId = Object.fromEntries(state.opportunities.map(o => [o.id, o]));
  assert.strictEqual(L.daysBetween(TODAY, byId['O-2001'].deadline), 9);
  assert.strictEqual(L.daysBetween(TODAY, byId['O-2002'].deadline), 5);
  assert.strictEqual(L.daysBetween(TODAY, byId['O-2003'].deadline), -2);
  assert.strictEqual(L.daysBetween(TODAY, byId['O-2004'].deadline), 21);
  assert.strictEqual(L.daysBetween(TODAY, byId['O-2005'].deadline), -30);
  assert.strictEqual(byId['O-2001'].value, 120000);
  assert.strictEqual(byId['O-2004'].status, 'Screening');
});
test('demo org/documents/team exact', () => {
  assert.strictEqual(state.org.name, 'BrightPath Foundation');
  assert.strictEqual(state.org.yearFounded, 2018);
  assert.match(state.org.mission, /Expanding access to education, clean water, and livelihoods/);
  const audit = state.documents.find(d => d.name === 'Audit Report 2025');
  assert.strictEqual(L.daysBetween(TODAY, audit.expiryDate), 20);
  assert.strictEqual(L.documentStatus(audit, TODAY), 'Expiring Soon');
  assert.deepStrictEqual(state.team.map(m => m.name),
    ['Farhana Ahmed', 'Rahim Uddin', 'Nusrat Jahan', 'Tanvir Hasan']);
});
test('every Met demo requirement links doc or completed section', () => {
  for (const r of state.requirements.filter(r => r.status === 'Met')) {
    assert.deepStrictEqual(L.validateRequirement(r, state), [], r.text);
  }
});
test('Met without link is rejected', () => {
  const errs = L.validateRequirement({ text: 'x', category: 'Document', status: 'Met' }, state);
  assert.ok(errs.some(e => /must link/.test(e)));
});
test('negative value rejected', () => {
  const errs = L.validateOpportunity({ title: 'a', donor: 'b', value: -5, deadline: '2027-01-01', status: 'New' });
  assert.ok(errs.some(e => /cannot be negative/.test(e)));
});

const EXAMPLE = 'The Global Education Fund invites proposals for youth digital skills training. ' +
  'Grants of up to $120,000 will be awarded. Applicants must be registered NGOs with at least 3 years of experience. ' +
  'Required documents: registration certificate, latest audit report, and organization profile. ' +
  'Submission deadline: 12 January 2027.';
test('parser example extraction exact', () => {
  const p = L.parseRfpText(EXAMPLE);
  assert.strictEqual(p.donor, 'Global Education Fund');
  assert.strictEqual(p.value, 120000);
  assert.strictEqual(p.deadline, '2027-01-12');
  assert.ok(p.sectors.includes('Education') && p.sectors.includes('Youth'), p.sectors.join(','));
  assert.ok(p.eligibility.some(e => /Registered NGO/.test(e)));
  assert.ok(p.eligibility.some(e => /at least 3 years/.test(e)));
  assert.deepStrictEqual(p.requiredDocuments,
    ['Registration certificate', 'Audit report', 'Organization profile']);
  assert.deepStrictEqual(p.missingFields, []);
});
test('parser never invents missing fields', () => {
  const p = L.parseRfpText('Some vague announcement with no details at all here.');
  assert.strictEqual(p.donor, null); assert.strictEqual(p.value, null); assert.strictEqual(p.deadline, null);
  assert.ok(p.missingFields.includes('Donor') && p.missingFields.includes('Deadline'));
});
test('parser empty text', () => {
  const p = L.parseRfpText('');
  assert.strictEqual(p.value, null);
  assert.ok(p.confidenceNotes.length > 0);
});

test('section generator uses facts, marks ADD, invents nothing', () => {
  const opp = state.opportunities[0];
  const out = L.generateProposalSection({ opportunity: opp, org: state.org, section: 'Executive Summary', tone: 'Formal', variant: 0, today: TODAY });
  assert.match(out.text, /BrightPath Foundation/);
  assert.match(out.text, /\$120,000/);
  assert.match(out.text, /\[ADD:/);
  assert.ok(out.factsUsed.some(f => /Global Education Fund/.test(f)));
  const cap = L.generateProposalSection({ opportunity: opp, org: state.org, section: 'Organization Capacity', tone: 'Formal', variant: 0, today: TODAY });
  assert.match(cap.text, /since 2018 \(8 years of operation\)/);
  assert.match(cap.text, /\[ADD: past results/); // pastResults empty -> marker, not invented
});
test('section generator regeneration changes template; tones differ', () => {
  const opp = state.opportunities[0];
  const a = L.generateProposalSection({ opportunity: opp, org: state.org, section: 'Objectives', variant: 0, today: TODAY });
  const b = L.generateProposalSection({ opportunity: opp, org: state.org, section: 'Objectives', variant: 1, today: TODAY });
  assert.notStrictEqual(a.text, b.text);
  const p = L.generateProposalSection({ opportunity: opp, org: state.org, section: 'Objectives', tone: 'Persuasive', variant: 0, today: TODAY });
  assert.match(p.text, /respectfully ask/);
  const c = L.generateProposalSection({ opportunity: opp, org: state.org, section: 'Executive Summary', tone: 'Concise', variant: 0, today: TODAY });
  assert.ok(c.text.split(/(?<=[.!?])\s+/).length <= 4);
});

test('compliance summary uses real data', () => {
  const s = L.generateComplianceSummary(state, 'O-2001', TODAY);
  assert.match(s, /75%/); assert.match(s, /CVs of key staff/); assert.match(s, /Budget Narrative/);
});
test('best next change', () => {
  assert.match(L.bestNextChange(state, 'O-2001'), /Missing requirement/);
  assert.match(L.bestNextChange(state, 'O-2003'), /100%/);
});
test('reminder generator example shape', () => {
  const msg = L.generateReminder({ kind: 'section-deadline', member: { name: 'Rahim Uddin' },
    opportunity: state.opportunities[0], item: 'Budget Narrative',
    dueDate: L.addDays(TODAY, 3), readinessPct: 75, today: TODAY });
  assert.match(msg, /^Hi Rahim, friendly reminder — the Budget Narrative for Youth Digital Skills Grant is due in 3 days/);
  assert.match(msg, /75% ready/);
});
test('daily briefing from data + recommendation rule', () => {
  const b = L.generateDailyBriefing(state, TODAY);
  assert.match(b, /\$445,000 across 4 opportunities/);
  assert.match(b, /2 deadline\(s\) within 14 days/);
  assert.match(b, /Audit Report 2025 expires in 20 day/);
  assert.match(b, /Recommendation:/);
});
test('briefing urgent rule: deadline <=7d and readiness <80', () => {
  const s2 = L.seedDemo(TODAY);
  s2.opportunities[0].deadline = L.addDays(TODAY, 3); // 75% ready, 3 days
  assert.match(L.generateDailyBriefing(s2, TODAY), /focus the team there first/);
});
test('document expiry statuses', () => {
  assert.strictEqual(L.documentStatus({ expiryDate: '' }, TODAY), 'Valid');
  assert.strictEqual(L.documentStatus({ expiryDate: L.addDays(TODAY, -1) }, TODAY), 'Expired');
  assert.strictEqual(L.documentStatus({ expiryDate: L.addDays(TODAY, 30) }, TODAY), 'Expiring Soon');
  assert.strictEqual(L.documentStatus({ expiryDate: L.addDays(TODAY, 31) }, TODAY), 'Valid');
});
test('money + deadline formatting', () => {
  assert.strictEqual(L.formatMoney(445000), '$445,000');
  assert.strictEqual(L.deadlineLabel(L.addDays(TODAY, 9), TODAY), '4 Jan 2027 · 9 days left');
  assert.match(L.deadlineLabel(L.addDays(TODAY, -2), TODAY), /2 days overdue/);
});
test('escapeHtml neutralises markup', () => {
  assert.strictEqual(L.escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
});
test('import validation', () => {
  assert.deepStrictEqual(L.validateImport(state), []);
  assert.ok(L.validateImport({ hello: 1 }).length > 0);
  assert.ok(L.validateImport(null).length > 0);
  const bad = JSON.parse(JSON.stringify(state)); bad.opportunities[0].value = -1;
  assert.ok(L.validateImport(bad).some(e => /negative/.test(e)));
});
test('reports recompute', () => {
  const r = L.reportData(state, TODAY);
  assert.strictEqual(r.byStatus.Drafting.value, 120000);
  assert.strictEqual(r.bySector.Education.value, 185000);
  assert.strictEqual(r.winRate, 100); // 1 won, 0 lost
  assert.strictEqual(r.avgReadinessByStatus.Drafting, 75);
  assert.strictEqual(r.missingByCategory.Document, 4); // CVs (O-2001) + audit, CVs, partner letter (O-2004)
  assert.strictEqual(r.documentSummary['Expiring Soon'], 1);
  assert.strictEqual(r.deadlines30.length, 3);
});
test('csv escaping', () => {
  assert.strictEqual(L.toCsv(['a','b'], [['x,y','"q"']]), 'a,b\n"x,y","""q"""');
});
console.log('\nAll ' + passed + ' tests passed.');
