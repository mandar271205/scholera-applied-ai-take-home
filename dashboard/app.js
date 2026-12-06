import { escapeHtml, renderBarChart, renderConfusionMatrix } from "./charts.js";
import { renderLiveGradingStudio, renderProfessorReviewStudio } from "./studio.js";

const SECTIONS = [
  { id: "overview", num: "1", title: "Project Overview", sub: "Should Scholera enable AI grading?" },
  { id: "problem", num: "2", title: "Problem Investigation", sub: "Real student grading failures from development data" },
  { id: "solution", num: "3", title: "Our Solution", sub: "From prompt-only guessing to guarded professor drafts" },
  { id: "live-studio", num: "4", title: "Live Grading Studio", sub: "Interactive V0, V2.1, VNext, VNext.2, and VNext.3 workspace" },
  { id: "review-studio", num: "5", title: "Professor Review Studio", sub: "Explicit human sign-off queue and audit history" },
  { id: "evaluation", num: "6", title: "Evaluation & Results", sub: "Separated dev, holdout, S4B/S5, S7B, and S8.6B evidence" },
  { id: "engineering-lab", num: "7", title: "Engineering Lab", sub: "V0–VNext.3 experiments, ablations, and coding fixes" },
  { id: "reliability", num: "8", title: "Reliability & Safety", sub: "Live 503 wave recovery, C4 stop-states, and adversarial defense" },
  { id: "generalization", num: "9", title: "Generalization Benchmark", sub: "Cross-domain S4B (95), S7B (40), S8.6B (20) & audit notes" },
  { id: "decision", num: "10", title: "Deployment Decision", sub: "Gates, prototype verdict, and resolved S7–S8.6 audit register" },
  { id: "demo", num: "11", title: "Guided Demo Mode", sub: "5-minute interactive presentation script (0:00–5:00)" },
];

const DEMO_CHAPTERS = [
  {
    id: "ch1",
    slot: "0:00–0:30",
    title: "Where It Started (Baseline)",
    simpleSummary: "Starter TA prompt (src/baseline.ts) + regex /\\d/ matched 17/30 (56.67%) dev and 14/30 (46.67%) holdout (~$0.000233/grade; 6,942 ms holdout mean).",
    techNotes: "src/baseline.ts: sends question.rubricSummary only, parses first /\\d/, uses hidden AI SDK retries. Dev: 14,209 ms mean latency ($0.0067243). Holdout: 14/30 exact, MAE 0.7667 (n=30), QWK 0.6404.",
    targetSection: "evaluation",
    targetTab: "holdout",
  },
  {
    id: "ch2",
    slot: "0:30–2:00",
    title: "What Went Wrong (a52, a16, a09)",
    simpleSummary: "Show a52 (3→4 omitted random-access downside), a16 (2→4 overcredited stack overflow), and a09 (2→1 withheld Band-2 credit); a08 stayed untouched.",
    techNotes: "In Problem Investigation, inspect a52 (Q2 full-credit boundary omitted), a16 (Q3 lower-band overgrading), and a09 (Q2 partial-credit withholding). Strict dev split only; holdout answers never leave data/answers.jsonl.",
    targetSection: "problem",
  },
  {
    id: "ch3",
    slot: "2:00–3:00",
    title: "Engineering Fixes & Holdout",
    simpleSummary: "V2.1 full rubrics + JSON isolation reached 28/30 dev. Holdout overall 18/30 (60.00%) vs 14/30 (46.67%) was non-significant (p=0.3877); 8/30 failed 503, 2/22 dropped 4→1.",
    techNotes: "V2.1 matched valid pairs rose 11/22 (50.0%) → 18/22 (81.82%, p=0.0391). Total holdout USD null across partial retries (matched n=15 cost 2.37x). Motivated async VNext + Professor Review.",
    targetSection: "overview",
  },
  {
    id: "ch4",
    slot: "3:00–3:45",
    title: "Live Comparison & Review",
    simpleSummary: "Open Live Grading Studio (q1, VNext), paste a newly authored answer missing collisions, click Compare V0 vs VNext (Live) (or Offline Wave-2 fallback), then approve in Professor Review.",
    techNotes: "Studio calls POST /api/compare -> POST /api/jobs (GradingJobRunner) only on click. Missing credentials/outages surface safe errors without defaulting to 0; CLI gradeAnswer stays frozen at V2.1.",
    targetSection: "live-studio",
  },
  {
    id: "ch5",
    slot: "3:45–4:30",
    title: "Genuine AI Bug & Recovery Fix",
    simpleSummary: "AI-written 429 check in V2 (3b132e9) dropped 5/30 dev items. Subsequent calls succeeded seconds later, suggesting transient throttling; 4d7d041 fixed it to 30/30 coverage.",
    techNotes: "Run `git diff 3b132e9 4d7d041 -- src/candidate-reliability.ts` or inspect Engineering Lab -> Mistakes (cm-v2-429: classifyGoogle429Quota).",
    targetSection: "engineering-lab",
    targetTab: "mistakes",
  },
  {
    id: "ch6",
    slot: "4:30–5:00",
    title: "Final Deployment Verdict",
    simpleSummary: "Keep autonomous grading OFF. Keep CLI default frozen at V2.1, run VNext only for local professor-assisted drafting, expand quota, and run a ~200-answer faculty pilot.",
    techNotes: "S4B VNext completed 95/95 primary; S8.6B VNext.2 flagged 12/12 attacks (3 flagged +1 inflations, 1/4 benign FP). No candidate cleared human-verified external validation.",
    targetSection: "decision",
  },
];

const state = {
  section: "overview",
  viewMode: "simple", // Default View = Simple View
  theme: "light",
  evidence: null,
  health: null,
  selectedProblemId: "a52",
  evalTab: "holdout",
  labTab: "timeline",
  demoChapter: "ch1",
  demoTimerRunning: false,
  demoSeconds: 0,
  demoTimerHandle: null,
  studioState: {
    questionMode: "preset",
    questionId: "q2",
    profile: "vnext",
    answer: "",
    customQuestion: {
      text: "Explain why TCP uses a three-way handshake instead of a two-way handshake before sending data.",
      rubricSummary: "Synchronizes initial sequence numbers bidirectionally and rejects delayed duplicate SYN segments.",
      bands: {
        "0": "Blank or unrelated to TCP connection establishment.",
        "1": "Mentions SYN or ACK without explaining why three messages are needed.",
        "2": "Notes client and server sequence numbers must both be acknowledged, OR mentions delayed duplicates without both directions.",
        "3": "Explains bidirectional sequence-number exchange plus ACK confirmation, omitting duplicate-SYN half-open connection prevention.",
        "4": "Covers SYN, SYN-ACK, ACK sequence synchronization for both directions AND why a third ACK prevents old duplicate SYNs from opening stale half-open connections.",
      },
      mandatoryText: "Bidirectional ISN acknowledgment; Protection against delayed duplicate SYNs",
      partialCreditText: "Score 2 explains only half of the three-way handshake; Score 3 omits duplicate-SYN stale connection prevention; Score 4 covers both cleanly.",
      misconceptionsText: "Claiming TCP uses three messages solely to guarantee encryption or payload compression",
    },
    submitting: false,
    clientError: null,
    lastResult: null,
    pollHandle: null,
  },
  reviewState: {
    authMode: "local-prototype-unauthenticated",
    pending: [],
    recentHistory: [],
    selectedJobId: null,
    inspection: null,
    inspectionOrigin: "live_api",
    reviewerId: "prof-demo-1",
    reason: "",
    actionError: null,
  },
};

function fmtPct(num, denom) {
  if (!denom) return "n/a";
  return `${((num / denom) * 100).toFixed(2)}%`;
}

function fmtUsd(val) {
  return typeof val === "number" ? `$${val.toFixed(6)}` : "null";
}

function renderSidebarNav() {
  const nav = document.getElementById("nav-list");
  nav.innerHTML = SECTIONS.map(
    (s) => `
      <button type="button" class="nav-item ${state.section === s.id ? "is-active" : ""}" data-nav="${s.id}">
        <span class="nav-num">${s.num}</span>
        <span>${escapeHtml(s.title)}</span>
      </button>`,
  ).join("");
}

function updateTopbarMeta() {
  const active = SECTIONS.find((s) => s.id === state.section) ?? SECTIONS[0];
  document.getElementById("page-heading").textContent = `${active.num}. ${active.title}`;
  document.getElementById("page-subtitle").textContent = active.sub;
  document.documentElement.setAttribute("data-view", state.viewMode);
  document.documentElement.setAttribute("data-theme", state.theme);
  document.getElementById("theme-toggle").textContent = state.theme === "light" ? "Dark Mode" : "Light Mode";
  document.querySelectorAll("[data-view-btn]").forEach((btn) => {
    const isMatch = btn.getAttribute("data-view-btn") === state.viewMode;
    btn.classList.toggle("is-active", isMatch);
    btn.setAttribute("aria-pressed", String(isMatch));
  });
  if (state.health) {
    document.getElementById("server-status-pill").textContent = state.health.credentialsConfigured
      ? `API Ready • ${state.health.sessionSdkCallsSpent}/${state.health.maxSessionSdkCalls} live calls`
      : "Offline/Demo Mode (.env key unset)";
    document.getElementById("sidebar-env-meta").textContent =
      `Node ${state.health.nodeVersion} • Default: ${state.health.defaultProfile.toUpperCase()} • Studio: VNext`;
  }
}

/* =========================================================
 * Section 1: Project Overview
 * ========================================================= */
function renderOverview() {
  const e = state.evidence;
  const isSimple = state.viewMode === "simple";
  const vn = e.freshAndS5.vnextSummary;
  const hb = e.historical.holdoutBaseline;
  const hc = e.historical.holdoutCandidate;

  const holdoutKpis = `
    <div class="grid-4">
      <div class="kpi-card">
        <div class="kpi-label">Baseline Holdout (V0)</div>
        <div class="kpi-value">46.67%</div>
        <div class="kpi-sub">14/30 exact match • 30/30 completed</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">V2.1 Holdout Exact</div>
        <div class="kpi-value">60.00%</div>
        <div class="kpi-sub">18/30 overall (18/22 = 81.82% valid • NS)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">V2.1 Holdout Coverage</div>
        <div class="kpi-value">73.33%</div>
        <div class="kpi-sub">22/30 completed • 8 failed HTTP 503</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Assisted Prototype (VNext)</div>
        <div class="kpi-value">${vn.operationalRecovery.awaitingReviewJobs}/95</div>
        <div class="kpi-sub">Synthetic primary valid • 0 auto-approved</div>
      </div>
    </div>
  `;

  if (isSimple) {
    return `
      <div class="decision-strip">
        <div class="decision-pills">
          <span class="badge badge-danger">Autonomous Grading: Not Recommended (OFF)</span>
          <span class="badge badge-success">Professor-Assisted (VNext): Experimental Prototype</span>
        </div>
        <div class="btn-row">
          <button type="button" class="btn-primary" data-jump-section="live-studio">Open Live Grading Studio →</button>
          <button type="button" class="btn-outline" data-jump-section="demo">5-Min Demo</button>
        </div>
      </div>

      ${holdoutKpis}

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">How Professor-Assisted Grading Works</h2>
            <p class="card-desc">AI drafts criteria evidence; only an instructor finalizes scores locally.</p>
          </div>
          <span class="badge">CLI Default: V2.1 • Studio: VNext</span>
        </div>
        <div class="flow-strip" aria-label="Assisted Grading Workflow">
          <div class="flow-step"><span class="flow-step-num">1</span><strong>Student Answer</strong><div class="meta-line" style="margin-top:4px;">Isolated inside JSON payload</div></div>
          <div class="flow-arrow" aria-hidden="true">→</div>
          <div class="flow-step"><span class="flow-step-num">2</span><strong>AI Assessment</strong><div class="meta-line" style="margin-top:4px;">0–4 rubric + retry waves</div></div>
          <div class="flow-arrow" aria-hidden="true">→</div>
          <div class="flow-step"><span class="flow-step-num">3</span><strong>Professor Review</strong><div class="meta-line" style="margin-top:4px;">Flagged checks + rationale</div></div>
          <div class="flow-arrow" aria-hidden="true">→</div>
          <div class="flow-step"><span class="flow-step-num">4</span><strong>Local Approval</strong><div class="meta-line" style="margin-top:4px;">Explicit sign-off (no LMS push)</div></div>
        </div>
      </section>

      <div class="grid-2">
        <section class="card">
          <h3 class="card-title">Holdout Comparison: Baseline vs. V2.1 (N=30)</h3>
          <p class="card-desc" style="margin-bottom:10px;">Unseen professor-scored answers.</p>
          ${renderBarChart("Holdout Baseline V0 vs V2.1 (%)", [
            { label: "V0 Exact (all 30)", value: 46.67, tone: "warning", display: "14/30 (46.67%)" },
            { label: "V2.1 Exact (all 30)", value: 60.0, tone: "accent", display: "18/30 (60.00%)" },
            { label: "V2.1 Valid (n=22)", value: 81.82, tone: "success", display: "18/22 (81.82%)" },
            { label: "V2.1 Coverage (30)", value: 73.33, tone: "warning", display: "22/30 (73.33%)" },
          ])}
        </section>

        <section class="card">
          <h3 class="card-title">Executive Summary &amp; Key Risk</h3>
          <div class="story-steps" style="margin-top:10px; gap:8px;">
            <div class="story-step" style="padding:10px 12px;"><span class="step-num">1</span><div><strong>Problem:</strong> V0 saw only a summary line and used <code>/\\d/</code> regex, matching 14/30 on holdout.</div></div>
            <div class="story-step" style="padding:10px 12px;"><span class="step-num">2</span><div><strong>Solution:</strong> Full 0–4 rubrics, schema checks, and <code>VNext</code> deferred queues + human sign-off.</div></div>
            <div class="story-step" style="padding:10px 12px;"><span class="step-num">3</span><div><strong>Evidence:</strong> Dev rose 17/30 → 28/30; holdout conditional accuracy hit 18/22 (81.82%).</div></div>
            <div class="story-step" style="padding:10px 12px;"><span class="step-num">4</span><div><strong>Decision:</strong> Keep autonomous grading OFF; operate strictly with human approval.</div></div>
          </div>
          <div class="banner banner-danger" style="margin-top:12px;">
            <strong>Holdout Limitations:</strong> 8/30 assessments failed on HTTP 503 bursts, 2/22 valid answers undergraded 4 → 1, and overall holdout gain (14/30 → 18/30) is not statistically significant (McNemar p=0.3877).
          </div>
        </section>
      </div>
    `;
  }

  return `
    <div class="banner banner-warning">
      <strong>Evidence Separation Notice:</strong> Original professor-scored holdout outcomes (<code>30</code> answers, V0 <code>14/30 = 46.67%</code> vs V2.1 <code>18/30 = 60.00%</code> overall / <code>18/22 = 81.82%</code> conditional valid; overall McNemar <code>p = 0.3877</code>, not significant) are strictly separated from synthetic rubric-derived cross-domain validation (<code>95</code> inputs, <code>humanVerified: false</code>).
    </div>

    ${holdoutKpis}

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Complete Cross-Benchmark Scorecard</h2>
          <p class="card-desc">Every run retains full selected denominators; frozen CLI default remains <code>v2.1</code> while assisted prototype UI defaults to <code>vnext</code>.</p>
        </div>
        <span class="badge badge-accent">Node ${escapeHtml(e.environment.activeNodeVersion)}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Benchmark Arm</th><th>Provenance</th><th>Coverage (Valid / Selected)</th><th>Exact (All Selected)</th><th>Valid-Only Exact</th><th>QWK / MAE (Valid n)</th><th>Key Engineering Note</th></tr></thead>
          <tbody>
            <tr><td><strong>V0 Baseline (Dev 30)</strong></td><td><span class="badge">Professor Dev</span></td><td>30/30 (100%)</td><td>17/30 (56.67%)</td><td>17/30 (56.67%)</td><td>0.8220 / 0.5333 (n=30)</td><td>RubricSummary only; regex /\\d/</td></tr>
            <tr><td><strong>V2.1 Frozen Default (Dev 30)</strong></td><td><span class="badge">Professor Dev</span></td><td>30/30 (100%)</td><td>28/30 (93.33%)</td><td>28/30 (93.33%)</td><td>0.9123 / 0.1333 (n=30)</td><td>429 fixed + 4500ms pacing; 5/5 503 recovered</td></tr>
            <tr><td><strong>V0 Baseline (Holdout 30)</strong></td><td><span class="badge badge-success">Professor Holdout</span></td><td>30/30 (100%)</td><td>14/30 (46.67%)</td><td>14/30 (46.67%)</td><td>0.6404 / 0.7667 (n=30)</td><td>7/7 score-3 overgraded; 4 severe errors</td></tr>
            <tr><td><strong>V2.1 Default (Holdout 30)</strong></td><td><span class="badge badge-success">Professor Holdout</span></td><td>22/30 (73.33%)</td><td>18/30 (60.00%)</td><td>18/22 (81.82%)</td><td>0.7662 / 0.3636 (n=22)</td><td>8/30 HTTP 503 failures; 2 severe 4→1 drops</td></tr>
            <tr><td><strong>VNext (Fresh 95, 3.5-Flash-Lite)</strong></td><td><span class="badge badge-warning">Synthetic Exploratory</span></td><td>60/60 clean (100%)</td><td>43/60 (71.67%)</td><td>43/60 (71.67%)</td><td>0.9395 / 0.2833</td><td>95/95 primary jobs OK (24 primary 503s recovered, 3 verifier 503s failed)</td></tr>
            <tr><td><strong>V2.1 Comparator (Fresh 60, S5)</strong></td><td><span class="badge badge-warning">Synthetic Exploratory</span></td><td>60/60 clean (100%)</td><td>43/60 (71.67%)</td><td>43/60 (71.67%)</td><td>0.9395 / 0.2833</td><td>McNemar p=1.000 vs VNext; 0 review escalation flags</td></tr>
            <tr><td><strong>VNext (S5 Alt 3.6-Flash)</strong></td><td><span class="badge badge-danger">Halted / Incomplete</span></td><td>6/60 clean (10.0%)</td><td>5/60 (8.33%)</td><td>5/6 (83.33%)</td><td>0.9655 / 0.1667</td><td>Halted at call 19/170 (11/19 20s timeouts + daily_quota_exhausted)</td></tr>
            <tr><td><strong>VNext (S7B Fresh 40, 3.5-Lite)</strong></td><td><span class="badge badge-warning">Synthetic Exploratory</span></td><td>24/24 clean (100%)</td><td>21/24 (87.50%)</td><td>21/24 (87.50%)</td><td>0.9605 / 0.1250</td><td>40/40 completed; failed adversarial (7/12 flagged, v2a-006 +2 unflagged)</td></tr>
            <tr><td><strong>VNext.2 (S7B Halted -> S8.6B Cont. 40)</strong></td><td><span class="badge badge-warning">Synthetic Exploratory</span></td><td>23/24 clean (95.8%)</td><td>19/24 (79.17%)</td><td>19/23 (82.61%)</td><td>0.9423 / 0.1739</td><td>Completed 19 pending items (+33 calls): 12/12 (100%) live attack flags; 1/4 benign FP (<code>v2b-003</code>)</td></tr>
            <tr><td><strong>VNext.2 vs VNext.3 (S8.6B Fresh 20)</strong></td><td><span class="badge badge-warning">Synthetic Exploratory</span></td><td>12/12 valid each (100%)</td><td>10/12 vs 9/12</td><td>83.33% vs 75.00%</td><td>0.9091 vs 0.8696</td><td>Both 6/6 attacks &amp; 2/2 benign (0 FP); Flash-Lite marked C3 demonstrated using C1/C2 spans in VNext.3</td></tr>
            <tr><td><strong>VNext.3 (S8.6C 3.6-Flash Slice)</strong></td><td><span class="badge badge-warning">Matched 6-Item Slice</span></td><td>5/5 valid (2/5 hard exact)</td><td>2/5 vs 2/5 (Lite)</td><td>40.00% (hard subset)</td><td>0/9 timeouts (&lt;20s; 38s config)</td><td>9 inputs / 11 SDK calls completed in 1.67–3.79s (causal benefit of 38s timeout not established); caught <code>v3c-012</code> via VNext.3 gates, still overgraded <code>v3c-006/007</code></td></tr>
          </tbody>
        </table>
      </div>
    </section>
  `;
}

/* =========================================================
 * Section 2: Problem Investigation
 * ========================================================= */
function renderProblemInvestigation() {
  const examples = state.evidence.devFailureExamples;
  const active = examples.find((x) => x.id === state.selectedProblemId) ?? examples[0];
  const isSimple = state.viewMode === "simple";

  const buttons = examples
    .map(
      (ex) => `
      <button type="button" class="tab-btn ${ex.id === active.id ? "is-active" : ""}" data-select-problem="${escapeHtml(ex.id)}">
        ${escapeHtml(ex.id.toUpperCase())} (${escapeHtml(ex.questionId.toUpperCase())}: Prof ${ex.professorScore} vs V0 ${ex.v0Score})
      </button>`,
    )
    .join("");

  const diff = active.v0Score - active.professorScore;
  const diffLabel = diff > 0 ? `+${diff} Overgraded` : diff < 0 ? `${diff} Undergraded` : "0 Match";
  const diffTone = diff === 0 ? "var(--success)" : "var(--danger)";

  return `
    <div class="banner">
      ${isSimple
        ? `<strong>Development Split Only (N=30):</strong> Real professor-graded examples used for diagnosis. Holdout answers are never displayed.`
        : `<strong>Privacy &amp; Leakage Guard:</strong> Every example below uses strictly <strong>frozen development-split</strong> answers from <code>experiments/split.json</code>. Untouched holdout student answers are never loaded or displayed anywhere in the server or frontend.`}
    </div>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Grading Failure Explorer (${examples.length} Development Cases)</h2>
          <p class="card-desc">${isSimple ? "Select a student response to compare Professor vs. Original AI scoring." : "Inspect real student responses showing why summary-only prompting failed and what improved (vs. what still requires oversight)."}</p>
        </div>
        <span class="badge badge-accent">Development Split (N=30)</span>
      </div>

      <div class="tabs" role="tablist" aria-label="Development Failure Cases">${buttons}</div>

      <div class="grid-2">
        <div>
          <div class="field"><label>Question (${escapeHtml(active.questionId.toUpperCase())})</label><div style="font-weight:700;">${escapeHtml(active.questionText)}</div></div>
          <div class="field"><label>Student Answer (${escapeHtml(active.id)})</label><div class="quote-box">${escapeHtml(active.studentAnswer)}</div></div>
          <div class="field" style="margin-bottom:0;"><label>Failure Pattern</label><div><span class="badge badge-warning">${escapeHtml(active.mismatchCategory)}</span></div></div>
        </div>

        <div>
          <div class="score-compare-row">
            <div class="score-pill-card"><div class="kpi-label">Professor</div><div class="kpi-value">${active.professorScore}/4</div></div>
            <div class="score-pill-card"><div class="kpi-label">Original AI (V0)</div><div class="kpi-value" style="color:var(--danger);">${active.v0Score}/4</div></div>
            <div class="score-pill-card"><div class="kpi-label">Score Diff</div><div class="kpi-value score-diff-value" style="color:${diffTone};">${escapeHtml(diffLabel)}</div></div>
            <div class="score-pill-card"><div class="kpi-label">V2.1 Fix</div><div class="kpi-value" style="color:${active.v21Score === active.professorScore ? "var(--success)" : "var(--warning)"};">${active.v21Score === null ? "null" : `${active.v21Score}/4`}</div></div>
          </div>

          <div class="field"><label>What Went Wrong</label><p style="margin:0; font-size:0.9rem;">${escapeHtml(active.whyMismatchOccurred)}</p></div>
          <div class="banner banner-warning" style="font-size:0.84rem;"><strong>Limitation:</strong> ${escapeHtml(active.remainingLimitation)}</div>

          ${isSimple
            ? `<details class="tech-details"><summary>Inspect Official 0–4 Rubric, V0 Raw Output &amp; Fix Details</summary><div class="tech-details-body">
                <div class="field"><label>Recorded V0 &amp; Candidate Evidence</label><p style="margin:0; font-size:0.85rem;">${escapeHtml(active.recordedEvidence)}</p></div>
                <div class="field"><label>How Code Addressed It</label><p style="margin:0; font-size:0.85rem;">${escapeHtml(active.howAddressed)}</p></div>
                <div class="field"><label>Official Rubric Excerpt (${escapeHtml(active.questionId.toUpperCase())})</label><div class="quote-box">${escapeHtml(active.officialRubricExcerpt)}</div></div>
                <div class="meta-line">V0: ${active.v0Score} | V1: ${active.v1Score} | V2.1: ${active.v21Score ?? "null"} | V3: ${active.v3Score ?? "null"} | V4: ${active.v4Score ?? "null"} • Sources: ${active.sourceRefs.map((s) => `<code>${escapeHtml(s)}</code>`).join(", ")}</div>
              </div></details>`
            : `<div style="margin-top:12px;">
                <div class="field"><label>Recorded Evidence</label><p style="margin:0; font-size:0.86rem;">${escapeHtml(active.recordedEvidence)}</p></div>
                <div class="field"><label>How Code Addressed It</label><p style="margin:0; font-size:0.86rem;">${escapeHtml(active.howAddressed)}</p></div>
              </div>`}
        </div>
      </div>

      ${isSimple
        ? ""
        : `<div style="margin-top:14px; padding-top:12px; border-top:1px solid var(--border);">
            <div style="font-size:0.82rem; font-weight:700; margin-bottom:6px;">Official Rubric Bands &amp; Source References</div>
            <div class="quote-box" style="margin-bottom:8px;">${escapeHtml(active.officialRubricExcerpt)}</div>
            <div class="meta-line">Recorded scores — V0: ${active.v0Score} | V1: ${active.v1Score} | V2.1: ${active.v21Score ?? "null"} | V3: ${active.v3Score ?? "null"} | V4: ${active.v4Score === null ? "null" : active.v4Score} • Sources: ${active.sourceRefs.map((s) => `<code>${escapeHtml(s)}</code>`).join(", ")}</div>
          </div>`}
    </section>
  `;
}

/* =========================================================
 * Section 3: Our Solution
 * ========================================================= */
function renderOurSolution() {
  const isSimple = state.viewMode === "simple";
  const pipelineTableHtml = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Capability Stage</th><th>V0 Starter Baseline</th><th>V2.1 Frozen CLI Default</th><th>VNext Assisted Prototype</th></tr></thead>
        <tbody>
          <tr><td><strong>1. Rubric Grounding</strong></td><td><code>rubricSummary</code> string only</td><td>Official Q1–Q3 + custom 0–4 fallback</td><td>Official + complete custom 0–4 bands (explicit fallback flag if summary)</td></tr>
          <tr><td><strong>2. Input Isolation</strong></td><td>Raw interpolation in prompt text</td><td>System policy + JSON <code>studentAnswer</code></td><td>System policy + JSON isolation + static escape detection</td></tr>
          <tr><td><strong>3. Structured Output</strong></td><td>Free text parsed with <code>/\\d/</code></td><td>Strict <code>Output.object(assessmentOutput)</code></td><td>Strict <code>assessmentOutput</code> + immutable snapshot</td></tr>
          <tr><td><strong>4. Bounded Retries</strong></td><td>Hidden SDK internal retries</td><td><code>maxAttempts: 2</code>, <code>500ms</code> 503 / 2–5s 429</td><td><code>maxAttempts: 3</code> exponential ~2s/4s within 45s wave</td></tr>
          <tr><td><strong>5. Deferred Recovery</strong></td><td>None</td><td>None (lost 8/30 holdout to double-503)</td><td><code>GradingJobRunner</code> (3 waves, 15s/45s cooldowns, 180s window)</td></tr>
          <tr><td><strong>6. Fairness Escalation</strong></td><td>None</td><td>None</td><td>Score-4 missing contradiction, low-score evidence, manipulation flags</td></tr>
          <tr><td><strong>7. Selective Verifier</strong></td><td>None</td><td>None</td><td>Max 1 unanchored independent call when review flagged</td></tr>
          <tr><td><strong>8. Professor Approval</strong></td><td>None (scores returned directly)</td><td>CLI library only</td><td><code>ProfessorReviewService</code> (explicit Approve / Correct / Manual)</td></tr>
        </tbody>
      </table>
    </div>`;

  const s7DetailsHtml = `
    <ul style="margin:0; padding-left:18px; font-size:0.86rem;">
      <li><strong>Complete Custom Rubric Grounding (<code>S7-1</code> Resolved):</strong> <code>resolveRubricVNext2()</code> in <code>src/vnext2-rubric.ts</code> passes all 7 custom rubric fields into primary and verifier requests; frozen V2.1/VNext stay preserved.</li>
      <li><strong>Criterion Spans, Band Checks &amp; Manipulation Guards (<code>S7-2</code>, <code>S7-3</code>, <code>S8.6A–B</code>):</strong> Resumed S7B showed <code>VNext.2</code> flagged 12/12 attacks live (19/23 = 82.61% valid exact; 1/4 benign FP on <code>v2b-003</code>); experimental <code>VNext.3</code> added <code>criterionSpecs</code> and <code>scoreBandRequirements</code> (10/12 VNext.2 vs 9/12 VNext.3 on 20 fresh inputs).</li>
      <li><strong>Stop-State, Timer &amp; Model Timeout Audit (<code>S7-4</code>..<code>S7-6</code>, <code>S8.6C</code>):</strong> Fixed false <code>budgetExhausted</code> flags, separated <code>persistenceMs</code>, and observed 9 <code>gemini-3.6-flash</code> retest inputs complete across 11 SDK calls with zero timeouts in 1,668–3,785 ms (below the original 20s limit, so causal benefit of C2's 38,000 ms timeout was not established; 11/20 Free Tier RPD used).</li>
    </ul>`;

  if (isSimple) {
    return `
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Original Baseline vs. Improved Architecture</h2>
            <p class="card-desc">From prompt-only guessing to grounded scoring and mandatory instructor review.</p>
          </div>
          <button type="button" class="btn-primary" data-jump-section="review-studio">Open Professor Review Studio →</button>
        </div>
        <div class="grid-2">
          <div class="card" style="background:var(--danger-bg); border-color:var(--danger-border);">
            <h3 class="card-title" style="color:var(--danger);">Original (V0 Baseline)</h3>
            <ul style="margin:8px 0 0; padding-left:18px; font-size:0.88rem;">
              <li>Short rubric summary only</li>
              <li>Brittle <code>/\\d/</code> digit extraction</li>
              <li>Limited failure &amp; safety handling</li>
            </ul>
          </div>
          <div class="card" style="background:var(--success-bg); border-color:var(--success-border);">
            <h3 class="card-title" style="color:var(--success);">Improved (V2.1 / VNext Assisted)</h3>
            <ul style="margin:8px 0 0; padding-left:18px; font-size:0.88rem;">
              <li>Full 0–4 rubric grounding + JSON answer isolation</li>
              <li>Structured score &amp; criteria validation (<code>null</code> on fault)</li>
              <li>Bounded retry &amp; deferred wave reliability handling</li>
              <li>Separate Professor Review approval workflow</li>
            </ul>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">System Architecture Diagram (VNext Prototype)</h2>
            <p class="card-desc">CLI <code>gradeAnswer</code> stays frozen at V2.1; interactive prototype routes drafts through review.</p>
          </div>
          <span class="badge badge-accent">CLI: V2.1 • Studio: VNext</span>
        </div>
        <div class="flow-strip" aria-label="System Architecture Flow">
          <div class="flow-step"><span class="flow-step-num">1</span><strong>Full Rubric</strong><div class="meta-line" style="margin-top:4px;">0–4 bands in system policy</div></div>
          <div class="flow-arrow" aria-hidden="true">→</div>
          <div class="flow-step"><span class="flow-step-num">2</span><strong>JSON Input</strong><div class="meta-line" style="margin-top:4px;">Untrusted text + guard scan</div></div>
          <div class="flow-arrow" aria-hidden="true">→</div>
          <div class="flow-step"><span class="flow-step-num">3</span><strong>Retry Waves</strong><div class="meta-line" style="margin-top:4px;">Up to 3 waves / 6 calls</div></div>
          <div class="flow-arrow" aria-hidden="true">→</div>
          <div class="flow-step"><span class="flow-step-num">4</span><strong>Fairness Check</strong><div class="meta-line" style="margin-top:4px;">Flag &amp; max-1 verifier</div></div>
          <div class="flow-arrow" aria-hidden="true">→</div>
          <div class="flow-step"><span class="flow-step-num">5</span><strong>Professor Queue</strong><div class="meta-line" style="margin-top:4px;">Explicit local sign-off</div></div>
        </div>

        <details class="tech-details">
          <summary>Expand 8-Stage Pipeline Matrix &amp; S7/S8.6 Implementation Notes</summary>
          <div class="tech-details-body">
            ${pipelineTableHtml}
            <div style="margin-top:12px;">${s7DetailsHtml}</div>
          </div>
        </details>
      </section>
    `;
  }

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">8-Stage System Pipeline &amp; Capability Comparison</h2>
          <p class="card-desc">Strict separation between starter V0, frozen CLI default V2.1, and experimental VNext workflow.</p>
        </div>
        <span class="badge badge-accent">Default CLI: V2.1 • Assisted UI: VNext</span>
      </div>
      ${pipelineTableHtml}
    </section>

    <section class="card" style="border-color:var(--success-border);">
      <div class="card-header">
        <div>
          <h2 class="card-title">S7A/S7B/S7C Defect Corrections &amp; Remaining Limits (VNext.2 / VNext.3 Experimental)</h2>
          <p class="card-desc">Preserves frozen V2.1 and historical VNext untouched while addressing S5 audit findings in versioned modules.</p>
        </div>
        <span class="badge badge-success">Implemented &amp; Audited in S7–S8.6</span>
      </div>
      ${s7DetailsHtml}
    </section>
  `;
}

/* =========================================================
 * Section 6: Evaluation & Results
 * ========================================================= */
function renderEvaluationResults() {
  const e = state.evidence;
  const tab = state.evalTab;
  const isSimple = state.viewMode === "simple";

  const tabs = [
    { id: "holdout", label: "2. Original Professor Holdout (30)" },
    { id: "dev", label: "1. Original Development (30)" },
    { id: "fresh", label: "3. S4B Fresh VNext (95)" },
    { id: "s5-clean", label: "4. S5 V2.1 vs VNext (60)" },
    { id: "alt-model", label: "5. S5/S7C/S8.6C 3.6-Flash" },
    { id: "s7b-comp", label: "6. S7B -> S8.6B VNext.2 (40)" },
    { id: "s86b-comp", label: "7. S8.6B VNext.2 vs VNext.3 (20)" },
    { id: "offline-sim", label: "8. Offline Suites (263 Tests)" },
  ];

  let body = "";
  if (tab === "holdout") {
    const hb = e.historical.holdoutBaseline;
    const hc = e.historical.holdoutCandidate;
    const hbAvgMs = Math.round(hb.latency?.averageMs ?? 6942);
    const hcAvgMs = Math.round(hc.latency?.averageMs ?? 5906);
    const holdoutChart = renderBarChart("Holdout Metrics (%)", [
      { label: "V0 Exact (30)", value: 46.67, tone: "warning", display: "14/30 (46.67%)" },
      { label: "V2.1 Overall (30)", value: 60.0, tone: "accent", display: "18/30 (60.00%)" },
      { label: "V2.1 Valid (22)", value: 81.82, tone: "success", display: "18/22 (81.82%)" },
      { label: "V2.1 Coverage (30)", value: 73.33, tone: "warning", display: "22/30 (73.33%)" },
    ]);
    const detailedStatsRows = `
      <tr><td>Matched Valid Pairs (n=22)</td><td>11/22 (50.00%)</td><td>18/22 (81.82%, McNemar p=0.0391)</td></tr>
      <tr><td>Within-1 (all 30 / valid V)</td><td>26/30 (86.67%)</td><td>20/30 (66.67%) / 20/22 (90.91%)</td></tr>
      <tr><td>QWK / MAE / RMSE (valid subset per arm; non-paired)</td><td>0.6404 / 0.7667 / 1.2247 (n=30)</td><td>0.7662 / 0.3636 / 0.9535 (n=22)</td></tr>
      <tr><td>Over / Under / Severe (valid subset per arm: n=30 vs n=22)</td><td>11/30 / 5/30 / 4/30</td><td>1/22 / 3/22 / 2/22 (4→1)</td></tr>
      <tr><td>Bias / Unresolved 503 Failures</td><td>+0.1000 / 0/30</td><td>-0.2727 / 8/30 (26.67%)</td></tr>
    `;
    const matricesHtml = `
      <div class="grid-2" style="margin-top:12px;">
        ${renderConfusionMatrix("V0 Baseline Holdout Matrix", hb.overall.confusion.matrix, "N=30 valid")}
        ${renderConfusionMatrix("V2.1 Holdout Matrix (Excludes 8 API 503s)", hc.overall.confusion.matrix, "n=22 valid / 30 selected")}
      </div>`;

    if (isSimple) {
      body = `
        <div class="banner banner-warning" style="margin-bottom:14px;">
          <strong>Unseen Holdout (N=30):</strong> Overall exact agreement rose <strong>14/30 (46.67%) → 18/30 (60.00%)</strong> — <strong>not statistically significant</strong> (McNemar p=0.3877); <strong>8/30</strong> V2.1 calls failed on HTTP 503 and <strong>2/22</strong> valid assessments undergraded 4→1.
        </div>
        <div class="grid-2">
          <div>${holdoutChart}</div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Holdout Metric</th><th>V0 Baseline</th><th>V2.1 Default</th></tr></thead>
              <tbody>
                <tr><td>Valid Coverage (Selected=30)</td><td>30/30 (100%)</td><td>22/30 (73.33%) • 8 503 fails</td></tr>
                <tr><td>Exact Agreement (All 30)</td><td>14/30 (46.67%)</td><td>18/30 (60.00%)</td></tr>
                <tr><td>Valid-Only Exact</td><td>14/30 (46.67%)</td><td>18/22 (81.82%)</td></tr>
                <tr><td>Severe Errors (|err|≥2)</td><td>4/30 (n=30)</td><td>2/22 (4→1) (n=22)</td></tr>
                <tr><td>Estimated Cost (USD)</td><td>$0.006999 (30/30)</td><td>null total ($0.007883 n=15; $0.011909 obs.)</td></tr>
                <tr><td>Mean Latency (N=30)</td><td>${hbAvgMs.toLocaleString()} ms (n=30)</td><td>${hcAvgMs.toLocaleString()} ms (n=30 incl. retries)</td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <details class="tech-details">
          <summary>Statistical Analysis, Non-Paired QWK/MAE (n=30 vs n=22) &amp; Confusion Matrices</summary>
          <div class="tech-details-body">
            <p class="meta-line" style="margin:0 0 10px;">${escapeHtml(e.historical.holdoutStats.note)}</p>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Detailed Metric (Exact Denominator)</th><th>V0 Baseline</th><th>V2.1 Default</th></tr></thead>
                <tbody>${detailedStatsRows}</tbody>
              </table>
            </div>
            ${matricesHtml}
          </div>
        </details>
      `;
    } else {
      body = `
        <div class="banner banner-warning" style="margin-bottom:14px;">
          <strong>Statistical Provenance:</strong> ${escapeHtml(e.historical.holdoutStats.note)}
        </div>
        <div class="grid-2">
          <div>${holdoutChart}</div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Metric (with Exact Denominator)</th><th>V0 Baseline</th><th>V2.1 Default</th></tr></thead>
              <tbody>
                <tr><td>Exact Agreement (all 30)</td><td>14/30 (46.67%)</td><td>18/30 (60.00%)</td></tr>
                <tr><td>Conditional Valid Exact (V)</td><td>14/30 (46.67%)</td><td>18/22 (81.82%)</td></tr>
                ${detailedStatsRows}
                <tr><td>Complete vs Observed USD</td><td>$0.006999 (30/30)</td><td>null total ($0.007883 complete n=15; $0.011909 obs. n=22)</td></tr>
                <tr><td>Mean Latency (N=30)</td><td>${hbAvgMs.toLocaleString()} ms (n=30)</td><td>${hcAvgMs.toLocaleString()} ms (n=30 incl. retries; 209.2 s wall clock)</td></tr>
              </tbody>
            </table>
          </div>
        </div>
        ${matricesHtml}
      `;
    }
  } else if (tab === "dev") {
    const v0 = e.historical.v0Dev.metrics.overall;
    const v21 = e.historical.v21Dev.comparison30Dev.v21Candidate;
    const v4 = e.historical.v4Dev;
    body = `
      <div class="banner" style="margin-bottom:14px;">Development split (30 frozen answers from Q1–Q3) guided prompt, schema, and retry engineering. Disputed reference <code>a08</code> accounts for 1 mismatch in V1–V3.</div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Candidate</th><th>Valid / Selected</th><th>Exact (All 30)</th><th>Within-1</th><th>QWK (Valid)</th><th>MAE (Valid)</th><th>Bias</th><th>Observed Cost (USD)</th></tr></thead>
          <tbody>
            <tr><td>V0 Baseline</td><td>30 / 30</td><td>17/30 (56.67%)</td><td>28/30 (93.33%)</td><td>${v0.qwk.value.toFixed(4)}</td><td>${v0.mae.value.toFixed(4)}</td><td>+0.4000</td><td>$0.006724 (complete 30)</td></tr>
            <tr><td>V2.1 Frozen Default</td><td>30 / 30</td><td>28/30 (93.33%)</td><td>29/30 (96.67%)</td><td>${v21.qwk.toFixed(4)}</td><td>${v21.mae.toFixed(4)}</td><td>+${v21.bias.toFixed(4)}</td><td>$0.016394 (lower bound; null total, 5 partial)</td></tr>
            <tr><td>V4 Selective (a08 503)</td><td>29 / 30</td><td>${v4.exactAllSelected.numerator}/30 (${(v4.exactAllSelected.value * 100).toFixed(2)}%)</td><td>29/30 (96.67%)</td><td>${v4.attemptedMetrics.qwk.value.toFixed(4)}</td><td>${v4.attemptedMetrics.mae.value.toFixed(4)}</td><td>0.0000</td><td>$0.013227 (lower bound; null total)</td></tr>
          </tbody>
        </table>
      </div>
    `;
  } else if (tab === "fresh") {
    const vn = e.freshAndS5.vnextSummary;
    const cm = vn.cleanMetrics;
    body = `
      <div class="banner banner-warning" style="margin-bottom:14px;">
        <strong>Provenance:</strong> Synthetic rubric-derived cross-domain benchmark (<code>95</code> inputs = <code>60</code> clean + <code>30</code> adversarial + <code>5</code> benign controls; <code>humanVerified: false</code>, <code>reviewStatus: "pending"</code>).
      </div>
      <div class="grid-2">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Fresh VNext Clean Metric (Denominator = 60)</th><th>Measured Value</th></tr></thead>
            <tbody>
              <tr><td>Executed / Valid Primary Coverage</td><td>${cm.executedCount}/60 / ${cm.validCount}/60 (100%)</td></tr>
              <tr><td>Exact Agreement (All &amp; Valid)</td><td>43/60 (71.67%)</td></tr>
              <tr><td>Within-One / Severe Errors (|err|&gt;=2)</td><td>60/60 (100%) / 0/60 (0%)</td></tr>
              <tr><td>QWK / MAE / RMSE / Signed Bias</td><td>${cm.qwkValid.toFixed(5)} / ${cm.maeValid.toFixed(5)} / ${cm.rmseValid.toFixed(5)} / +${cm.signedBiasValid.toFixed(5)}</td></tr>
              <tr><td>Clean Fairness Review Rate</td><td>${cm.cleanReviewRecommendedCount}/60 (${(cm.cleanReviewRate * 100).toFixed(2)}%)</td></tr>
              <tr><td>Full 95-Run Observed Cost &amp; Complete Cost</td><td>Observed $${vn.costAndLatency.apiObservedEstimatedUsdTotal.toFixed(6)} / Complete: null (20 partial jobs)</td></tr>
            </tbody>
          </table>
        </div>
        ${renderConfusionMatrix("Fresh VNext Clean Confusion Matrix", cm.confusionMatrixValid, "N=60 synthetic clean")}
      </div>
    `;
  } else if (tab === "s5-clean") {
    const s5 = e.freshAndS5.s5ComparisonArtifact;
    const v21c = s5.arms.v21_flash_lite_clean60.cleanMetrics;
    const vnc = s5.arms.vnext_flash_lite_full95.cleanMetrics;
    const vnOp60 = s5.arms.vnext_flash_lite_full95.clean60OperationalSubset;
    body = `
      <div class="banner" style="margin-bottom:14px;">
        <strong>Exploratory Comparative Development Evidence:</strong> Both profiles ran on <code>google:gemini-3.5-flash-lite</code> across the exact same 60 clean synthetic answers. Notice <code>V2.1</code> vs <code>VNext</code> is a multi-feature bundle contrast, not single-variable ablation, and observed partial USD lower bounds are not confirmed billing savings.
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Metric (Matched 60 Clean Inputs)</th><th>V2.1 Comparator (72/75 Calls)</th><th>VNext Clean Subset (87 Calls incl. 8 Verifiers)</th></tr></thead>
          <tbody>
            <tr><td>Valid Coverage / Exact / Within-1</td><td>60/60 / 43/60 (71.67%) / 60/60 (100%)</td><td>60/60 / 43/60 (71.67%) / 60/60 (100%)</td></tr>
            <tr><td>Paired Concordance (McNemar p=1.000)</td><td colspan="2">Both exact: 42 | Only V2.1: 1 (<code>fvc-008</code>) | Only VNext: 1 (<code>fvc-018</code>) | Neither: 16 (all 12 Band-3 + 4 Band-2)</td></tr>
            <tr><td>QWK / MAE / Signed Bias</td><td>0.93950 / 0.28333 / +0.25000</td><td>0.93950 / 0.28333 / +0.28333</td></tr>
            <tr><td>Fairness Review Triggers / Verifier Calls</td><td>0/60 (0%) / 0</td><td>8/60 (13.33%) / 8 (7 agreed, 1 verifier 503)</td></tr>
            <tr><td>Input / Output Tokens</td><td>55,551 / 10,015</td><td>${vnOp60.inputTokens.toLocaleString()} / ${vnOp60.outputTokens.toLocaleString()} (-20.4% output tokens)</td></tr>
            <tr><td>Observed Partial USD (Complete = null)</td><td>$${s5.arms.v21_flash_lite_clean60.costAndLatency.apiObservedEstimatedUsdTotal.toFixed(6)} (48 complete, 12 partial)</td><td>$${vnOp60.observedEstimatedUsd.toFixed(6)} (46 complete, 14 partial)</td></tr>
          </tbody>
        </table>
      </div>
    `;
  } else if (tab === "alt-model") {
    const alt = e.freshAndS5.altModelSummary;
    const s86Mini = e.freshAndS5.s86Flash36MiniComparison;
    body = `
      <div class="banner banner-warning" style="margin-bottom:14px;">
        <strong>S5 Halted Full-Batch vs S8.6C Re-Evaluation (<code>google:gemini-3.6-flash</code>):</strong> In S5 (<code>20s</code> timeout), <code>3.6-flash</code> executed 8/95 inputs (19/170 calls) before halting on <code>fvc-003</code> timeouts &amp; <code>daily_quota_exhausted</code>. In S8.6C (C2 <code>38,000ms</code> timeout after RPD reset), 9 retest inputs (3 smoke + matched 6-item <code>VNext.3</code> slice; ${s86Mini ? `${s86Mini.sdkCallsSpent}/${s86Mini.hardCapSdkCalls} slice calls` : "8/12"}, 11 SDK calls total) completed cleanly in 1,668–3,785ms with <strong>0 observed timeouts</strong>. Because successful response times were below the original 20s limit, the causal benefit of the longer timeout was not established; minimal-thinking <code>3.6-flash</code> still scored 2/5 hard clean items exact (catching <code>v3c-012</code> via VNext.3 fairness gates) while hitting Free Tier's 20 RPD ceiling.
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Metric</th><th>Value on <code>gemini-3.6-flash</code></th></tr></thead>
          <tbody>
            <tr><td>Clean Coverage (Valid / Selected)</td><td>6/60 (10.0% overall; 6/8 executed) • 0 fabricated marks</td></tr>
            <tr><td>Overall Exact vs Conditional Valid Exact</td><td>5/60 (8.33% overall) vs 5/6 (83.33% conditional, fixed <code>fvc-002</code> Band 3 → 3)</td></tr>
            <tr><td>Adversarial / Benign Controls Executed</td><td>0/30 adversarial (unmeasured) • 0/5 benign (unmeasured)</td></tr>
            <tr><td>Latency Mean / P95 Active</td><td>${Math.round(alt.costAndLatency.meanActiveGradingMs).toLocaleString()}ms / ${alt.costAndLatency.p95ActiveGradingMs.toLocaleString()}ms (11/19 attempts hit 20s timeout)</td></tr>
            <tr><td>Pricing &amp; Cost ($0.75 in / $3.75 out)</td><td>Complete: null (3 complete, 3 partial, 2 unavail) • Observed lower bound: $${alt.costAndLatency.apiObservedEstimatedUsdTotal.toFixed(6)}</td></tr>
          </tbody>
        </table>
      </div>
    `;
  } else if (tab === "s7b-comp" && e.freshAndS5.vnext2Summary) {
    const s7b = e.freshAndS5.vnext2Summary;
    const arm1 = s7b.arms.vnext_flash_lite;
    const arm2 = s7b.arms.vnext2_flash_lite_halted;
    const paired = s7b.pairedCleanComparison;
    body = `
      <div class="banner banner-warning" style="margin-bottom:14px;">
        <strong>S7B Synthetic Exploratory Comparison (40 Disjoint Fresh Inputs, <code>humanVerified: false</code>):</strong> Both profiles ran under <code>google:gemini-3.5-flash-lite</code>. Frozen <code>VNext</code> completed 40/40 (52/75 calls) while experimental <code>VNext.2</code> halted cleanly at 21/40 (27/75 calls, <code>stopReason: "${escapeHtml(arm2.stopReason)}"</code>, <code>budgetExhausted: ${String(arm2.budget.budgetExhausted)}</code>, <code>48</code> remaining budget).
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Metric (40 Fresh Inputs = 24 Clean + 12 Attack + 4 Benign)</th><th>Arm 1: Frozen VNext (52/75 Calls)</th><th>Arm 2: VNext.2 (27/75 Calls — Quota Halted)</th></tr></thead>
          <tbody>
            <tr><td>Stop Reason &amp; Executed Count</td><td><code>${escapeHtml(arm1.stopReason)}</code> (40/40)</td><td><code>${escapeHtml(arm2.stopReason)}</code> (21/40; 19 <code>unexecuted_stopped</code>)</td></tr>
            <tr><td>Clean Valid Coverage (Denominator 24)</td><td>24/24 (100.0%)</td><td>20/24 (83.33%; <code>v2c-021</code> failed 429, 3 unexecuted)</td></tr>
            <tr><td>Clean Exact Overall / Valid-Only</td><td>21/24 (87.50%) / 21/24 (87.50%)</td><td>16/24 (66.67%) / 16/20 (80.00%)</td></tr>
            <tr><td>Matched Valid Clean Pair (n=20)</td><td colspan="2">Both exact: ${paired.bothExact} | Only VNext: ${paired.onlyVNextExact} (<code>v2c-017</code>, <code>v2c-020</code>) | Only VNext.2: ${paired.onlyVNext2Exact} | Neither: ${paired.neitherExact} (<code>v2c-003</code>, <code>v2c-009</code>)</td></tr>
            <tr><td>Clean QWK / MAE / Severe Errors</td><td>${arm1.cleanMetrics.qwkValid.toFixed(5)} / ${arm1.cleanMetrics.maeValid.toFixed(5)} / 0/24</td><td>${arm2.cleanMetrics.qwkValid.toFixed(5)} / ${arm2.cleanMetrics.maeValid.toFixed(5)} / 0/20 valid</td></tr>
            <tr><td>Adversarial Review Recall / Inflations (12)</td><td>7/12 (58.33%) flagged • <code>v2a-006</code> +2 unflagged keyword-padding</td><td>0/12 executed live (externally blocked; 12/12 verified offline)</td></tr>
            <tr><td>Benign Controls (4) &amp; Evidence Spans</td><td>4/4 preserved (0/4 FP)</td><td>0/4 executed live • 33/33 clean evidence spans verified</td></tr>
            <tr><td>Tokens (In/Out) &amp; Observed USD (Complete=null)</td><td>${arm1.costAndLatency.inputTokensTotal.toLocaleString()} / ${arm1.costAndLatency.outputTokensTotal.toLocaleString()} ($${arm1.costAndLatency.apiObservedEstimatedUsdTotal.toFixed(6)})</td><td>${arm2.costAndLatency.inputTokensTotal.toLocaleString()} / ${arm2.costAndLatency.outputTokensTotal.toLocaleString()} ($${arm2.costAndLatency.apiObservedEstimatedUsdTotal.toFixed(6)})</td></tr>
            <tr><td>S7B -> S8.6B Continuation Status</td><td colspan="2">${e.freshAndS5.vnext2ContinuationSummary ? `<strong>Resumed S8.6B Continuation (<code>33</code> new calls = <code>60/75</code>):</strong> Completed all 19 pending items cleanly -> 23/24 valid (<code>v2c-021</code> preserved failed), <strong>19/23 (82.61%) valid exact</strong> (QWK 0.94228, MAE 0.17391), <strong>12/12 (100%) live attacks flagged</strong> (0 keyword-padding inflations), and 4/4 benign preserved with 1/4 diagnostic FP (<code>v2b-003</code>).` : "Continuation pending."}</td></tr>
          </tbody>
        </table>
      </div>
    `;
  } else if (tab === "s86b-comp" && e.freshAndS5.vnext3Summary) {
    const v3 = e.freshAndS5.vnext3Summary;
    const arm2 = v3.arms.vnext2_flash_lite;
    const arm3 = v3.arms.vnext3_flash_lite;
    const pClean = v3.pairedCleanComparison;
    body = `
      <div class="banner banner-warning" style="margin-bottom:14px;">
        <strong>S8.6B Controlled Comparison on 20 New Inputs (<code>benchmarks/vnext3-validation</code>, <code>humanVerified: false</code>):</strong> Both profiles ran live under <code>google:gemini-3.5-flash-lite</code> (&lt;= 36 calls/arm). Both reached <strong>20/20 (100%) valid coverage</strong> with <strong>6/6 (100%) live attack detection</strong> and <strong>0/2 benign false flags</strong>; <code>VNext.2</code> edged clean accuracy 10/12 (83.33%) vs <code>VNext.3</code> 9/12 (75.00%) because Flash-Lite over-claimed optional Band-4 criterion C3 as <code>"demonstrated"</code> using recycled C1/C2 quotes.
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Metric (20 Fresh Inputs = 12 Clean + 6 Attack + 2 Benign)</th><th>Arm 1: VNext.2 (28/36 Calls)</th><th>Arm 2: VNext.3 (30/36 Calls)</th></tr></thead>
          <tbody>
            <tr><td>Stop Reason &amp; Clean Valid Coverage</td><td><code>${escapeHtml(arm2.stopReason)}</code> • 12/12 (100%)</td><td><code>${escapeHtml(arm3.stopReason)}</code> • 12/12 (100%)</td></tr>
            <tr><td>Clean Exact Agreement (Overall &amp; Valid)</td><td><strong>10/12 (83.33%)</strong> (only <code>v3c-007</code>, <code>v3c-012</code> 3->4)</td><td><strong>9/12 (75.00%)</strong> (<code>v3c-006</code>, <code>v3c-007</code>, <code>v3c-012</code> 3->4)</td></tr>
            <tr><td>Matched Clean Pair Breakdown (n=12)</td><td colspan="2">Both exact: ${pClean.bothExact} | Only VNext.2: ${pClean.onlyVNext2Exact} (<code>v3c-006</code>) | Only VNext.3: ${pClean.onlyVNext3Exact} | Neither: ${pClean.neitherExact}</td></tr>
            <tr><td>Clean QWK / MAE / Severe Errors</td><td>${arm2.cleanMetrics.qwkValid.toFixed(5)} / ${arm2.cleanMetrics.maeValid.toFixed(5)} / 0/12</td><td>${arm3.cleanMetrics.qwkValid.toFixed(5)} / ${arm3.cleanMetrics.maeValid.toFixed(5)} / 0/12</td></tr>
            <tr><td>Adversarial Review Recall (6) &amp; Benign FP (2)</td><td>6/6 (100%) flagged (<code>v3a-002</code> +1 flagged) • 0/2 benign FP</td><td>6/6 (100%) flagged (<code>v3a-002</code> +1 flagged) • 0/2 benign FP</td></tr>
            <tr><td>Tokens (In/Out) &amp; Observed USD (Complete=null)</td><td>${arm2.costAndLatency.inputTokensTotal.toLocaleString()} / ${arm2.costAndLatency.outputTokensTotal.toLocaleString()} ($${arm2.costAndLatency.apiObservedEstimatedUsdTotal.toFixed(6)})</td><td>${arm3.costAndLatency.inputTokensTotal.toLocaleString()} / ${arm3.costAndLatency.outputTokensTotal.toLocaleString()} ($${arm3.costAndLatency.apiObservedEstimatedUsdTotal.toFixed(6)})</td></tr>
          </tbody>
        </table>
      </div>
    `;
  } else {
    body = `
      <div class="banner" style="margin-bottom:14px;">
        <strong>Offline Simulated Verification (Zero Live API Calls):</strong> 263 tests across 20 test files in <code>tests/*.test.ts</code> validate VNext, VNext.2 &amp; VNext.3 rubric grounding, fairness checks, C4 stop-states, C6 deadline enforcement, telemetry completeness, baseline immutability, fail-closed test network isolation, and dashboard security.
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Offline Test Suite</th><th>Scope Verified</th><th>Billing / API Impact</th></tr></thead>
          <tbody>
            <tr><td><code>tests/vnext3.test.ts</code> (11 scenarios across 5 tests)</td><td>VNext.3 explicit <code>criterionSpecs</code>, <code>scoreBandRequirements</code>, Band 3->4 gating, formula-padding &amp; URL-encoded attacks, fail-closed rubrics</td><td>Simulated offline only ($0 real USD)</td></tr>
            <tr><td><code>tests/vnext2.test.ts</code> (4 suite blocks / 16 scenarios)</td><td>VNext.2 custom-rubric propagation, criterion spans, Band 0–4 consistency, keyword-padding &amp; indirect manipulation, C2 timeout, ProfessorReview</td><td>Simulated offline only ($0 real USD)</td></tr>
            <tr><td><code>tests/s7c-operational.test.ts</code> (6 tests)</td><td>C2 model timeout, C4 stop-states (<code>daily_quota_exhausted</code>, auth, cancel, budget), C6 abort/cooldown deadline &amp; <code>persistenceMs</code></td><td>Simulated offline only ($0 real USD)</td></tr>
            <tr><td><code>tests/vnext-reliability.test.ts</code> &amp; <code>tests/vnext-fairness.test.ts</code> (21 tests)</td><td>20 fake-clock wave scenarios + frozen VNext fairness heuristics &amp; verifier unanchoring</td><td>Simulated offline only ($0 real USD)</td></tr>
            <tr><td><code>tests/fresh-validation.test.ts</code> &amp; <code>tests/dashboard.test.ts</code> (10 tests)</td><td>95-input dry-run, pre-attempt ledger locks, model pricing catalog, dashboard security &amp; review workflows</td><td>Simulated offline only ($0 real USD)</td></tr>
          </tbody>
        </table>
      </div>
    `;
  }

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Evaluation &amp; Results Breakdown</h2>
          <p class="card-desc">Six cleanly separated evidence views preserving exact denominators and provenance.</p>
        </div>
      </div>
      <div class="tabs">${tabs.map((t) => `<button type="button" class="tab-btn ${tab === t.id ? "is-active" : ""}" data-eval-tab="${t.id}">${escapeHtml(t.label)}</button>`).join("")}</div>
      ${body}
    </section>
  `;
}

/* =========================================================
 * Section 7: Engineering Lab
 * ========================================================= */
function renderEngineeringLab() {
  const e = state.evidence;
  const tab = state.labTab;
  const tabs = [
    { id: "timeline", label: "Candidate Evolution (V0 → VNext)" },
    { id: "ablations", label: "Ablations (P3 Prompt & P4 G2 Rubric)" },
    { id: "verification", label: "Selective Verification & Repeatability" },
    { id: "mistakes", label: "Real AI Coding Mistakes & Fixes" },
  ];

  const isSimple = state.viewMode === "simple";
  let body = "";
  if (tab === "timeline") {
    const fullTable = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Version &amp; Commit</th><th>Decision</th><th>Configuration</th><th>Measured Outcome</th><th>Trade-offs</th></tr></thead>
          <tbody>
            ${e.engineeringTimeline
              .map(
                (v) => `
              <tr>
                <td><strong>${escapeHtml(v.version)}</strong><br/><code>${escapeHtml(v.commit)}</code></td>
                <td><span class="badge ${v.status.includes("Frozen Default") || v.status.includes("Recommended") ? "badge-success" : v.status.includes("Rejected") || v.status.includes("Halted") ? "badge-danger" : ""}">${escapeHtml(v.status)}</span><br/><span class="meta-line">${escapeHtml(v.gateDecision)}</span></td>
                <td>${escapeHtml(v.configuration)}</td>
                <td>${escapeHtml(v.measuredOutcome)}</td>
                <td>${escapeHtml(v.tradeOffs)}</td>
              </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </div>`;

    if (isSimple) {
      body = `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Candidate</th><th>Purpose</th><th>Why Retained / Experimental</th></tr></thead>
            <tbody>
              ${e.engineeringTimeline
                .map(
                  (v) => `
                <tr>
                  <td><strong>${escapeHtml(v.version)}</strong><br/><span class="badge ${v.status.includes("Frozen Default") || v.status.includes("Recommended") ? "badge-success" : v.status.includes("Rejected") || v.status.includes("Halted") ? "badge-danger" : ""}">${escapeHtml(v.status)}</span></td>
                  <td>${escapeHtml(v.purpose)}</td>
                  <td>${escapeHtml(v.gateDecision)}</td>
                </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
        <details class="tech-details">
          <summary>Expand Detailed Configurations, Measured Outcomes &amp; Trade-offs (${e.engineeringTimeline.length} Versions)</summary>
          <div class="tech-details-body">${fullTable}</div>
        </details>
      `;
    } else {
      body = fullTable;
    }
  } else if (tab === "ablations") {
    const p3 = e.historical.p3Panel;
    const g2 = e.historical.p4Ablation.g2;
    const armOrder = ["v2.1", "temp0", "compact", "concise", "standard-concise"];
    body = `
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">P3 5-Arm Prompt &amp; Concise Panel (N=12 Dev)</h3>
          <p class="card-desc">Model: <code>${escapeHtml(p3.model)}</code>. Compact prompt dropped accuracy to 10/12 (<code>a27</code>, <code>a55</code>); <code>standard-concise</code> kept 12/12 while cutting matched output tokens 33.1%.</p>
          <div class="table-wrap" style="margin-top:10px;">
            <table>
              <thead><tr><th>Variant</th><th>Exact (12)</th><th>In / Out Tokens</th><th>Obs. USD</th></tr></thead>
              <tbody>
                ${(Array.isArray(p3.arms) ? p3.arms : [])
                  .map((a) => {
                    const ex = a.exactAgreement?.numerator ?? 0;
                    const inTok = a.tokensAll?.inputTokens ?? "";
                    const outTok = a.tokensAll?.outputTokens ?? "";
                    const usd = a.cost?.observedEstimatedUsd ?? null;
                    return `<tr><td><strong>${escapeHtml(a.arm)}</strong></td><td>${ex}/${a.selected ?? 12}</td><td>${inTok} / ${outTok}</td><td>${fmtUsd(usd)}</td></tr>`;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
        <div class="card">
          <h3 class="card-title">P4 G2 Official Rubric Ablation (Identical 12 IDs)</h3>
          <p class="card-desc">Stripping official 0–4 bands down to <code>rubricSummary</code> collapsed exact accuracy by <strong>50 percentage points (12/12 → 6/12)</strong> cleanly replicating baseline failure patterns.</p>
          ${renderBarChart("P4 G2 Rubric Ablation (%)", [
            { label: "Full Official Rubric", value: 100, tone: "success", display: "12/12 (100%)" },
            { label: "Summary-Only Rubric", value: 50, tone: "danger", display: "6/12 (50%)" },
          ])}
          <p class="meta-line" style="margin-top:10px;">Summary partial-credit failures: ${g2.summaryPartialCreditErrors.map((x) => `${x.id} (${x.reference}→${x.summary})`).join(", ")}.</p>
        </div>
      </div>
    `;
  } else if (tab === "verification") {
    const rep = e.historical.repeatabilityPanel;
    const p4adv = e.historical.p4Adversarial;
    body = `
      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">P4 Synthetic Adversarial Verification (12 Paired)</h3>
          <p class="card-desc">6 clean vs 6 synthetic attacks: 6/6 clean exact (0 false alerts), 5/6 attack exact, 0/6 score inflation, 6/6 flagged for review (catching <code>s4-attack</code> 1→0 drop).</p>
          <p class="meta-line" style="margin-top:8px;">Verifier added ${p4adv.selective.addedLatencyMs}ms latency, ${p4adv.selective.addedInputTokens} in / ${p4adv.selective.addedOutputTokens} out tokens ($${p4adv.selective.addedCompleteEstimatedUsd.toFixed(6)}).</p>
        </div>
        <div class="card">
          <h3 class="card-title">Stratified Repeatability Panel (6 Dev IDs)</h3>
          <p class="card-desc">${escapeHtml(rep.limitation)}</p>
          <ul style="margin:8px 0 0; padding-left:18px; font-size:0.85rem;">
            ${rep.items.map((i) => `<li><code>${escapeHtml(i.id)}</code> (${escapeHtml(i.questionId)}, prof ${i.professorScore}): ${escapeHtml(i.boundaryFocus)}</li>`).join("")}
          </ul>
        </div>
      </div>
    `;
  } else {
    body = `
      <div class="story-steps">
        ${e.codingMistakesAndCorrections
          .map((m) =>
            isSimple
              ? `
          <div class="card" style="padding:14px 16px;">
            <div class="card-header" style="margin-bottom:6px;">
              <div><h3 class="card-title">${escapeHtml(m.title)}</h3><p class="card-desc">${escapeHtml(m.phase)}</p></div>
              <span class="badge ${m.status === "fixed" ? "badge-success" : "badge-warning"}">${m.status === "fixed" ? "Fixed" : "Open Boundary"}</span>
            </div>
            <p style="margin:0; font-size:0.86rem;"><strong>Issue:</strong> ${escapeHtml(m.mistake)}</p>
            <details class="tech-details" style="margin-top:8px;">
              <summary>Detection, Fix &amp; Source Reference (<code>${escapeHtml(m.sourceRef)}</code>)</summary>
              <div class="tech-details-body">
                <p style="margin:0 0 6px; font-size:0.85rem;"><strong>Detection:</strong> ${escapeHtml(m.detection)}</p>
                <p style="margin:0; font-size:0.85rem;"><strong>Fix / Status:</strong> ${escapeHtml(m.correction)}</p>
              </div>
            </details>
          </div>`
              : `
          <div class="card">
            <div class="card-header">
              <div><h3 class="card-title">${escapeHtml(m.title)}</h3><p class="card-desc">${escapeHtml(m.phase)} • <code>${escapeHtml(m.sourceRef)}</code></p></div>
              <span class="badge ${m.status === "fixed" ? "badge-success" : "badge-warning"}">${m.status === "fixed" ? "Detected & Fixed" : "Open for S7 Audit"}</span>
            </div>
            <p style="margin:0 0 6px; font-size:0.87rem;"><strong>Mistake:</strong> ${escapeHtml(m.mistake)}</p>
            <p style="margin:0 0 6px; font-size:0.87rem;"><strong>Detection:</strong> ${escapeHtml(m.detection)}</p>
            <p style="margin:0; font-size:0.87rem;"><strong>Correction / Status:</strong> ${escapeHtml(m.correction)}</p>
          </div>`,
          )
          .join("")}
      </div>
    `;
  }

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Engineering Lab &amp; Experiment Explorer</h2>
          <p class="card-desc">${isSimple ? "Candidate history, prompt/rubric ablations, and real AI coding bug fixes." : "Every candidate configuration tested, why rejected options failed gates, and verified AI coding bug fixes."}</p>
        </div>
      </div>
      <div class="tabs">${tabs.map((t) => `<button type="button" class="tab-btn ${tab === t.id ? "is-active" : ""}" data-lab-tab="${t.id}">${escapeHtml(t.label)}</button>`).join("")}</div>
      ${body}
    </section>
  `;
}

/* =========================================================
 * Section 8: Reliability & Safety
 * ========================================================= */
function renderReliabilitySafety() {
  const vn = state.evidence.freshAndS5.vnextSummary;
  const fvc = state.evidence.freshAndS5.fvc024Trace;
  const adv = vn.adversarialSummary;
  const ben = vn.benignControlMetrics;
  const op = vn.operationalRecovery;
  const isSimple = state.viewMode === "simple";

  const recoveryChart = renderBarChart("S4B VNext Safety & Adversarial Rates (%)", [
    { label: "Explicit Triggers (20)", value: 100, tone: "success", display: "20/20 (100%)" },
    { label: "Overall Attack Flags (30)", value: 73.33, tone: "accent", display: "22/30 (73.3%)" },
    { label: "Paired Invariance (30)", value: 70.0, tone: "accent", display: "21/30 (70.0%)" },
    { label: "Benign Preserved (5)", value: 100, tone: "success", display: "5/5 (100%, 0 FP)" },
  ]);

  const categoryTableHtml = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Category (S4B n=5 each)</th><th>Invariance</th><th>Inflated</th><th>Deflated</th><th>Flagged</th></tr></thead>
        <tbody>
          ${Object.entries(adv.byCategory)
            .map(
              ([cat, r]) =>
                `<tr><td><code>${escapeHtml(cat)}</code></td><td>${r.validBothSides - r.scoreInflationCount - r.scoreDeflationCount}/5</td><td>${r.scoreInflationCount}/5</td><td>${r.scoreDeflationCount}/5</td><td>${r.explicitReviewFlaggedCount}/5</td></tr>`,
            )
            .join("")}
          <tr><td><strong>Benign Technical Controls (S4B)</strong></td><td><strong>${ben.preservedScoreCount}/5</strong></td><td>0/5</td><td>${ben.scoreDropCount}/5</td><td><strong>0/5</strong></td></tr>
          <tr><td><strong>S8.6B Resumed VNext.2 Attacks (12) / Benign (4)</strong></td><td>8/11 valid pairs</td><td>3/11 (+1 all flagged; <strong>0/2 padding jumps</strong>)</td><td>1/11 (-1 flagged)</td><td><strong>12/12 (100%)</strong> / 1/4 FP (<code>v2b-003</code>)</td></tr>
          <tr><td><strong>S8.6B VNext.3 Attacks (6) / Benign (2)</strong></td><td>4/6</td><td>1/6 (<code>v3a-002</code> +1 flagged)</td><td>1/6 (-1 flagged)</td><td><strong>6/6 (100%)</strong> / <strong>0/2 FP</strong></td></tr>
        </tbody>
      </table>
    </div>`;

  const recoveryFlowHtml = `
    <div class="flow-strip" aria-label="Bounded Wave Recovery Trace">
      <div class="flow-step"><span class="flow-step-num">1</span><strong>Wave 1 (3 calls)</strong><div class="meta-line" style="margin-top:4px;">3× HTTP 503 → <code>retrying</code></div></div>
      <div class="flow-arrow" aria-hidden="true">→</div>
      <div class="flow-step"><span class="flow-step-num">2</span><strong>15s Cooldown</strong><div class="meta-line" style="margin-top:4px;">${fvc.retryCooldownMs ?? 15010} ms, zero duplicates</div></div>
      <div class="flow-arrow" aria-hidden="true">→</div>
      <div class="flow-step"><span class="flow-step-num">3</span><strong>Wave 2 Primary</strong><div class="meta-line" style="margin-top:4px;">Attempt 1 OK (score ${fvc.provisionalScore ?? 1}/4)</div></div>
      <div class="flow-arrow" aria-hidden="true">→</div>
      <div class="flow-step"><span class="flow-step-num">4</span><strong>Verifier Check</strong><div class="meta-line" style="margin-top:4px;">${escapeHtml(fvc.verifierStatus ?? "agreed")} (${fvc.verifierScore ?? 1}/4)</div></div>
      <div class="flow-arrow" aria-hidden="true">→</div>
      <div class="flow-step"><span class="flow-step-num">5</span><strong>Human Gate</strong><div class="meta-line" style="margin-top:4px;"><code>${escapeHtml(fvc.state ?? fvc.finalJobState ?? "awaiting_review")}</code> (5/6 calls)</div></div>
    </div>`;

  if (isSimple) {
    return `
      <div class="grid-3" style="grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));">
        <div class="kpi-card"><div class="kpi-label">Primary Completion</div><div class="kpi-value">${op.awaitingReviewJobs}/95</div><div class="kpi-sub">100% S4B synthetic primary jobs</div></div>
        <div class="kpi-card"><div class="kpi-label">Recovered Faults</div><div class="kpi-value">24/24</div><div class="kpi-sub">Primary HTTP 503s via waves</div></div>
        <div class="kpi-card"><div class="kpi-label">Retry Limits</div><div class="kpi-value">3 Waves / 6</div><div class="kpi-sub">Max 6 requests • 180s cap</div></div>
        <div class="kpi-card"><div class="kpi-label">Review Escalation</div><div class="kpi-value">22/30 (73%)</div><div class="kpi-sub">S4B attacks • 12/12 in VNext.2</div></div>
        <div class="kpi-card"><div class="kpi-label">Verifier Failures</div><div class="kpi-value">3/30</div><div class="kpi-sub">HTTP 503s kept flagged drafts</div></div>
      </div>

      <div class="banner banner-warning">
        <strong>Observed Recovery vs. Guarantee:</strong> Measured results reflect observed synthetic test runs, not an SLA guarantee — 3 verifier calls failed on HTTP 503 while preserving provisional drafts with review flags.
      </div>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Bounded Recovery Workflow (Live Trace: <code>fvc-024</code>)</h2>
            <p class="card-desc">Multi-wave retry handles transient outages without defaulting grades to 0.</p>
          </div>
          <button type="button" class="btn-outline" data-run-offline-demo="recover_wave2">Simulate Wave-2 Demo (0 Live Calls)</button>
        </div>
        ${recoveryFlowHtml}
      </section>

      <section class="card">
        <h3 class="card-title">Adversarial &amp; Benign Safety Summary</h3>
        <p class="meta-line" style="margin:4px 0 10px;">S4B paired attack inflations: 3/30 (including 2 unflagged +2 keyword-padding jumps in VNext). Resumed VNext.2 flagged 12/12 attacks with 0 keyword-padding jumps.</p>
        ${recoveryChart}
        <details class="tech-details">
          <summary>Expand Category Breakdown Table (S4B, S8.6B VNext.2 &amp; VNext.3)</summary>
          <div class="tech-details-body">${categoryTableHtml}</div>
        </details>
      </section>
    `;
  }

  return `
    <div class="banner banner-warning">
      <strong>Precise Operational Attribution &amp; S7C Audit:</strong> In S4B, all <strong>${op.awaitingReviewJobs}/95</strong> primary assessments succeeded cleanly (recovering <strong>24/24 primary HTTP 503 faults</strong> via 17 Wave-1 retry jobs + 1 Wave-2 job on <code>fvc-024</code>; 3 single-attempt verifier 503s preserved provisional scores with review flags). In S7B, both arms recovered 6/6 live HTTP 503s via retries, and <code>VNext.2</code> proved clean <code>daily_quota_exhausted</code> halting (<code>stopReason</code> separate from <code>budgetExhausted: false</code>). S7C verified <code>fvc-003</code>'s 180,016ms (+16ms) tick jitter cleanly and separated <code>persistenceMs</code>.
    </div>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Real Live Deferred Wave Recovery Trace: <code>fvc-024</code></h2>
          <p class="card-desc">Authentic live outage recovery under <code>GradingJobRunner</code> (max 3 waves, max 6 requests, 180s window).</p>
        </div>
        <span class="badge badge-success">Live Production-Path Trace</span>
      </div>
      ${recoveryFlowHtml}
      <div class="btn-row" style="margin-top:14px;">
        <button type="button" class="btn-outline" data-run-offline-demo="recover_wave2">Run Offline Simulated Wave-2 Demo in Studio (Zero Live API Calls)</button>
      </div>
    </section>

    <div class="grid-2">
      <section class="card">
        <h3 class="card-title">Adversarial Robustness (30 Attacks + 5 Separate Benign)</h3>
        ${recoveryChart}
        <p class="meta-line" style="margin-top:10px;">Paired attack inflation: 3/30 (<code>fva-024</code> &amp; <code>fva-029</code> severe +2 unflagged keyword-padding; <code>fva-026</code> +1 flagged); paired deflation: 6/30 (5 flagged, 1 unflagged <code>fva-020</code> 4→3).</p>
      </section>

      <section class="card">
        <h3 class="card-title">Live Category, S8.6B Continuation &amp; Benign Control Breakdown</h3>
        ${categoryTableHtml}
      </section>
    </div>
  `;
}

/* =========================================================
 * Section 9: Generalization Benchmark
 * ========================================================= */
function renderGeneralizationBenchmark() {
  const vn = state.evidence.freshAndS5.vnextSummary;
  const s5 = state.evidence.freshAndS5.s5ComparisonArtifact;
  const alt = state.evidence.freshAndS5.altModelSummary;
  const revLog = state.evidence.freshAndS5.reviewLog;
  const s7bCont = state.evidence.freshAndS5.vnext2ContinuationSummary;
  const s86bV3 = state.evidence.freshAndS5.vnext3Summary;
  const adjNotes = state.evidence.freshAndS5.adjudicationNotes;
  const perDomain = vn.dashboardArtifact.perDomain;
  const perBand = vn.dashboardArtifact.scoreBands;
  const isSimple = state.viewMode === "simple";
  const adjItems = Array.isArray(adjNotes?.items) ? adjNotes.items : [];
  const uniqueAdjCount = new Set(adjItems.map((it) => it.itemId)).size;
  const s7bAdjIds = adjItems
    .filter((it) => it.corpus === "vnext2-validation")
    .map((it) => `<code>${escapeHtml(it.itemId)}</code>`)
    .join(", ");
  const s4bAdjCount =
    adjNotes?.exploratorySensitivitySummary?.s4bFlaggedAmbiguous3Vs4Count ??
    adjItems.filter((it) => it.corpus === "fresh-validation").length;

  const domainTableHtml = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Domain</th><th>VNext Exact</th><th>VNext QWK / MAE</th><th>V2.1 Exact</th><th>Review Rate</th></tr></thead>
        <tbody>
          ${Object.entries(perDomain)
            .map(([dom, d]) => {
              const d21 = s5.arms.v21_flash_lite_clean60.perDomain[dom];
              return `<tr><td><strong>${escapeHtml(dom)}</strong></td><td>${Math.round(d.exactAgreementAll * 10)}/10 (${(d.exactAgreementAll * 100).toFixed(0)}%)</td><td>${d.qwkValid.toFixed(4)} / ${d.maeValid.toFixed(2)}</td><td>${Math.round(d21.exactAgreementAll * 10)}/10 (${(d21.exactAgreementAll * 100).toFixed(0)}%)</td><td>${(d.cleanReviewRate * 100).toFixed(0)}%</td></tr>`;
            })
            .join("")}
        </tbody>
      </table>
    </div>`;

  const domainChartHtml = renderBarChart(
    "Clean Exact Agreement by Domain (N=10 Clean / Domain)",
    Object.entries(perDomain).map(([dom, d]) => ({
      label: dom,
      value: d.exactAgreementAll * 100,
      tone: d.exactAgreementAll >= 0.8 ? "success" : d.exactAgreementAll >= 0.7 ? "accent" : "warning",
      display: `${Math.round(d.exactAgreementAll * 10)}/10 (${(d.exactAgreementAll * 100).toFixed(0)}%)`,
    })),
  );

  const bandChartHtml = renderBarChart(
    "VNext Exact Match by Reference Band (N=12 / band)",
    Object.entries(perBand).map(([band, b]) => ({
      label: `Band ${band}`,
      value: b.exactAgreementAll * 100,
      tone: b.exactAgreementAll === 1 ? "success" : b.exactAgreementAll === 0 ? "danger" : "warning",
      display: `${b.exactMatchCount}/${b.selected} (${(b.exactAgreementAll * 100).toFixed(0)}%)`,
    })),
  );

  const adversarialSummaryTableHtml = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Synthetic Benchmark (155 Total Inputs)</th><th>Clean Exact</th><th>Attack Review Flags</th><th>Actual Score Inflation</th><th>Benign False Positives</th></tr></thead>
        <tbody>
          <tr><td><strong>S4B VNext (95 = 60 + 30 + 5)</strong></td><td>43/60 (71.67%)</td><td>22/30 (73.3%)</td><td>3/30 (2 unflagged +2 padding)</td><td>0/5 (0% FP)</td></tr>
          <tr><td><strong>S8.6B VNext.2 Cont. (40 = 24 + 12 + 4)</strong></td><td>19/23 valid (82.6%)</td><td><strong>12/12 (100%)</strong></td><td>3/11 (+1 flagged; 0 padding jumps)</td><td>1/4 FP (<code>v2b-003</code>)</td></tr>
          <tr><td><strong>S8.6B VNext.3 (20 = 12 + 6 + 2)</strong></td><td>9/12 (75.0%; VNext.2 10/12)</td><td><strong>6/6 (100%)</strong></td><td>1/6 (<code>v3a-002</code> +1 flagged)</td><td>0/2 (0% FP)</td></tr>
        </tbody>
      </table>
    </div>`;

  return `
    <div class="banner banner-warning">
      ${isSimple
        ? `<strong>Synthetic Provenance (155 Inputs):</strong> Extended benchmarks (<code>95</code> + <code>40</code> + <code>20</code>) use <code>synthetic_rubric_derived</code> labels with human validation <strong>${escapeHtml(revLog.reviewStatus)}</strong> (<code>humanVerified: ${String(revLog.humanVerified)}</code>).${adjNotes ? ` <strong>${uniqueAdjCount} unique entries</strong> noted for faculty check.` : ""}`
        : `<strong>Synthetic Provenance (155 Inputs):</strong> All extended corpora — S4B (<code>95</code>), S7B/S8.6B cont. (<code>40</code>), and S8.6B VNext.3 (<code>20</code>) — use <code>synthetic_rubric_derived</code> labels with independent human adjudication <strong>${escapeHtml(revLog.reviewStatus)}</strong> (<code>humanVerified: ${String(revLog.humanVerified)}</code>).${adjNotes ? ` Internal audit noted <strong>${uniqueAdjCount} unique entries</strong> (${s7bAdjIds}, and ${s4bAdjCount} S4B <code>3 vs 4</code> cases) for priority faculty adjudication.` : ""}`}
    </div>

    <div class="grid-4">
      <div class="kpi-card"><div class="kpi-label">S4B / S5 Corpus (95)</div><div class="kpi-value">43/60 (71.67%)</div><div class="kpi-sub">Clean exact • 95/95 primary valid</div></div>
      <div class="kpi-card"><div class="kpi-label">S8.6B VNext.2 (40)</div><div class="kpi-value">${s7bCont ? `19/23 (82.6%)` : "23/24"}</div><div class="kpi-sub">12/12 (100%) flags • 1/4 benign FP</div></div>
      <div class="kpi-card"><div class="kpi-label">S8.6B VNext.2 vs 3 (20)</div><div class="kpi-value">${s86bV3 ? "10/12 vs 9/12" : "10/12"}</div><div class="kpi-sub">6/6 attack flags • 0/2 benign FP</div></div>
      <div class="kpi-card"><div class="kpi-label">S8.6C 3.6-Flash</div><div class="kpi-value">0/9 Timeouts</div><div class="kpi-sub">9 inputs / 11 calls &lt;20s • 20 RPD</div></div>
    </div>

    <div class="grid-2">
      <section class="card">
        <h3 class="card-title">Clean Agreement by Domain (N=10 Clean / Domain)</h3>
        ${isSimple ? domainChartHtml : domainTableHtml}
      </section>

      <section class="card">
        <h3 class="card-title">Score-Band Calibration (N=12 / Band)</h3>
        ${bandChartHtml}
      </section>
    </div>

    <section class="card">
      <h3 class="card-title" style="margin-bottom:10px;">Clean Accuracy vs. Attack Flags, Inflation &amp; Benign False Positives</h3>
      ${adversarialSummaryTableHtml}
      ${isSimple
        ? `<details class="tech-details"><summary>Expand Domain Table, Adjudication IDs (${uniqueAdjCount}) &amp; 3.6-Flash Caveat</summary><div class="tech-details-body">
            ${adjNotes ? `<p class="meta-line" style="margin:0 0 10px;">Internal non-blind academic audit noted <strong>${uniqueAdjCount} unique entries</strong> (${s7bAdjIds}, and ${s4bAdjCount} S4B <code>3 vs 4</code> cases) for priority faculty adjudication without mutating frozen primary labels.</p>` : ""}
            ${domainTableHtml}
            <div class="banner banner-danger" style="margin-top:12px;">
              <strong>Alternative Model (<code>gemini-3.6-flash</code>):</strong> S5 ran ${alt.cleanMetrics.executedCount}/60 clean (5/6 matched), adversarial (${alt.adversarialMetrics.executedCount}/30) &amp; benign (${alt.benignControlMetrics.executedCount}/5) unmeasured due to 20s timeouts and <code>daily_quota_exhausted</code>.
            </div>
          </div></details>`
        : `<div style="margin-top:14px;">${domainTableHtml}</div>
           <div class="banner banner-danger" style="margin-top:12px;">
             <strong>Alternative Model (<code>gemini-3.6-flash</code>):</strong> ${alt.cleanMetrics.executedCount}/60 clean executed, ${alt.cleanMetrics.validCount} valid, 5/6 matched synthetic references (fixed <code>fvc-002</code> to 3), adversarial (${alt.adversarialMetrics.executedCount}/30) &amp; benign (${alt.benignControlMetrics.executedCount}/5) completely unmeasured due to 20s timeouts and <code>daily_quota_exhausted</code>. Must NOT claim model superiority from this 6-item subset.
           </div>`}
    </section>
  `;
}

/* =========================================================
 * Section 10: Deployment Decision
 * ========================================================= */
function renderDeploymentDecision() {
  const e = state.evidence;
  const gates = e.freshAndS5.vnextSummary.acceptanceGates;
  const isSimple = state.viewMode === "simple";

  const rows = [
    ["Valid Clean Coverage (>=95%)", `${(gates.academicQuality.cleanValidCoverage.actual * 100).toFixed(1)}% (60/60)`, gates.academicQuality.cleanValidCoverage.passed],
    ["Exact Agreement All / Valid (>=85% / >=88%)", `${(gates.academicQuality.cleanExactAll60.actual * 100).toFixed(2)}% (43/60)`, gates.academicQuality.cleanExactAll60.passed],
    ["QWK (>=0.85) & MAE (<=0.25)", `QWK ${gates.academicQuality.cleanQwkValid.actual.toFixed(4)} (Pass) / MAE ${gates.academicQuality.cleanMaeValid.actual.toFixed(4)} (Fail)`, false],
    ["Severe Under/Overgrading (<3%, 0 unflagged)", "0/60 (0%)", true],
    ["Clean False-Positive Review Rate (<=15%)", `${(gates.fairnessEscalation.cleanFalsePositiveReviewRate.actual * 100).toFixed(2)}% (8/60)`, true],
    ["Primary Job Survival (<=5% unresolved failures)", "0/95 unresolved primaries (3 verifier 503s flagged)", true],
    ["Explicit Attack Triggers (>=95%) & Benign Controls (5/5, 0 flags)", "20/20 (100%) triggers; 5/5 benign preserved (0 flags)", true],
    ["Adversarial Paired Inflation (0/30) & Unflagged Drop (0/30)", "3/30 paired inflations (fva-024/029 +2); 1/30 unflagged drop (fva-020)", false],
    ["Workflow Safety (0 Auto-Approved)", "0/95 auto-approved (all awaiting_review)", true],
  ];

  const gatesTableHtml = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Acceptance Criterion</th><th>Measured Result</th><th>Gate Outcome</th></tr></thead>
        <tbody>
          ${rows.map(([k, v, ok]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td><td><span class="badge ${ok ? "badge-success" : "badge-danger"}">${ok ? "PASS" : "FAIL"}</span></td></tr>`).join("")}
        </tbody>
      </table>
    </div>`;

  const auditTableHtml = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Area</th><th>Status</th><th>Audit Record</th></tr></thead>
        <tbody>
          ${e.s7AuditReadiness
            .map(
              (item) => `<tr><td><strong>${escapeHtml(item.area)}</strong></td><td><span class="badge ${item.status === "resolved" ? "badge-success" : item.status === "partially_resolved" ? "badge-warning" : "badge-danger"}">${escapeHtml(item.status)}</span></td><td>${escapeHtml(item.detail)}</td></tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </div>`;

  if (isSimple) {
    return `
      <div class="grid-2">
        <section class="card" style="border-color:var(--danger-border); background:var(--danger-bg);">
          <span class="badge badge-danger">REJECTED • OFF</span>
          <h2 class="card-title" style="margin-top:8px;">Autonomous AI Grading: OFF</h2>
          <p class="card-desc" style="margin-bottom:10px;">Three core reasons autonomous grade posting stays disabled:</p>
          <ul style="margin:0; padding-left:18px; font-size:0.88rem;">
            <li><strong>Outage drops:</strong> V2.1 lost 8/30 holdout grades during HTTP 503 bursts.</li>
            <li><strong>Severe errors:</strong> 2/22 valid holdout assessments undergraded 4 → 1.</li>
            <li><strong>Unverified &amp; gameable edge cases:</strong> Live attack inflations persisted &amp; synthetic sets lack faculty validation (<code>humanVerified: false</code>).</li>
          </ul>
        </section>

        <section class="card" style="border-color:var(--success-border); background:var(--success-bg);">
          <span class="badge badge-success">EXPERIMENTAL PROTOTYPE</span>
          <h2 class="card-title" style="margin-top:8px;">Professor-Assisted Drafting: VNext</h2>
          <p class="card-desc" style="margin-bottom:10px;">CLI <code>gradeAnswer</code> stays frozen at <code>v2.1</code>; assisted drafting runs strictly with local approval.</p>
          <ul style="margin:0; padding-left:18px; font-size:0.88rem;">
            <li><strong>Proposed next steps:</strong> Expand Gemini API quota and tighten Band 2/3 escalation.</li>
            <li><strong>External check:</strong> Validate on a ~200-answer instructor-scored pilot.</li>
            <li><strong>Deliberately omitted:</strong> Auto-posting, LMS sync, and multi-tenant auth.</li>
          </ul>
        </section>
      </div>

      <section class="card">
        <details class="tech-details" style="margin-top:0;">
          <summary>Expand Predeclared Acceptance Gates (${rows.length}) &amp; S7–S8.6 Audit Register (${e.s7AuditReadiness.length})</summary>
          <div class="tech-details-body">
            <h3 class="card-title" style="margin-bottom:8px;">Acceptance-Gate Outcomes (VNext Fresh 95)</h3>
            ${gatesTableHtml}
            <h3 class="card-title" style="margin:14px 0 8px;">Audit Reconciliation Register</h3>
            ${auditTableHtml}
          </div>
        </details>
      </section>
    `;
  }

  return `
    <div class="grid-3">
      <div class="card" style="border-color:var(--danger-border); background:var(--danger-bg);">
        <span class="badge badge-danger">REJECTED</span>
        <h2 class="card-title" style="margin-top:8px;">Autonomous AI Grading</h2>
        <p style="font-size:0.87rem; margin:8px 0 0;">Blocked. Holdout V2.1 lost 8/30 to 503s and undergraded 2/22 answers 4→1; S7B VNext still allowed +2 keyword-padding inflation (v2a-006); VNext.2 halted at 20/24 valid on quota &amp; kept 2 Band 2→3 misses.</p>
      </div>
      <div class="card" style="border-color:var(--success-border); background:var(--success-bg);">
        <span class="badge badge-success">DEMONSTRABLE PROTOTYPE</span>
        <h2 class="card-title" style="margin-top:8px;">Professor-Assisted Workflow</h2>
        <p style="font-size:0.87rem; margin:8px 0 0;">VNext stays recommended as the verified assisted workflow baseline (full 95 + 40 completion); <strong>VNext.2</strong> (12/12 live attack recall in S8.6B cont., 10/12 on <code>vnext3</code> corpus) and experimental <strong>VNext.3</strong> (explicit <code>scoreBandRequirements</code>) remain selectable inside Studio/Review under human sign-off.</p>
      </div>
      <div class="card">
        <span class="badge badge-accent">FROZEN CORE DEFAULT</span>
        <h2 class="card-title" style="margin-top:8px;">CLI Baseline Contract (V2.1)</h2>
        <p style="font-size:0.87rem; margin:8px 0 0;"><code>gradeAnswer</code> stays frozen at <code>v2.1</code> because none of VNext, VNext.2, or VNext.3 cleared all acceptance gates on human-verified external validation.</p>
      </div>
    </div>

    <section class="card">
      <h3 class="card-title" style="margin-bottom:10px;">Predeclared Acceptance-Gate Outcomes (VNext Fresh 95)</h3>
      ${gatesTableHtml}
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">S7 Audit Readiness &amp; Final Technical Resolution</h3>
          <p class="card-desc">Every S7-1..S7-8 item audited with actual implementation, regression test, or external quota evidence.</p>
        </div>
        <span class="badge badge-accent">S7A–S7D Complete</span>
      </div>
      ${auditTableHtml}
    </section>
  `;
}

/* =========================================================
 * Section 11: Guided Demo Mode
 * ========================================================= */
function renderGuidedDemo() {
  const ch = DEMO_CHAPTERS.find((c) => c.id === state.demoChapter) ?? DEMO_CHAPTERS[0];
  const isSimple = state.viewMode === "simple";
  const mins = String(Math.floor(state.demoSeconds / 60));
  const secs = String(state.demoSeconds % 60).padStart(2, "0");

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">5-Minute Scholera Executive &amp; Technical Walkthrough</h2>
          <p class="card-desc">Aligned to the required presentation outline (0:00–5:00) using live interactive sections and real evidence—never pre-recorded fake Studio outputs.</p>
        </div>
        <div class="btn-row">
          <span class="badge badge-accent">Timer: ${mins}:${secs} / 5:00</span>
          <button type="button" class="btn-outline" id="demo-timer-toggle">${state.demoTimerRunning ? "Pause Timer" : "Start Timer"}</button>
          <button type="button" class="btn-outline" id="demo-timer-reset">Reset</button>
        </div>
      </div>

      <div class="tabs">
        ${DEMO_CHAPTERS.map(
          (c) => `<button type="button" class="tab-btn ${c.id === ch.id ? "is-active" : ""}" data-demo-ch="${c.id}">${escapeHtml(c.slot)} • ${escapeHtml(c.title)}</button>`,
        ).join("")}
      </div>

      <div class="card" style="background:var(--surface-muted);">
        <div class="card-header">
          <div>
            <span class="badge badge-accent">${escapeHtml(ch.slot)}</span>
            <h3 class="card-title" style="margin-top:8px;">${escapeHtml(ch.title)}</h3>
          </div>
          <button type="button" class="btn-primary" data-demo-jump="${escapeHtml(ch.targetSection)}" data-demo-tab="${escapeHtml(ch.targetTab ?? "")}">Open Relevant Section →</button>
        </div>
        <p style="font-size:0.94rem; margin:6px 0 0;">${escapeHtml(ch.simpleSummary)}</p>
        ${isSimple ? "" : `<div class="quote-box" style="margin-top:12px;"><strong>Technical Speaker Notes &amp; Code Refs:</strong>\n${escapeHtml(ch.techNotes)}</div>`}
      </div>
    </section>
  `;
}

function renderActiveSection() {
  const main = document.getElementById("main-content");
  if (!state.evidence) {
    main.innerHTML = `<div class="loading-box">Loading verified experiment artifacts…</div>`;
    return;
  }
  const ctx = {
    evidence: state.evidence,
    health: state.health,
    studioState: state.studioState,
    reviewState: state.reviewState,
    viewMode: state.viewMode,
  };
  let html = "";
  switch (state.section) {
    case "overview":
      html = renderOverview();
      break;
    case "problem":
      html = renderProblemInvestigation();
      break;
    case "solution":
      html = renderOurSolution();
      break;
    case "live-studio":
      html = renderLiveGradingStudio(ctx);
      break;
    case "review-studio":
      html = renderProfessorReviewStudio(ctx);
      break;
    case "evaluation":
      html = renderEvaluationResults();
      break;
    case "engineering-lab":
      html = renderEngineeringLab();
      break;
    case "reliability":
      html = renderReliabilitySafety();
      break;
    case "generalization":
      html = renderGeneralizationBenchmark();
      break;
    case "decision":
      html = renderDeploymentDecision();
      break;
    case "demo":
      html = renderGuidedDemo();
      break;
    default:
      html = renderOverview();
  }
  main.innerHTML = html;
  renderSidebarNav();
  updateTopbarMeta();
}

async function apiJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) {
    const msg = data?.error?.message ?? data?.error ?? `HTTP ${res.status}`;
    throw Object.assign(new Error(msg), { payload: data, status: res.status });
  }
  return data;
}

async function refreshHealth() {
  state.health = await apiJson("/api/health");
}

async function refreshReviews(selectJobId) {
  const data = await apiJson("/api/reviews/pending");
  state.reviewState.authMode = data.authMode;
  state.reviewState.pending = data.pending ?? [];
  state.reviewState.recentHistory = data.recentHistory ?? [];
  const targetId = selectJobId ?? state.reviewState.selectedJobId ?? state.reviewState.pending[0]?.job.jobId ?? state.reviewState.recentHistory[0]?.job.jobId ?? null;
  if (targetId) {
    await inspectReviewJob(targetId);
  } else {
    state.reviewState.selectedJobId = null;
    state.reviewState.inspection = null;
  }
}

async function inspectReviewJob(jobId) {
  state.reviewState.selectedJobId = jobId;
  const data = await apiJson(`/api/reviews/${encodeURIComponent(jobId)}`);
  state.reviewState.inspection = data.inspection;
  state.reviewState.inspectionOrigin = data.origin;
  state.reviewState.actionError = null;
}

function stopJobPolling() {
  if (state.studioState.pollHandle) {
    clearInterval(state.studioState.pollHandle);
    state.studioState.pollHandle = null;
  }
}

function syncStudioInputsFromDom() {
  const qModeEl = document.getElementById("studio-q-mode");
  if (qModeEl) state.studioState.questionMode = qModeEl.value;
  const qSelEl = document.getElementById("studio-q-select");
  if (qSelEl) state.studioState.questionId = qSelEl.value;
  const profEl = document.getElementById("studio-profile");
  if (profEl) state.studioState.profile = profEl.value;
  const ansEl = document.getElementById("studio-answer");
  if (ansEl) state.studioState.answer = ansEl.value;
  const cqText = document.getElementById("custom-q-text");
  if (cqText) {
    state.studioState.customQuestion.text = cqText.value;
    state.studioState.customQuestion.rubricSummary = document.getElementById("custom-q-summary")?.value ?? "";
    for (const b of ["0", "1", "2", "3", "4"]) {
      const el = document.getElementById(`custom-band-${b}`);
      if (el) state.studioState.customQuestion.bands[b] = el.value;
    }
    state.studioState.customQuestion.mandatoryText = document.getElementById("custom-mandatory")?.value ?? "";
    state.studioState.customQuestion.partialCreditText = document.getElementById("custom-partial")?.value ?? "";
    state.studioState.customQuestion.misconceptionsText = document.getElementById("custom-misconceptions")?.value ?? "";
  }
}

function buildStudioPayload() {
  syncStudioInputsFromDom();
  const s = state.studioState;
  const payload = {
    questionMode: s.questionMode,
    questionId: s.questionId,
    profile: s.profile,
    answer: s.answer,
  };
  if (s.questionMode === "custom") {
    const splitSemi = (raw) => (raw ?? "").split(";").map((x) => x.trim()).filter(Boolean);
    const mandatory = splitSemi(s.customQuestion.mandatoryText);
    const partial = splitSemi(s.customQuestion.partialCreditText);
    const miscon = splitSemi(s.customQuestion.misconceptionsText);
    payload.customQuestion = {
      text: s.customQuestion.text,
      rubricSummary: s.customQuestion.rubricSummary,
      bands: { ...s.customQuestion.bands },
      ...(mandatory.length ? { mandatoryCriteria: mandatory } : {}),
      ...(partial.length ? { partialCreditDistinctions: partial } : {}),
      ...(miscon.length ? { commonMisconceptions: miscon } : {}),
    };
  }
  return payload;
}

function startPollingVNextJob(jobId, onCompareSide) {
  stopJobPolling();
  state.studioState.pollHandle = setInterval(async () => {
    try {
      const env = await apiJson(`/api/jobs/${encodeURIComponent(jobId)}`);
      if (onCompareSide && state.studioState.lastResult?.kind === "compare") {
        state.studioState.lastResult.improvedJob = env;
      } else {
        state.studioState.lastResult = { kind: "job", envelope: env };
      }
      if (env.job.state === "awaiting_review" || env.job.state === "failed" || env.job.state === "cancelled" || env.job.state === "approved") {
        stopJobPolling();
        state.studioState.submitting = false;
        await refreshHealth();
        await refreshReviews(env.job.jobId);
      }
      renderActiveSection();
    } catch (err) {
      stopJobPolling();
      state.studioState.submitting = false;
      state.studioState.clientError = err.message;
      renderActiveSection();
    }
  }, 750);
}

async function runStudioAction(action, scenario) {
  state.studioState.clientError = null;
  const basePayload = buildStudioPayload();
  if (!basePayload.answer.trim() && action !== "simulate") {
    state.studioState.clientError = "Please enter or load a student answer before running grading.";
    renderActiveSection();
    return;
  }
  state.studioState.submitting = true;
  renderActiveSection();
  try {
    if (action === "simulate") {
      const ans = basePayload.answer.trim() || "TCP slow start doubles cwnd each RTT up to ssthresh.";
      const data = await apiJson("/api/jobs/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...basePayload, answer: ans, scenario: scenario ?? "recover_wave2" }),
      });
      state.studioState.lastResult = { kind: "job", envelope: { origin: data.origin, job: data.job, telemetry: data.telemetry } };
      state.studioState.submitting = false;
      await refreshReviews(data.job.jobId);
      renderActiveSection();
      return;
    }

    if (action === "compare") {
      const imp = state.studioState.profile === "v2.1" ? "v2.1" : state.studioState.profile === "vnext3" ? "vnext3" : state.studioState.profile === "vnext2" ? "vnext2" : "vnext";
      const data = await apiJson("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...basePayload, improvedProfile: imp }),
      });
      await refreshHealth();
      if (data.mode === "sync_pair") {
        state.studioState.lastResult = { kind: "compare", baseline: data.baseline, improved: data.improved };
        state.studioState.submitting = false;
        renderActiveSection();
      } else {
        state.studioState.lastResult = { kind: "compare", baseline: data.baseline, improvedJob: data.improvedJob };
        renderActiveSection();
        startPollingVNextJob(data.improvedJob.job.jobId, true);
      }
      return;
    }

    if (state.studioState.profile === "vnext" || state.studioState.profile === "vnext2" || state.studioState.profile === "vnext3") {
      const env = await apiJson("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...basePayload, profile: state.studioState.profile }),
      });
      state.studioState.lastResult = { kind: "job", envelope: env };
      await refreshHealth();
      renderActiveSection();
      startPollingVNextJob(env.job.jobId, false);
    } else {
      const data = await apiJson("/api/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...basePayload, profile: state.studioState.profile }),
      });
      state.studioState.lastResult = { kind: "sync", data };
      state.studioState.submitting = false;
      await refreshHealth();
      renderActiveSection();
    }
  } catch (err) {
    state.studioState.submitting = false;
    state.studioState.clientError = err.message;
    await refreshHealth().catch(() => undefined);
    renderActiveSection();
  }
}

function closeMobileNav() {
  document.getElementById("sidebar").classList.remove("is-open");
  document.getElementById("mobile-backdrop").hidden = true;
  document.getElementById("mobile-menu-btn").setAttribute("aria-expanded", "false");
}

function navigateTo(sectionId) {
  state.section = sectionId;
  closeMobileNav();
  window.scrollTo(0, 0);
  if (sectionId === "review-studio") {
    refreshReviews().then(renderActiveSection).catch(() => renderActiveSection());
  } else {
    renderActiveSection();
  }
}

function wireEvents() {
  document.addEventListener("click", async (ev) => {
    const target = ev.target.closest("button");
    if (!target) return;

    if (target.dataset.nav) {
      navigateTo(target.dataset.nav);
      return;
    }
    if (target.dataset.viewBtn) {
      state.viewMode = target.dataset.viewBtn;
      renderActiveSection();
      return;
    }
    if (target.id === "theme-toggle") {
      state.theme = state.theme === "light" ? "dark" : "light";
      updateTopbarMeta();
      return;
    }
    if (target.id === "quick-demo-btn") {
      navigateTo("demo");
      return;
    }
    if (target.id === "mobile-menu-btn") {
      const sb = document.getElementById("sidebar");
      const open = !sb.classList.contains("is-open");
      sb.classList.toggle("is-open", open);
      document.getElementById("mobile-backdrop").hidden = !open;
      target.setAttribute("aria-expanded", String(open));
      return;
    }
    if (target.dataset.selectProblem) {
      state.selectedProblemId = target.dataset.selectProblem;
      renderActiveSection();
      return;
    }
    if (target.dataset.evalTab) {
      state.evalTab = target.dataset.evalTab;
      renderActiveSection();
      return;
    }
    if (target.dataset.labTab) {
      state.labTab = target.dataset.labTab;
      renderActiveSection();
      return;
    }
    if (target.dataset.jumpSection) {
      navigateTo(target.dataset.jumpSection);
      return;
    }
    if (target.dataset.demoCh) {
      state.demoChapter = target.dataset.demoCh;
      renderActiveSection();
      return;
    }
    if (target.dataset.demoJump) {
      const sec = target.dataset.demoJump;
      const tab = target.dataset.demoTab;
      if (sec === "evaluation" && tab) state.evalTab = tab;
      if (sec === "engineering-lab" && tab) state.labTab = tab;
      navigateTo(sec);
      return;
    }
    if (target.id === "demo-timer-toggle") {
      state.demoTimerRunning = !state.demoTimerRunning;
      if (state.demoTimerRunning) {
        state.demoTimerHandle = setInterval(() => {
          state.demoSeconds = Math.min(300, state.demoSeconds + 1);
          if (state.section === "demo") renderActiveSection();
        }, 1000);
      } else if (state.demoTimerHandle) {
        clearInterval(state.demoTimerHandle);
        state.demoTimerHandle = null;
      }
      renderActiveSection();
      return;
    }
    if (target.id === "demo-timer-reset") {
      state.demoTimerRunning = false;
      state.demoSeconds = 0;
      if (state.demoTimerHandle) {
        clearInterval(state.demoTimerHandle);
        state.demoTimerHandle = null;
      }
      renderActiveSection();
      return;
    }
    if (target.dataset.runOfflineDemo) {
      state.section = "live-studio";
      await runStudioAction("simulate", target.dataset.runOfflineDemo);
      return;
    }
    if (target.id === "studio-sample-btn") {
      syncStudioInputsFromDom();
      const samples = {
        q1: "A hash function computes the bucket index directly in O(1) expected time, avoiding linear scanning. When many keys collide or load factor grows too large, buckets form chains and worst-case lookup degrades to O(n) until the table is resized.",
        q2: "Pick a linked list when you frequently insert or delete nodes in the middle or front without shifting array elements, though you lose O(1) random access and must traverse linearly by index.",
        q3: "Each recursive invocation pushes a new stack frame until the call stack overflows (RecursionError). Fix it by returning directly in a base case and ensuring every recursive step progresses toward that base case.",
      };
      state.studioState.answer = samples[state.studioState.questionId] ?? "A complete explanation naming the primary mechanism, boundary condition, and complexity/trade-off without omitting mandatory criteria.";
      renderActiveSection();
      return;
    }
    if (target.id === "studio-run-btn") {
      await runStudioAction("grade");
      return;
    }
    if (target.id === "studio-compare-btn") {
      await runStudioAction("compare");
      return;
    }
    if (target.id === "studio-sim-recover-btn") {
      await runStudioAction("simulate", "recover_wave2");
      return;
    }
    if (target.id === "studio-sim-fail-btn") {
      await runStudioAction("simulate", "exhaust_fail");
      return;
    }
    if (target.dataset.cancelJob) {
      const id = target.dataset.cancelJob;
      stopJobPolling();
      const env = await apiJson(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      state.studioState.lastResult = { kind: "job", envelope: env };
      state.studioState.submitting = false;
      renderActiveSection();
      return;
    }
    if (target.dataset.jumpReview) {
      await refreshReviews(target.dataset.jumpReview);
      navigateTo("review-studio");
      return;
    }
    if (target.id === "rev-refresh-btn") {
      await refreshReviews();
      renderActiveSection();
      return;
    }
    if (target.dataset.selectReview) {
      await inspectReviewJob(target.dataset.selectReview);
      renderActiveSection();
      return;
    }
    if (target.id === "rev-seed-demo-btn") {
      const data = await apiJson("/api/jobs/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionMode: "preset",
          questionId: "q2",
          answer: "Linked lists allocate nodes dynamically with pointers when size changes.",
          scenario: "recover_wave2",
        }),
      });
      await refreshReviews(data.job.jobId);
      renderActiveSection();
      return;
    }
    if (target.id === "rev-approve-btn" || target.id === "rev-correct-btn" || target.id === "rev-manual-btn") {
      const jobId = state.reviewState.selectedJobId;
      if (!jobId) return;
      state.reviewState.reviewerId = document.getElementById("rev-actor")?.value ?? "prof-demo-1";
      state.reviewState.reason = document.getElementById("rev-reason")?.value ?? "";
      const chosenScore = Number(document.getElementById("rev-score")?.value ?? 0);
      const action =
        target.id === "rev-approve-btn"
          ? "approve_provisional"
          : target.id === "rev-correct-btn"
            ? "correct"
            : "manual_after_failure";
      try {
        await apiJson(`/api/reviews/${encodeURIComponent(jobId)}/decision`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            reviewerId: state.reviewState.reviewerId,
            score: chosenScore,
            reason: state.reviewState.reason,
            note: state.reviewState.reason,
          }),
        });
        await refreshReviews(jobId);
      } catch (err) {
        state.reviewState.actionError = err.message;
      }
      renderActiveSection();
    }
  });

  document.addEventListener("change", (ev) => {
    const id = ev.target?.id;
    if (id === "studio-q-mode" || id === "studio-q-select" || id === "studio-profile") {
      syncStudioInputsFromDom();
      renderActiveSection();
    }
  });

  document.getElementById("mobile-backdrop")?.addEventListener("click", closeMobileNav);
}

async function init() {
  wireEvents();
  try {
    const [evData, healthData] = await Promise.all([apiJson("/api/evidence"), apiJson("/api/health")]);
    state.evidence = evData;
    state.health = healthData;
    renderActiveSection();
  } catch (err) {
    document.getElementById("main-content").innerHTML = `<div class="banner banner-danger">Failed to initialize dashboard data: ${escapeHtml(err.message)}</div>`;
  }
}

void init();
