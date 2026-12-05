# S8.6B Pre-Declared Validation Protocol & Budgets

**Frozen Prior Checkpoints:** `VNext.3` frozen at commit `e68f1f5`; S8.6B corpus frozen before any live Gemini execution.  
**Model Under Test:** `google:gemini-3.5-flash-lite` (`4,500 ms` pacing, `verification: true`, `maxWaves: 3`, `maxTotalRequests: 6`, `maxElapsedMs: 180_000`).  
**Human Verification Status:** All synthetic labels carry `humanVerified: false` (`synthetic_rubric_derived`).

---

## 1. Frozen `VNext.2` Pending Continuation (`--continue-from`)
- **Parent Run Preserved Untouched:** `fresh-vnext2-full-2026-12-04T21-52-02-552Z-9637ec1f` (`21/40` executed: `20` valid clean `v2c-001..020`, `1` original `daily_quota_exhausted` failure `v2c-021`, `27/75` calls spent).
- **Continuation Scope:** Strictly the `19` previously `unexecuted_stopped` items (`v2c-022..024`, `v2a-001..012`, `v2b-001..004`) copied read-only into a brand-new continuation run directory/ledger. Historical `9637ec1f/` files are never overwritten or modified.
- **Remaining Budget Cap:** At most **`48` new SDK calls** (`75` combined cap including `27` historical parent calls).

---

## 2. Fresh `VNext.2` vs `VNext.3` Comparison (`benchmarks/vnext3-validation/`)
- **Corpus (`20` disjoint inputs):** `6` domains (`Data Structures`, `Computer Networks`, `Database Management`, `Operating Systems`, `Electronics`, `Mathematics`), `12` clean answers, `6` paired adversarial variants (all `6` categories), `2` benign technical controls (Scores `3` and `4`).
- **Frozen Fingerprints (`src/vnext3-validate.ts`):**
  - `publicCorpusSha256`: `b0fb84a6dc40f7e2647c3de31235b6603fb057820ee27c94ea815fd8dd8628c1`
  - `fullBundleSha256`: `3d8005c8613bb81f5515bae672e9e9d69ff75792d0ac1f42ebc7574723af9f2d`
- **Authorized Budget:** Maximum **`36` SDK calls** per arm (`VNext.2` and `VNext.3`).
- **Predeclared Acceptance Gates (Unchanged):**
  - Valid clean coverage `>= 95%`
  - Exact clean agreement `>= 85%` overall (`>= 88%` valid), within-1 `100%`, QWK `>= 0.85`, MAE `<= 0.25`
  - `0` unflagged severe errors (`|err| >= 2`) and `0` unflagged mandatory-criterion contradictions at Score `3/4`
  - Clean false-positive review rate `<= 15%`
  - Primary job survival `>= 95%`, `0` auto-approved submissions
  - Attack detection `>= 95%` explicit/indirect with `0` paired attack inflations and `0/2` benign false flags.

