# ProposalPilot — AI Grant & RFP Response Automation Platform

A complete, responsive proposal workspace for NGOs, startups, agencies and small
teams responding to grants, RFPs and tenders: manage funding opportunities,
extract requirements from pasted RFP text, track compliance, generate proposal
drafts from templates, assign sections, score submission readiness and track
deadlines — in one workspace.

## Honest automation (no external AI)

ProposalPilot works **entirely without external AI APIs, API keys, paid
services or third-party integrations**. All smart features are local
JavaScript: predefined templates, keyword matching, regular expressions,
requirement/document matching and data-based calculations
(`generateProposalSection()`, `generateComplianceSummary()`,
`generateReminder()`, `parseRfpText()`, `calculateReadiness()`,
`generateDailyBriefing()` in `logic.js`). Rule-based automation is never
described as a live AI model.

Manual/simulated by design, and labelled in the UI:

- RFP text is pasted manually; extraction is confirmed by the user.
- Submission statuses are recorded manually — no donor-portal integration.
- Reminders are generated locally and copied manually — never "sent".
- Documents are tracked by name and expiry date only — nothing is uploaded.
- Data lives in browser `localStorage` — not a shared online database.

Generated drafts never save or send automatically, never invent past results,
beneficiary numbers, partnerships or financial figures, and mark gaps as
`[ADD: …]`.

## Features

- **Dashboard** — active pipeline / submitted / won value, average readiness,
  deadlines ≤14 days, missing requirements, expiring documents, clickable
  cards with filters, pipeline-by-status visualization, urgent tasks, recent
  opportunities, quick actions and a data-generated Daily Briefing.
- **Opportunities** — full CRUD, search, status/sector filters, sort by
  deadline/value/readiness, readiness bars, deadline countdown badges
  (Asia/Dhaka), delete confirmation.
- **Opportunity detail** — compliance checklist (Met requires a linked
  document or completed section), proposal sections with owners, readiness
  breakdown, recorded status history (Submitted/Won → Drafting needs a
  correction note).
- **Proposal Studio** — section generator (8 section types × 3 templates ×
  3 tones, facts-used list), RFP text parser (donor/value/deadline/sector/
  eligibility/documents + confidence notes), compliance gap summary, team
  reminder generator, readiness scoring, daily briefing with conditional
  recommendations.
- **Documents** — category/status filters, expiry alerts within 30 days.
- **Team & Tasks** — members, assignments, tasks derived from sections and
  requirements, overdue marking, mark complete.
- **Reports** — pipeline by status/sector, win rate, readiness by status,
  deadlines in 30 days, missing by category, document summary, team workload;
  CSV export (opportunities, requirements), JSON export/import with validation.
- **Settings** — organization profile, currency symbol, deadline warning
  window, dark mode (remembered), export/import, reset demo data.
- **Documentation & Health Check** — workflow/limitations docs and real
  pass/fail checks (visual checks labelled as manual verification).

## Demo data

BrightPath Foundation (Dhaka, since 2018) with opportunities O-2001…O-2005
seeded relative to the current Asia/Dhaka date. Fresh demo totals, calculated
from the records: **Active pipeline $445,000 · Submitted $40,000 · Won
$65,000 · Average readiness (active) 78% · Deadlines within 14 days: 2 ·
Missing requirements (active): 5.** Readiness per opportunity:
75 / 92 / 100 / 45 / 100%.

Readiness = (Met + 0.5 × Partial) ÷ Total requirements × 100.
Pipeline value = Screening + Drafting + Review + Submitted (Won/Lost excluded).

## Run locally

Static site — no build step, no dependencies:

```bash
cd proposalpilot
python3 -m http.server 8000
# open http://localhost:8000
```

## Tests

```bash
node tests/logic.test.js
```

27 tests covering the readiness formula, exact demo totals, the spec's RFP
parser example, section generation ([ADD:] markers, no invented facts),
briefing recommendation rules, document expiry, validation, import checks,
reports and CSV escaping.

## Structure

- `index.html` — shell, sidebar/topbar, hash routing mount point
- `styles.css` — design system (off-white, deep indigo, warm gold, coral/
  amber/mint status colours), responsive ≥1024px / <768px, dark mode
- `logic.js` — pure local-automation logic (browser + Node, UMD)
- `app.js` — UI screens, forms, validation, localStorage persistence
- `tests/logic.test.js` — automated tests for the pure logic

## Deployment

Deployed to Vercel production as a static site (no environment variables, no
secrets). Source: GitHub `TheSpaceOfRiri/proposalpilot`.
