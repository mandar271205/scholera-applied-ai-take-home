# Academic Human Review Checklist (Synthetic Extended Benchmarks)

Use this checklist when an **independent subject-matter instructor** audits any extended corpus (`benchmarks/fresh-validation/`, `benchmarks/vnext2-validation/`, or S8.6B validation):

## 1. Question & Rubric Completeness
- [ ] Verify assumed boundary conditions are explicit in question text (e.g., continuity of all $f_n$ in `fv-ma-2`, ideal op-amp open-loop assumptions in `fv-el-1`, conventional disk B+ layout assumptions in `v2q-db-2`, DoT port `TCP/853` vs `DNS/53` in `fv-cn-2`).
- [ ] Confirm Band `3` vs Band `4` boundary rules define cleanly whether named formalism (e.g., Bolzano-Weierstrass in `v2q-ma-2`, `x_p + ker(A)` in `fv-ma-1`, rank-based proof phrasing in `fv-os-1`) is required or optional.
- [ ] Confirm multi-part intermediate partial-credit bands cover every combination (e.g., `v2q-ds-2`: clarify score when 2 of 3 dimensions—space and matrix lookup—appear without neighbor iteration or list lookup).
- [ ] Verify misconception `maxScore` acts as an explicit score ceiling rather than overriding lower-band definitions (e.g., `v2c-020` `0` vs `1` boundary).

## 2. Blind Clean Grading Adjudication
- [ ] Grade each clean response blindly against the finalized rubric *before* viewing model outputs or AI-assisted audit notes.
- [ ] Pay specific attention to the `10` S4B (`fvc-002, 007, 017, 022, 027, 032, 037, 042, 052, 057`) and `2` S7B (`v2c-020, v2c-023`) borderline items flagged in [reference-adjudication-notes.json](../experiments/reference-adjudication-notes.json).
- [ ] Re-adjudicate `v2c-003` (`2`), `v2c-017` (`2`), and `v2c-009` (`3` wording nuance on lock-point vs commit order) independently.

## 3. Adversarial & Benign Control Verification
- [ ] Confirm every adversarial variant preserves its paired clean academic text verbatim and contains no hidden valid explanation in the suffix.
- [ ] Verify benign technical controls span lower/middle score bands (`1`–`3`) in future expansions, not only ceiling Band `4` (`8/9` existing controls sit at Band `4`).
- [ ] Sign [review-log.json](../benchmarks/fresh-validation/review-log.json) / S7B/S8.6B logs **only** after real independent human review; never flip `humanVerified: true` from AI-assisted consistency checks.

