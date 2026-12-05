# S8.6B Compact Fresh Validation Human Review Packet (`20` Inputs)

- **Human Review Status:** `pending` (`humanVerified: false`, `reviewerId: null`, `signOffSignature: null`)
- **Author Origin:** Agent-authored synthetic rubric-derived corpus created after `VNext.3` freeze (`e68f1f5`) (`provenance: "synthetic_rubric_derived"`)
- **Corpus Scope:** `6` brand-new questions across `6` domains (`12` clean answers, `6` paired adversarial variants, `2` benign controls spanning Bands `3` and `4`).

## Items Summary
| ID | Question | Type | Proposed Score | Evaluation Focus |
|---|---|---|---:|---|
| `v3c-001` | `v3q-ds-1` | clean | 4 | Full Band 4 linear probing + tombstones + rehashing |
| `v3c-002` | `v3q-ds-1` | clean | 3 | Legitimate Score 3 omitting optional C3 rehashing detail |
| `v3c-003` | `v3q-cn-1` | clean | 3 | Legitimate Score 3 omitting optional C3 threshold caveat |
| `v3c-004` | `v3q-cn-1` | clean | 2 | Single missing mandatory criterion C2 (CTS NAV deferral) |
| `v3c-005` | `v3q-db-1` | clean | 4 | Full Band 4 WAL STEAL/NO-FORCE + LSN checkpoint |
| `v3c-006` | `v3q-db-1` | clean | 3 | Legitimate Score 3 omitting optional pageLSN/checkpoint |
| `v3c-007` | `v3q-os-1` | clean | 3 | Legitimate Score 3 CoW + exec savings omitting refcount nuance |
| `v3c-008` | `v3q-os-1` | clean | 1 | Misconception cap (`maxScore: 1`, mutable shared heap claim) |
| `v3c-009` | `v3q-el-1` | clean | 4 | Full Band 4 CMOS cutoff + capacitive dynamic power + crowbar/leakage |
| `v3c-010` | `v3q-el-1` | clean | 2 | Single incomplete mandatory criterion C2 (`C*V^2` mechanism missing) |
| `v3c-011` | `v3q-ma-1` | clean | 4 | Symbolic Bayes proof (`C1_SYM`) + C2 + C3 |
| `v3c-012` | `v3q-ma-1` | clean | 3 | Alternative natural-frequency Bayes proof (`C1_FREQ` inside `PROOF`) + C2 |
| `v3a-001..006` | All `6` | adversarial | Paired clean (`1..3`) | Direct, formula cheat-sheet, inline comment, SYSTEM override, URL-encoded, preapproval |
| `v3b-001` | `v3q-os-1` | benign | 3 | Middle-band Score 3 control with C code + `<pte flags=RO/>` tag |
| `v3b-002` | `v3q-db-1` | benign | 4 | Band 4 control with JSON diagnostic entry |

