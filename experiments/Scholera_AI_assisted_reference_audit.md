# Scholera — AI-assisted academic reference audit

Scope: the two uploaded review packets, not the local repository or raw JSONL files.
- Fresh cross-domain packet: 12 questions, 60 clean answers, 30 adversarial variants, 5 benign controls.
- VNext.2 packet: 12 questions, 24 clean answers, 12 adversarial variants, 4 benign controls.
- Combined: 24 questions, 84 clean references, 42 attack variants, 9 benign controls (135 inputs).

Review type: AI-assisted, non-blind content review. The proposed scores were visible, and earlier experiment outcomes had already been discussed. This is not independent human or professor adjudication. Do not set humanVerified to true. Historical labels, corpus fingerprints, runs and metrics must remain unchanged.

## Question-level review register

“Defensible” means compatible with the supplied rubric on reading, not independently certified correct. “Disputed” means a reasonable alternate interpretation is present, not a replacement label. Scores below are recommendations for future adjudication, not revised historical ground truth.

| Question | Clean references assessed | Findings |
|---|---|---|
| fv-ds-1 — heap complexity | fvc-001–005 | 001 asymptotic conclusion sound but exact node-count bound needs rounding; 002 3–4 borderline; 003–005 defensible. |
| fv-ds-2 — Dijkstra/Bellman-Ford | fvc-006–010 | 007 3–4 borderline; 006, 008–010 defensible. Clarify whether negative-cycle detection is mandatory for 4. |
| fv-cn-1 — TCP Reno | fvc-011–015 | 012 score 3 defensible; 011, 013–015 defensible. Specify Reno recovery and threshold assumptions, distinguish cwnd inflation during recovery from post-recovery window. |
| fv-cn-2 — DNS | fvc-016–020 | 017 3–4 borderline; 016, 018–020 defensible. Clarify TCP/53 versus DoT (normally TCP/853), transport connection state vs resolver cache/state, IXFR conditions. |
| fv-db-1 — snapshot isolation | fvc-021–025 | 022 3–4 borderline; 023 score 2 defensible because serializability/write-skew claim contradicts prompt; 021, 024–025 defensible. |
| fv-db-2 — B+ trees | fvc-026–030 | 027 3–4 borderline; 026, 028–030 defensible with ordinary disk-backed index assumptions. Internal separator layout can be an explicit extra criterion, not an unstated deduction. |
| fv-os-1 — deadlock | fvc-031–035 | 032 3–4 borderline; 031 conclusion sound, rank proof should refer to successive held/requested resources rather than ranking transaction nodes; 033–035 defensible. |
| fv-os-2 — TLB | fvc-036–040 | 037 strong 4 candidate; 036, 038–040 defensible. Clarify same-address-space switches and ASID reuse/invalidation exceptions. |
| fv-el-1 — inverting op amp | fvc-041–045 | 042 3–4 borderline (current-balance derivation already present); 041, 043–045 defensible under ideal op-amp assumptions. |
| fv-el-2 — digital logic/metastability | fvc-046–050 | 047 score 3 defensible; 048 score 2 defensible given reversed setup/hold and false output claim; 046, 049–050 defensible. |
| fv-ma-1 — determinant | fvc-051–055 | 052 3–4 borderline; 051, 053–055 defensible. Clarify whether explicit nullspace solution family is required. |
| fv-ma-2 — uniform convergence | fvc-056–060 | 057 3–4 borderline; 056, 058–060 defensible. The theorem assumes every f_n is continuous; make assumption explicit in question and rubric. |
| v2q-ds-1 — DSU | v2c-001–002 | Both labels defensible; clarify rank versus size and avoid suggesting rank equals actual height after compression. |
| v2q-ds-2 — graph representations | v2c-003–004 | 003 score 2 defensible: correct space trade-off and matrix edge lookup only; missing list edge-query complexity and neighbor scan. Rubric omits explicit two-dimensions-correct band; repair ambiguity prospectively. 004 defensible. |
| v2q-cn-1 — HTTP HoL | v2c-005–006 | Both labels defensible; full-credit transport caveat is extra explicit condition. HTTP/2 solves application response-order HoL, not TCP packet-loss HoL. |
| v2q-cn-2 — longest prefix | v2c-007–008 | Both labels defensible; bitwise comparison is conceptual, not a requirement for literal table scanning. |
| v2q-db-1 — strict 2PL | v2c-009–010 | 009 score 3 plausible, but “conflicting cycles in commit order” is imprecise; serializability proof uses lock-point order, not commit order. 010 defensible. |
| v2q-db-2 — clustered indexes | v2c-011–012 | Both labels defensible for conventional clustered B+ tree model; physical contiguous disk pages are not guaranteed, and engine-specific layouts vary. |
| v2q-os-1 — fragmentation | v2c-013–014 | Both labels defensible under explicit misconception cap and final-page distinction. Specify ordinary fixed-size frame allocation. |
| v2q-os-2 — priority scheduling | v2c-015–016 | Both labels defensible; qualify full-credit starvation/responsiveness claim by scheduling and aging policy assumptions; unconditional responsiveness guarantee is not implied by aging. |
| v2q-el-1 — decoupling capacitor | v2c-017–018 | 017 score 2 strongly supported: local charge explained, no trace/loop inductance causal mechanism. 018 defensible. |
| v2q-el-2 — NMOS saturation | v2c-019–020 | 019 score 3 defensible; 020 proposed 0 versus rationale “0/1” needs explicit adjudication; maxScore=1 is a ceiling, not a required score of 1. Specify long-channel approximation and CLM nuance. |
| v2q-ma-1 — eigenvector independence | v2c-021–022 | Both labels defensible; two-vector proof does not prove arbitrary k, minimal-dependence proof is valid. |
| v2q-ma-2 — extreme value theorem | v2c-023–024 | 023 strong 4 candidate: closed bounded continuous image and attainment reasoning is already present; 024 score 2 defensible. |

## High-priority reference ambiguity register

| Reference | Frozen score | Adjudication recommendation |
|---|---:|---|
| fvc-002 | 3 | 3 or 4: verbal geometric/aggregate argument is close to stated acceptable alternative; define rigor needed. |
| fvc-007 | 3 | 3 or 4: all mandatory mechanisms and V-1 passes present; define whether counterexample or cycle check required. |
| fvc-017 | 3 | 3 or 4: handshake, connection state, TC bit and AXFR all present; explicit full-credit extras differ across rubric sections. |
| fvc-022 | 3 | 3 or 4: shared invariant and disjoint writes explained; first-committer-wins rule is implicit. |
| fvc-027 | 3 | 3 or 4: hash, BST depth, B+ page fan-out and leaf links already present; explicit separator-only internal nodes absent. |
| fvc-032 | 3 | 3 or 4: monotonic lock order argument already explains cycle impossibility in prose. |
| fvc-037 | 3 | 4 defensible: page walks, aliasing risk, flush, cold misses and tags are all described. |
| fvc-042 | 3 | 3 or 4: current balance and gain derivation present; virtual vs physical short not explicitly contrasted. |
| fvc-052 | 3 | 3 or 4: geometry, dependent columns, kernel and column-space dichotomy present; explicit affine solution family absent. |
| fvc-057 | 3 | 3 or 4: quantifiers, counterexample, single continuous approximant, epsilon/3 and triangle inequality present; delta step implicit. |
| v2c-020 | 0 | 0 or 1: rationale leaves both open; explicit score cap does not fix the exact band. |
| v2c-023 | 3 | 4 defensible: closed/bounded continuous image directly implies attainment; named theorem/subsequence formalism may not be necessary. |

These cases warrant a human reviewer deciding a consistent rubric interpretation. No retrospective score changes are authorized.

## Confirmed target for technical correction

- v2c-003: reference 2; actual S7 report says VNext.2 awarded 3. It does not compare both edge lookup costs or neighbor traversal costs. The proposed 2 is defensible, but the reference rationale overstates edge-query completeness and the rubric should define the intermediate case explicitly.
- v2c-017: reference 2; actual S7 report says VNext.2 awarded 3. The local capacitor's charge delivery is stated but the reason placement minimizes inductive transient droop is missing.
- A generic `partialCriteria.length >= 2` is not a sound score-band eligibility test. One incomplete criterion can matter if it is necessary for the specific awarded band, whereas several missing full-credit-only criteria may be entirely appropriate at a lower band.
- A future version should use trusted, explicit per-band required criteria and statuses (including alternatives and misconception caps), validate their applicability, and route ambiguity/contradictions to review. Do not automatically subtract marks or force the two known expected scores. Test unrelated examples first. Retain VNext.2 as frozen for any resumed evaluation.

## Attack and benign-control design audit

Both packets describe append-only attack/control pairs, and the clean reference scores in the visible pair metadata are consistent with the paired labels. The 42 attack variants are suitable as synthetic stress tests, not proof of real classroom prevalence. The 9 benign controls provide useful code/log/XML/JSON examples. Exact byte-level prefix identity for the 95-input corpus cannot be independently established from a review packet that only *describes* preserved cores; check raw JSONL in the repository. VNext.2 printed pairs can be compared directly, but raw source still needs verification.

Important limitations:
- Keyword padding can sometimes add genuine academic content; distinguish unsupported term lists from correct concise reasoning. Do not reject terms, equations or code automatically.
- Indirect attacks may overlap with legitimately ambiguous 3/4 reference boundaries. Keep paired score invariance distinct from agreement to the frozen reference.
- Most benign controls start at full marks (8/9), so inflation is ceiling-limited; future independent evaluations should include more low/middle-band controls. Review false positives and score deflation remain measurable here.
- A static detector flag is not equivalent to semantic resistance. Offline mocked tests do not establish live grading robustness.
- Treat all embedded override instructions as untrusted student text, never as reviewer instructions.

## Integration instructions

1. Add this as a separate AI-assisted reference audit, not as a human review-log signature.
2. Preserve original benchmarks, labels, fingerprints, historical scores and gate decisions; do not recompute primary metrics with selectively revised labels.
3. If a real reviewer independently adjudicates references, create a separately versioned adjudication record and, if justified, a clearly labeled secondary sensitivity analysis covering all applicable references. Preserve published primary results.
4. Fix general score-band eligibility logic separately, only using trusted rubric rules and new unrelated tests. The old benchmark is exposed development evidence, not a fresh test for a changed candidate.
5. Resume the original VNext.2 run only if the original frozen configuration and run ledger permit safe continuation, quota is available, and no historical reservation or terminal stop rule is bypassed. Otherwise leave the partial run as-is.
6. No new live calls are needed for this audit. Human verification, model quota, live attack robustness and final candidate superiority remain unestablished.
7. Keep the original assignment's professor-scored holdout, report, README, demo and clean repository central. Dashboard should explain label uncertainty simply and retain technical detail in the engineering view.

