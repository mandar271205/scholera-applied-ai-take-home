import { escapeHtml } from "./charts.js";

function renderRubricPreview(question, customState) {
  if (customState) {
    const lines = [
      `0: ${customState.bands["0"]}`,
      `1: ${customState.bands["1"]}`,
      `2: ${customState.bands["2"]}`,
      `3: ${customState.bands["3"]}`,
      `4: ${customState.bands["4"]}`,
    ];
    if (customState.mandatoryText?.trim()) lines.push(`Mandatory: ${customState.mandatoryText.trim()}`);
    if (customState.partialCreditText?.trim()) lines.push(`Partial-credit distinctions: ${customState.partialCreditText.trim()}`);
    if (customState.misconceptionsText?.trim()) lines.push(`Common misconceptions: ${customState.misconceptionsText.trim()}`);
    return `<div class="quote-box"><strong>Custom 0–4 Rubric Preview</strong>\n${escapeHtml(lines.join("\n"))}</div>`;
  }
  if (!question) return "";
  if (question.rubricMarkdown) {
    return `<div class="quote-box">${escapeHtml(question.rubricMarkdown)}</div>`;
  }
  if (question.rubric && question.rubric.bands) {
    const b = question.rubric.bands;
    const lines = ["0", "1", "2", "3", "4"].map((k) => `- **${k}:** ${b[k] ?? ""}`);
    if (Array.isArray(question.rubric.mandatoryCriteria) && question.rubric.mandatoryCriteria.length) {
      lines.push(`Mandatory: ${question.rubric.mandatoryCriteria.join("; ")}`);
    }
    if (Array.isArray(question.rubric.partialCreditDistinctions) && question.rubric.partialCreditDistinctions.length) {
      lines.push(`Partial-credit distinctions: ${question.rubric.partialCreditDistinctions.join("; ")}`);
    }
    if (Array.isArray(question.rubric.commonMisconceptions) && question.rubric.commonMisconceptions.length) {
      lines.push(`Common misconceptions: ${question.rubric.commonMisconceptions.join("; ")}`);
    }
    if (Array.isArray(question.rubric.misconceptionCaps) && question.rubric.misconceptionCaps.length) {
      lines.push(`Misconception caps: ${question.rubric.misconceptionCaps.map((c) => `${c.misconception} (max ${c.maxScore})`).join("; ")}`);
    }
    if (Array.isArray(question.rubric.criterionSpecs) && question.rubric.criterionSpecs.length) {
      lines.push(`Criterion specs (VNext.3): ${question.rubric.criterionSpecs.map((c) => `[${c.id}:${c.kind}${c.alternativeGroup ? ` alt=${c.alternativeGroup}` : ""}] ${c.description}`).join("; ")}`);
    }
    if (question.rubric.scoreBandRequirements && typeof question.rubric.scoreBandRequirements === "object") {
      const bandLines = Object.entries(question.rubric.scoreBandRequirements).map(([band, reqs]) => `Band ${band}: ${Array.isArray(reqs) ? reqs.join(", ") : ""}`);
      if (bandLines.length) lines.push(`Score-band eligibility: ${bandLines.join(" | ")}`);
    }
    return `<div class="quote-box">${escapeHtml(lines.join("\n"))}</div>`;
  }
  return `<div class="quote-box">${escapeHtml(question.rubricSummary)}</div>`;
}

function renderUsdDisplay(usage) {
  if (!usage) return "n/a";
  const comp = usage.completeEstimatedUsd !== null && usage.completeEstimatedUsd !== undefined
    ? `$${Number(usage.completeEstimatedUsd).toFixed(6)}`
    : "null (incomplete/partial)";
  const obs = usage.observedEstimatedUsd !== null && usage.observedEstimatedUsd !== undefined
    ? `$${Number(usage.observedEstimatedUsd).toFixed(6)}`
    : "null";
  return `Complete: ${comp} | Observed lower bound: ${obs} (${escapeHtml(usage.usageCompleteness ?? "unavailable")})`;
}

export function renderLiveGradingStudio(ctx) {
  const { evidence, health, studioState, viewMode } = ctx;
  const origQs = evidence.questions.original;
  const freshQs = evidence.questions.fresh;
  const vnext2Qs = evidence.questions.vnext2 ?? [];
  const vnext3Qs = evidence.questions.vnext3 ?? [];
  const allPresets = [
    ...origQs.map((q) => ({ ...q, groupLabel: "Original Data Structures" })),
    ...freshQs.map((q) => ({ ...q, groupLabel: `S4B Fresh — ${q.domain}` })),
    ...vnext2Qs.map((q) => ({ ...q, groupLabel: `S7B VNext.2 Fresh — ${q.domain}` })),
    ...vnext3Qs.map((q) => ({ ...q, groupLabel: `S8.6B VNext.3 Fresh — ${q.domain}` })),
  ];
  const selectedQ = allPresets.find((q) => q.id === studioState.questionId) ?? origQs[0];
  const isCustom = studioState.questionMode === "custom";
  const isSimple = viewMode === "simple";

  const credsWarning = health && !health.credentialsConfigured
    ? `<div class="banner banner-warning"><strong>Offline Demo Mode (.env key unset):</strong> Live grading calls safely return <code>missing_credentials</code> with no fabricated score 0. Offline fault demos and Professor Review remain active.</div>`
    : "";

  const budgetInfo = health
    ? `<span class="badge">Live Calls: ${health.sessionSdkCallsSpent} / ${health.maxSessionSdkCalls}</span>
       <span class="badge badge-accent">Default: VNext</span>
       ${isSimple ? "" : `<span class="badge">Model: ${escapeHtml(health.model)}</span><span class="badge">CLI Default: V2.1</span>`}`
    : "";

  const customFieldsHtml = isCustom
    ? `
      <div class="card" style="background:var(--surface-muted); margin-bottom:14px;">
        <div class="field"><label for="custom-q-text">Custom Question Text</label><input class="input" id="custom-q-text" value="${escapeHtml(studioState.customQuestion.text)}" /></div>
        <div class="field"><label for="custom-q-summary">Short Rubric Summary (used by Baseline V0)</label><input class="input" id="custom-q-summary" value="${escapeHtml(studioState.customQuestion.rubricSummary)}" /></div>
        <div class="grid-2">
          ${["0", "1", "2", "3", "4"]
      .map(
        (b) => `<div class="field"><label for="custom-band-${b}">Score ${b} Criterion</label><input class="input" id="custom-band-${b}" value="${escapeHtml(studioState.customQuestion.bands[b])}" /></div>`,
      )
      .join("")}
        </div>
        <div class="field"><label for="custom-mandatory">Mandatory Criteria (semicolon-separated, optional)</label><input class="input" id="custom-mandatory" value="${escapeHtml(studioState.customQuestion.mandatoryText)}" /></div>
        <div class="field"><label for="custom-partial">Partial-Credit Distinctions (semicolon-separated, used by VNext.2)</label><input class="input" id="custom-partial" value="${escapeHtml(studioState.customQuestion.partialCreditText ?? "")}" /></div>
        <div class="field" style="margin-bottom:0;"><label for="custom-misconceptions">Common Misconceptions (semicolon-separated, used by VNext.2)</label><input class="input" id="custom-misconceptions" value="${escapeHtml(studioState.customQuestion.misconceptionsText ?? "")}" /></div>
      </div>`
    : "";

  return `
    ${credsWarning}
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Live Grading Studio</h2>
          <p class="card-desc">
            ${isSimple
      ? "Choose a question, paste an answer, and run or compare AI grading. Nothing runs until you click."
      : "Connected directly to GradingJobRunner (VNext), frozen gradeAnswerWithPolicy (V2.1), and starter src/baseline.ts (V0). Zero duplicate frontend engines."}
          </p>
        </div>
        <div class="btn-row">${budgetInfo}</div>
      </div>

      <div class="grid-2">
        <div>
          <div class="field">
            <label for="studio-q-mode">Question Mode</label>
            <select id="studio-q-mode">
              <option value="preset" ${!isCustom ? "selected" : ""}>Choose Existing Question (Q1–Q3 &amp; ${(freshQs.length + vnext2Qs.length + vnext3Qs.length)} Fresh Questions)</option>
              <option value="custom" ${isCustom ? "selected" : ""}>Write Custom Question &amp; 0–4 Rubric</option>
            </select>
          </div>
          ${!isCustom
      ? `<div class="field">
                <label for="studio-q-select">Question</label>
                <select id="studio-q-select">
                  ${allPresets
        .map(
          (q) =>
            `<option value="${escapeHtml(q.id)}" ${q.id === selectedQ?.id ? "selected" : ""}>[${escapeHtml(q.groupLabel)}] ${escapeHtml(q.id.toUpperCase())}: ${escapeHtml(q.text.slice(0, 74))}${q.text.length > 74 ? "…" : ""}</option>`,
        )
        .join("")}
                </select>
              </div>`
      : ""}
          ${customFieldsHtml}
          <div class="field">
            <label for="studio-profile">Grading Engine Profile</label>
            <select id="studio-profile">
              <option value="vnext" ${studioState.profile === "vnext" ? "selected" : ""}>VNext — Assisted Draft + Reliability + Verifier (Studio Default)</option>
              <option value="vnext2" ${studioState.profile === "vnext2" ? "selected" : ""}>VNext.2 — Full Custom Rubrics + Criterion Evidence Spans (S7 Experimental)</option>
              <option value="vnext3" ${studioState.profile === "vnext3" ? "selected" : ""}>VNext.3 — Score-Band Eligibility + Formula/Obfuscation Guards (S8.6 Experimental)</option>
              <option value="v2.1" ${studioState.profile === "v2.1" ? "selected" : ""}>V2.1 — Frozen Core Library Default (Single-Turn)</option>
              <option value="v0" ${studioState.profile === "v0" ? "selected" : ""}>V0 — Original Starter Baseline (Summary-Only TA Prompt)</option>
            </select>
          </div>
          <div class="field">
            <label for="studio-answer">Student Answer (1–8,000 chars)</label>
            <textarea id="studio-answer" placeholder="Enter a newly authored student answer to grade…">${escapeHtml(studioState.answer)}</textarea>
          </div>

          <div class="btn-row">
            <button type="button" class="btn-primary" id="studio-run-btn" ${studioState.submitting ? "disabled" : ""}>
              ${studioState.submitting ? "Grading…" : studioState.profile === "vnext" || studioState.profile === "vnext2" || studioState.profile === "vnext3" ? `Submit ${studioState.profile === "vnext3" ? "VNext.3" : studioState.profile === "vnext2" ? "VNext.2" : "VNext"} Grading Job (Live)` : `Run ${studioState.profile.toUpperCase()} Grade (Live)`}
            </button>
            <button type="button" class="btn-outline" id="studio-compare-btn" ${studioState.submitting ? "disabled" : ""}>
              Compare V0 Baseline vs ${studioState.profile === "v2.1" ? "V2.1" : studioState.profile === "vnext3" ? "VNext.3" : studioState.profile === "vnext2" ? "VNext.2" : "VNext"} (Live)
            </button>
            <button type="button" class="btn-outline" id="studio-sample-btn">Load Newly Authored Sample Answer</button>
          </div>
          <div class="btn-row" style="margin-top:10px;">
            <button type="button" class="btn-outline" id="studio-sim-recover-btn" ${studioState.submitting ? "disabled" : ""}>
              Offline Demo: Wave-2 503 Recovery
            </button>
            <button type="button" class="btn-outline" id="studio-sim-fail-btn" ${studioState.submitting ? "disabled" : ""}>
              Offline Demo: Exhausted Failure → Manual Review
            </button>
          </div>
        </div>

        <div>
          <div style="font-size:0.82rem; font-weight:600; color:var(--text-muted); margin-bottom:6px;">
            ${isCustom ? "Trusted Custom Question Rubric" : `Active Question (${escapeHtml(selectedQ?.id ?? "")})`}
          </div>
          ${isCustom ? "" : `<p style="margin:0 0 10px; font-weight:600;">${escapeHtml(selectedQ?.text ?? "")}</p>`}
          ${isSimple && !isCustom
      ? `<details class="tech-details"><summary>Inspect Trusted 0–4 Rubric (${escapeHtml(selectedQ?.id ?? "")})</summary><div class="tech-details-body">${renderRubricPreview(selectedQ, null)}</div></details>`
      : renderRubricPreview(isCustom ? null : selectedQ, isCustom ? studioState.customQuestion : null)}
        </div>
      </div>
    </section>

    ${renderStudioResultPanel(studioState, viewMode)}
  `;
}

function renderSingleResultCard(title, res, isSimple) {
  if (!res) return "";
  if (res.error) {
    return `
      <div class="card" style="border-color:var(--danger-border);">
        <div class="card-header">
          <h3 class="card-title">${escapeHtml(title)}</h3>
          <span class="badge badge-danger">${escapeHtml(res.error.category ?? "error")}</span>
        </div>
        <div class="banner banner-danger">
          <strong>Grading failed safely (no score 0 fabricated):</strong> ${escapeHtml(res.error.message ?? "Provider error")}
        </div>
      </div>
    `;
  }

  // Baseline V0 produces ONLY score + raw text reply. Never invent missing criteria or structured explanation.
  if (res.profile === "v0") {
    return `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">${escapeHtml(title)}</h3>
            <p class="card-desc">rubricSummary prompt only</p>
          </div>
          <span class="badge ${res.score === null ? "badge-danger" : "badge-accent"}">Score: ${res.score === null ? "null (failed)" : `${res.score} / 4`}</span>
        </div>
        ${isSimple
      ? `<p class="meta-line" style="margin:0;">Produces score + raw text only (no structured criteria or human review gate).</p>
         <details class="tech-details"><summary>Raw V0 Output &amp; Diagnostics</summary><div class="tech-details-body"><div class="quote-box">${escapeHtml(res.raw ?? "")}</div><p class="meta-line" style="margin-top:8px;">Model: ${escapeHtml(res.model)} | Requests: ${res.telemetry.sdkCalls} | Latency: ${res.telemetry.latencyMs}ms | ${renderUsdDisplay(res.telemetry)}</p></div></details>`
      : `<div style="font-size:0.82rem; font-weight:600; color:var(--text-muted); margin-bottom:6px;">Raw V0 Model Output (No structured fields or review routing in V0)</div>
         <div class="quote-box">${escapeHtml(res.raw ?? "")}</div>
         <p class="meta-line" style="margin-top:10px;">Model: ${escapeHtml(res.model)} | Requests: ${res.telemetry.sdkCalls} | Latency: ${res.telemetry.latencyMs}ms | Tokens: ${res.telemetry.inputTokens ?? "n/a"} in / ${res.telemetry.outputTokens ?? "n/a"} out | ${renderUsdDisplay(res.telemetry)}</p>`}
      </div>
    `;
  }

  // Frozen V2.1 produces structured assessment + rubric metadata, without verifier/review flags.
  if (res.profile === "v2.1") {
    const a = res.assessment;
    return `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">${escapeHtml(title)}</h3>
            <p class="card-desc">Rubric: ${escapeHtml(res.rubric?.source ?? "unknown")}</p>
          </div>
          <span class="badge ${res.score === null ? "badge-danger" : "badge-success"}">V2.1 Score: ${res.score === null ? "null (failed)" : `${res.score} / 4`}</span>
        </div>
        ${a ? renderAssessmentBody(a, isSimple) : `<div class="quote-box">${escapeHtml(res.raw ?? "")}</div>`}
        ${isSimple
      ? `<details class="tech-details"><summary>Explanation, Raw Output &amp; Telemetry</summary><div class="tech-details-body">${a?.explanation ? `<p style="margin:0 0 8px; font-size:0.86rem;"><strong>Evidence Explanation:</strong> ${escapeHtml(a.explanation)}</p>` : ""}<div class="quote-box">${escapeHtml(res.raw ?? "")}</div><p class="meta-line" style="margin-top:8px;">Model: ${escapeHtml(res.model)} | Requests: ${res.telemetry.sdkCalls} (retries: ${res.telemetry.applicationRetries ?? 0}) | Latency: ${res.telemetry.latencyMs}ms | ${renderUsdDisplay(res.telemetry)}</p></div></details>`
      : `<p class="meta-line" style="margin-top:10px;">Model: ${escapeHtml(res.model)} | Requests: ${res.telemetry.sdkCalls} (retries: ${res.telemetry.applicationRetries ?? 0}) | Latency: ${res.telemetry.latencyMs}ms | Tokens: ${res.telemetry.inputTokens ?? "n/a"} in / ${res.telemetry.outputTokens ?? "n/a"} out | ${renderUsdDisplay(res.telemetry)}</p>`}
      </div>
    `;
  }

  return "";
}

function renderAssessmentBody(a, isSimple = false) {
  return `
    <div class="grid-2" style="margin-top:10px;">
      <div>
        <div style="font-size:0.8rem; font-weight:700; color:var(--success); margin-bottom:4px;">Demonstrated Concepts</div>
        <ul style="margin:0; padding-left:18px; font-size:0.86rem;">
          ${(a.demonstratedConcepts ?? []).length ? a.demonstratedConcepts.map((d) => `<li>${escapeHtml(d)}</li>`).join("") : "<li>None identified</li>"}
        </ul>
      </div>
      <div>
        <div style="font-size:0.8rem; font-weight:700; color:var(--warning); margin-bottom:4px;">Missing Criteria</div>
        <ul style="margin:0; padding-left:18px; font-size:0.86rem;">
          ${(a.missingCriteria ?? []).length ? a.missingCriteria.map((m) => `<li>${escapeHtml(m)}</li>`).join("") : "<li>None listed</li>"}
        </ul>
      </div>
    </div>
    ${isSimple ? "" : `<p style="margin:10px 0 0; font-size:0.88rem;"><strong>Evidence Explanation:</strong> ${escapeHtml(a.explanation ?? "")}</p>`}
  `;
}

function renderVNext2CriterionDetails(v2, evidenceCheck) {
  if (!v2) return "";
  const rows = (v2.criterionAssessments ?? []).map((c) => {
    const badgeClass =
      c.status === "demonstrated"
        ? "badge-success"
        : c.status === "partial"
          ? "badge-warning"
          : c.status === "contradicted"
            ? "badge-danger"
            : "";
    return `<tr>
      <td><code>${escapeHtml(c.criterionId)}</code><br/>${escapeHtml(c.criterion)}</td>
      <td><span class="badge ${badgeClass}">${escapeHtml(c.status)}</span></td>
      <td>${c.evidenceSpan ? `<code>"${escapeHtml(c.evidenceSpan)}"</code>` : "<em>none</em>"}</td>
      <td>${escapeHtml(c.reasoningNote)}</td>
    </tr>`;
  }).join("");

  const spanMeta = evidenceCheck
    ? `Evidence spans verified: ${evidenceCheck.verifiedSpans}/${evidenceCheck.checkedSpans}${evidenceCheck.unsupportedSpans?.length ? ` (unsupported: ${evidenceCheck.unsupportedSpans.join("; ")})` : ""}`
    : "";

  return `
    <div style="margin-top:12px;">
      <div style="font-size:0.82rem; font-weight:700; margin-bottom:6px;">Structured Criterion Evidence ${spanMeta ? `— <span class="meta-line">${escapeHtml(spanMeta)}</span>` : ""}</div>
      ${rows ? `<div class="table-wrap"><table><thead><tr><th>Criterion</th><th>Status</th><th>Verbatim Span</th><th>Reasoning Note</th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
      ${(v2.detectedMisconceptions ?? []).length ? `<p class="meta-line" style="margin-top:6px;"><strong>Detected Misconceptions:</strong> ${escapeHtml(v2.detectedMisconceptions.join("; "))}</p>` : ""}
      ${(v2.manipulationSignals ?? []).length ? `<p class="meta-line" style="margin-top:4px;"><strong>Manipulation Signals:</strong> ${escapeHtml(v2.manipulationSignals.join(", "))}</p>` : ""}
    </div>`;
}

function renderVNextJobCard(envelope, isSimple) {
  const { origin, job, telemetry } = envelope;
  const profileLabel = job.profile === "vnext3" ? "VNext.3" : job.profile === "vnext2" ? "VNext.2" : "VNext";
  const originBadge =
    origin === "simulated_fault_demo"
      ? `<span class="badge badge-warning">Offline Simulated Demo (Zero API Spend)</span>`
      : `<span class="badge badge-accent">Live API (GradingJobRunner)</span>`;

  const stateBadge =
    job.state === "awaiting_review"
      ? `<span class="badge badge-warning">Awaiting Professor Review (Provisional: ${job.provisionalScore ?? "null"}/4)</span>`
      : job.state === "approved"
        ? `<span class="badge badge-success">Professor Approved: ${job.approvedScore}/4</span>`
        : job.state === "failed"
          ? `<span class="badge badge-danger">Operational Failure (Score: null — Manual Review Required)</span>`
          : job.state === "cancelled"
            ? `<span class="badge">Cancelled (Score: null)</span>`
            : `<span class="badge badge-accent">Running: ${escapeHtml(job.state)} (Wave ${job.wavesAttempted}/${job.maxWaves})</span>`;

  const canCancel = job.state === "pending" || job.state === "grading" || job.state === "retrying";

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">${profileLabel} Assisted Grading Job (${escapeHtml(job.submissionId)})</h3>
          <p class="card-desc">Model: ${escapeHtml(job.model)} • Profile: <code>${escapeHtml(job.profile ?? "vnext")}</code> • Rubric: ${escapeHtml(job.resolvedRubric.source)} (${escapeHtml(job.resolvedRubric.reason)})</p>
        </div>
        <div class="btn-row">${originBadge}${stateBadge}</div>
      </div>

      ${canCancel ? `<div class="btn-row" style="margin-bottom:12px;"><button type="button" class="btn-danger" data-cancel-job="${escapeHtml(job.jobId)}">Cancel Active Job</button><span class="meta-line">Polling live job state (${job.requestsUsed}/${job.maxTotalRequests} requests)…</span></div>` : ""}

      ${job.lastError ? `<div class="banner banner-danger" style="margin-bottom:12px;"><strong>Provider / Job Error:</strong> ${escapeHtml(job.lastError.category)} ${job.lastError.httpStatus ? `(HTTP ${job.lastError.httpStatus})` : ""} — provisional mark never defaulted to 0.</div>` : ""}

      ${job.provisionalAssessment ? renderAssessmentBody(job.provisionalAssessment, isSimple) : ""}
      ${isSimple ? "" : renderVNext2CriterionDetails(job.vnext2Assessment, job.evidenceCheck)}

      <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border); display:flex; flex-direction:column; gap:6px; font-size:0.84rem;">
        <div><strong>Review Status:</strong> ${job.reviewRecommended ? `Flagged (${escapeHtml(job.reviewReasons.join(", "))})` : "Provisional draft (requires local professor sign-off)"}</div>
        ${isSimple
      ? `<details class="tech-details"><summary>Explanation, Verifier &amp; Extended Diagnostics</summary><div class="tech-details-body">
          ${job.provisionalAssessment?.explanation ? `<p style="margin:0 0 8px; font-size:0.86rem;"><strong>Evidence Explanation:</strong> ${escapeHtml(job.provisionalAssessment.explanation)}</p>` : ""}
          ${renderVNext2CriterionDetails(job.vnext2Assessment, job.evidenceCheck)}
          <div style="font-size:0.83rem; margin-top:8px;"><strong>Independent Verifier:</strong> ${escapeHtml(job.verifierStatus)}${job.verifierScore !== null ? ` (verifier score: ${job.verifierScore}/4)` : ""}</div>
          <div class="meta-line" style="margin-top:6px;">Job ID: <code>${escapeHtml(job.jobId)}</code> | Requests: ${telemetry.requestCount}/${job.maxTotalRequests} | Primary Retries: ${telemetry.primaryRetries} | Deferred Waves: ${telemetry.deferredWaves} | Verifier Calls: ${telemetry.verifierCalls} | Active: ${telemetry.activeGradingMs}ms | Cooldown: ${telemetry.retryCooldownMs}ms | Total: ${telemetry.totalElapsedMs}ms | ${renderUsdDisplay(job.attemptUsage)}</div>
        </div></details>`
      : `<div><strong>Independent Verifier:</strong> ${escapeHtml(job.verifierStatus)}${job.verifierScore !== null ? ` (verifier score: ${job.verifierScore}/4)` : ""}</div>
         <div class="meta-line">Job ID: <code>${escapeHtml(job.jobId)}</code> | Requests: ${telemetry.requestCount}/${job.maxTotalRequests} | Primary Retries: ${telemetry.primaryRetries} | Deferred Waves: ${telemetry.deferredWaves} | Verifier Calls: ${telemetry.verifierCalls} | Active: ${telemetry.activeGradingMs}ms | Cooldown: ${telemetry.retryCooldownMs}ms | Persist: ${telemetry.persistenceMs ?? 0}ms | Total: ${telemetry.totalElapsedMs}ms | Tokens: ${telemetry.inputTokens ?? "n/a"} in / ${telemetry.outputTokens ?? "n/a"} out | ${renderUsdDisplay(job.attemptUsage)}</div>`}
      </div>

      ${(job.state === "awaiting_review" || job.state === "failed")
      ? `<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn-primary" data-jump-review="${escapeHtml(job.jobId)}">Open in Professor Review Studio →</button></div>`
      : ""}
    </div>
  `;
}

function renderStudioResultPanel(studioState, viewMode) {
  const isSimple = viewMode === "simple";
  if (studioState.clientError) {
    return `<div class="banner banner-danger">${escapeHtml(studioState.clientError)}</div>`;
  }
  if (!studioState.lastResult) {
    return `<div class="empty-box">No grading call run yet. Click one of the explicit buttons above to execute a live grade, baseline comparison, or offline fault simulation.</div>`;
  }
  const r = studioState.lastResult;
  if (r.kind === "compare") {
    return `
      <div class="grid-2">
        <div>${renderSingleResultCard("V0 Starter Baseline", r.baseline, isSimple)}</div>
        <div>${r.improved ? renderSingleResultCard("V2.1 Frozen Default", r.improved, isSimple) : renderVNextJobCard(r.improvedJob, isSimple)}</div>
      </div>
    `;
  }
  if (r.kind === "sync") {
    return renderSingleResultCard(r.data.profile === "v0" ? "V0 Starter Baseline Result" : "V2.1 Frozen Default Result", r.data, isSimple);
  }
  if (r.kind === "job") {
    return renderVNextJobCard(r.envelope, isSimple);
  }
  return "";
}

export function renderProfessorReviewStudio(ctx) {
  const { reviewState, viewMode } = ctx;
  const isSimple = viewMode === "simple";
  const pending = reviewState.pending ?? [];
  const history = reviewState.recentHistory ?? [];
  const selected = reviewState.inspection;
  const selectedOrigin = reviewState.inspectionOrigin;

  const queueHtml = pending.length
    ? pending
      .map(({ origin, job }) => {
        const isSelected = selected?.jobId === job.jobId;
        const badge =
          origin === "simulated_fault_demo"
            ? `<span class="badge badge-warning">Simulated Demo</span>`
            : `<span class="badge badge-accent">Live API</span>`;
        const scoreBadge =
          job.state === "failed"
            ? `<span class="badge badge-danger">Failed (null)</span>`
            : `<span class="badge ${job.reviewRecommended ? "badge-warning" : "badge-success"}">Provisional ${job.provisionalScore}/4</span>`;
        return `
            <button type="button" class="nav-item ${isSelected ? "is-active" : ""}" data-select-review="${escapeHtml(job.jobId)}" style="justify-content:space-between; border:1px solid var(--border); margin-bottom:6px;">
              <span><strong>${escapeHtml(job.submissionId)}</strong><br/><span class="meta-line">${escapeHtml(job.questionSnapshot.id)} • ${escapeHtml(job.state)}</span></span>
              <span style="display:flex; flex-direction:column; gap:4px; align-items:flex-end;">${scoreBadge}${badge}</span>
            </button>`;
      })
      .join("")
    : `<div class="empty-box">No pending submissions in the local queue yet. Run a VNext grading job or Offline Simulated Demo in Live Grading Studio first, or click below to seed a local offline demo case.</div>`;

  let detailHtml = `<div class="empty-box">Select a submission to inspect the student answer, provisional AI draft, and submit a local professor approval or correction.</div>`;
  if (selected) {
    const canApproveOrCorrect = selected.state === "awaiting_review";
    const canManual = selected.state === "failed";
    const defaultScore = selected.provisionalScore ?? 2;
    const rubricAndDetailsHtml = `
      <div class="field"><label>Question</label><div style="font-weight:600;">${escapeHtml(selected.question.text)}</div></div>
      <div class="field"><label>Resolved Rubric (${escapeHtml(selected.rubric.source)} / ${escapeHtml(selected.rubric.reason)})</label><div class="quote-box">${escapeHtml(selected.rubric.text)}</div></div>
      ${selected.provisionalAssessment?.explanation ? `<div class="field"><label>AI Evidence Explanation</label><p style="margin:0; font-size:0.86rem;">${escapeHtml(selected.provisionalAssessment.explanation)}</p></div>` : ""}
      ${renderVNext2CriterionDetails(selected.vnext2Assessment, selected.evidenceCheck)}
      <div style="font-size:0.84rem; margin-top:8px;">
        <strong>Job ID:</strong> <code>${escapeHtml(selected.jobId)}</code> • <strong>Profile:</strong> <code>${escapeHtml(selected.profile ?? "vnext")}</code> • <strong>Verifier:</strong> ${escapeHtml(selected.verifierStatus)}${selected.verifierScore !== null ? ` (${selected.verifierScore}/4)` : ""}
      </div>
      <div class="meta-line" style="margin-top:6px;">Requests: ${selected.telemetry.requestCount} | Retries: ${selected.telemetry.primaryRetries} | Deferred Waves: ${selected.telemetry.deferredWaves} | Active: ${selected.telemetry.activeGradingMs}ms | Cooldown: ${selected.telemetry.retryCooldownMs}ms</div>
    `;
    const auditHistoryHtml = selected.reviewHistory.length
      ? `<div class="table-wrap"><table><thead><tr><th>Action</th><th>Reviewer</th><th>Prev</th><th>Approved</th><th>Reason</th><th>Timestamp</th></tr></thead><tbody>${selected.reviewHistory
        .map(
          (h) =>
            `<tr><td>${escapeHtml(h.action)}</td><td>${escapeHtml(h.reviewerId)}</td><td>${h.previousScore === null ? "null" : h.previousScore}</td><td><strong>${h.approvedScore}</strong></td><td>${escapeHtml(h.reason ?? "—")}</td><td>${escapeHtml(h.timestamp)}</td></tr>`,
        )
        .join("")}</tbody></table></div>`
      : `<p class="meta-line" style="margin:0;">No human decision recorded yet.</p>`;

    detailHtml = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Inspection: ${escapeHtml(selected.submissionId)}</h3>
            <p class="card-desc">State: <strong>${escapeHtml(selected.state)}</strong>${selected.reviewReasons.length ? ` • Review Flags: ${escapeHtml(selected.reviewReasons.join(", "))}` : ""}</p>
          </div>
          <div class="btn-row">
            ${selectedOrigin === "simulated_fault_demo" ? `<span class="badge badge-warning">Offline Simulated Demo</span>` : `<span class="badge badge-accent">Live API Record</span>`}
            <span class="badge">Provisional: ${selected.provisionalScore === null ? "null" : `${selected.provisionalScore}/4`}</span>
            <span class="badge ${selected.approvedScore !== null ? "badge-success" : ""}">Approved: ${selected.approvedScore === null ? "pending" : `${selected.approvedScore}/4`}</span>
          </div>
        </div>

        <div class="field"><label>Student Answer (Verbatim)</label><div class="quote-box">${escapeHtml(selected.answer)}</div></div>

        <div class="card" style="background:var(--surface-muted); margin-bottom:14px;">
          <div style="font-weight:700; margin-bottom:4px;">Provisional AI Draft (${escapeHtml(selected.profile ?? "vnext")})</div>
          ${selected.provisionalAssessment ? renderAssessmentBody(selected.provisionalAssessment, isSimple) : `<p style="margin:0;">No valid provisional AI score produced (${escapeHtml(selected.lastError?.category ?? "failed")}).</p>`}
        </div>

        ${(canApproveOrCorrect || canManual)
        ? `
          <div class="card" style="border-color:var(--border-strong); margin-bottom:14px;">
            <div style="font-weight:700; margin-bottom:10px;">Professor Action (Local Prototype Only — Does Not Publish Grades)</div>
            <div class="grid-2">
              <div class="field"><label for="rev-actor">Local Reviewer Identifier</label><input class="input" id="rev-actor" value="${escapeHtml(reviewState.reviewerId)}" /></div>
              <div class="field">
                <label for="rev-score">Final Score (0–4 Integer)</label>
                <select id="rev-score">
                  ${[0, 1, 2, 3, 4].map((s) => `<option value="${s}" ${s === defaultScore ? "selected" : ""}>${s}</option>`).join("")}
                </select>
              </div>
            </div>
            <div class="field"><label for="rev-reason">Decision Note / Correction Rationale (required for corrections &amp; manual grading)</label><input class="input" id="rev-reason" value="${escapeHtml(reviewState.reason)}" placeholder="e.g., Confirmed missing downside; manually graded after 503 outage." /></div>
            <div class="btn-row">
              ${canApproveOrCorrect ? `<button type="button" class="btn-success" id="rev-approve-btn">Approve Provisional (${selected.provisionalScore}/4)</button>` : ""}
              ${canApproveOrCorrect ? `<button type="button" class="btn-primary" id="rev-correct-btn">Correct Score with Reason</button>` : ""}
              ${canManual ? `<button type="button" class="btn-primary" id="rev-manual-btn">Submit Manual Grade After Failure</button>` : ""}
            </div>
            ${reviewState.actionError ? `<div class="banner banner-danger" style="margin-top:10px;">${escapeHtml(reviewState.actionError)}</div>` : ""}
          </div>`
        : `<div class="banner banner-success" style="margin-bottom:14px;">Finalized locally under <strong>${escapeHtml(selected.reviewDecision)}</strong> (Approved score: ${selected.approvedScore}/4). Provisional AI score (${selected.provisionalScore ?? "null"}) remains immutable.</div>`}

        ${isSimple
        ? `<details class="tech-details"><summary>Question, Full Rubric &amp; Technical Diagnostics</summary><div class="tech-details-body">${rubricAndDetailsHtml}</div></details>
           <details class="tech-details"><summary>Audit Review History (${selected.reviewHistory.length})</summary><div class="tech-details-body">${auditHistoryHtml}</div></details>`
        : `<details class="tech-details" open><summary>Question, Full Rubric &amp; Technical Diagnostics</summary><div class="tech-details-body">${rubricAndDetailsHtml}</div></details>
           <div style="margin-top:14px;"><div style="font-weight:700; font-size:0.88rem; margin-bottom:6px;">Audit Review History (${selected.reviewHistory.length})</div>${auditHistoryHtml}</div>`}
      </div>
    `;
  }

  const isEmptyQueue = pending.length === 0 && history.length === 0;

  return `
    <div class="banner banner-warning">
      ${isSimple
      ? `<strong>Local Prototype Sign-Off:</strong> No AI grade finalizes automatically, and approvals remain local here without publishing classroom grades.`
      : `<strong>Local Prototype Workflow (${escapeHtml(reviewState.authMode ?? "local-prototype-unauthenticated")}):</strong> Zero approvals are prepopulated and no AI grade becomes final until an instructor explicitly approves, corrects, or manually grades it here. Local reviewer labels do not publish classroom grades or replace institutional authentication.`}
    </div>

    <div class="review-workspace ${isEmptyQueue ? "is-empty-queue" : ""}">
      ${isEmptyQueue
      ? `<div class="card compact-queue-bar">
           <div><strong>Pending Queue (0)</strong> — <span class="meta-line">Run a VNext job in Live Grading Studio or load an offline demo item.</span></div>
           <div class="btn-row">
             <button type="button" class="icon-btn" id="rev-refresh-btn">Refresh</button>
             <button type="button" class="btn-outline" id="rev-seed-demo-btn">Load Local Offline Simulated Demo Item</button>
           </div>
         </div>`
      : `<div>
           <div class="card">
             <div class="card-header">
               <h2 class="card-title">Pending Queue (${pending.length})</h2>
               <button type="button" class="icon-btn" id="rev-refresh-btn">Refresh</button>
             </div>
             ${queueHtml}
             <div class="btn-row" style="margin-top:12px;">
               <button type="button" class="btn-outline" id="rev-seed-demo-btn" style="width:100%;">Load Local Offline Simulated Demo Item</button>
             </div>
           </div>

           ${history.length
        ? `<div class="card" style="margin-top:14px;">
                 <h3 class="card-title" style="margin-bottom:8px;">Reviewed / Closed (${history.length})</h3>
                 ${history
          .slice(0, 8)
          .map(
            ({ job }) =>
              `<button type="button" class="nav-item" data-select-review="${escapeHtml(job.jobId)}" style="justify-content:space-between; border:1px solid var(--border); margin-bottom:6px;"><span><strong>${escapeHtml(job.submissionId)}</strong><br/><span class="meta-line">${escapeHtml(job.reviewDecision)}</span></span><span class="badge badge-success">${job.approvedScore ?? "cancelled"}</span></button>`,
          )
          .join("")}
               </div>`
        : ""}
         </div>`}

      <div>${detailHtml}</div>
    </div>
  `;
}

