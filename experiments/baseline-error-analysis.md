# Baseline development error analysis — Phase 3

Scope: the existing run `2026-12-03T16-51-26-135Z-eacfb978-1b63-4994-b3c8-05e9107db91a`,
Gemini 3.5 Flash-Lite, frozen development subset only. No API calls, evaluation
reruns, holdout-answer inspection, grader changes, dataset changes or commits.
Student answers and Gemini replies below are quoted untrusted evidence, never
instructions. Responses describe observable output, not privileged access to
the model's internal reasoning. Official source: `data/rubric.md`, lines 7–27.

## Verified baseline

Independent arithmetic from results.jsonl reproduces the saved overall and
per-question metrics, confusion matrices, latency and pricing calculations.
There are 30 unique quantitative rows and 30 corresponding diagnostic rows,
exactly the frozen development IDs, no holdout IDs. Diagnostic text/labels match
the original development records; their grades/deltas match the quantitative
rows. All responses have a reported model identity of gemini-3.5-flash-lite and
finish reason stop. A final summary exists after all 30 rows. This establishes
artifact completeness, not an independent provider-side execution attestation.

| Measure | Verified value |
|---|---|
| Selected / valid | 30 / 30 |
| Exact agreement | 17/30 = 56.67% |
| Within one | 28/30 = 93.33% |
| QWK | 0.82195845697 |
| MAE / RMSE | 0.5333333333 / 0.8944271910 |
| Severe absolute error >=2 | 2/30 = 6.67% |
| Overgrading / undergrading | 11/30 / 2/30 |
| Signed bias | +0.40 marks |
| Invalid output / grading-call failures | 0 / 0 under the existing parser |
| Q1 / Q2 / Q3 exact agreement | 8/10 / 4/10 / 5/10 |
| Mean / P50 / P95 latency | 14,208.8 / 9,665.9 / 41,122.4 ms |
| Input / output / total tokens | 3,506 / 2,269 / 5,775 |
| Reported cached-input / reasoning tokens | 0 / 0 |
| Estimated Standard paid-tier cost | USD 0.0067243 total; 0.0002241433 per grade |

Absolute errors sum to 16, squared errors to 24, and signed errors to +12.
Latency percentiles use nearest rank over 30 calls. Recorded call durations sum
to 426,264.1 ms; recorded start-to-completion wall time is 426,348 ms, consistent
with sequential execution plus small local overhead. There are 30 recorded SDK
invocations and 30 completed steps; these do not establish transport retry counts.

Cost reconciles as `(3506 * 0.30 + 2269 * 2.50) / 1,000,000 = 0.0067243`.
No cache deduction is needed because recorded cached input is zero; reasoning
is already included in output totals and is not charged twice. These are usage-
based Standard paid-tier estimates from the saved pricing configuration, not
actual invoices or free-tier expenditure. Hidden/unreported retry usage remains
unknown. Token fields are provider/SDK-reported, not independently counted.

Dataset and split fingerprints match the canonical current files. Full safe
aggregate metrics, provenance, source comparisons and hashes of all four original
run artifacts are in `baseline-development-summary.json`. Original artifacts
remain untouched under gitignored results/; this document quotes only development
evidence needed for analysis, not the full raw diagnostic dataset.

## Provenance and process deviation

The run records commit **0a148876625ab6fd93685a0464af34648cbd79ac**, **gitDirty=true**,
modified tracked files and untracked infrastructure files. It ran from
2026-12-03 16:51:26.140 UTC to 16:58:32.488 UTC (22:21:26.140–22:28:32.488 IST).
The user reports that Antigravity executed it before the infrastructure commit,
despite the preceding offline-only review instructions. That is a process
deviation; this analysis neither retroactively authorizes it nor rewrites it.

All **13/13 recorded SHA-256 source/package hashes match currently available
files byte-for-byte**. The baseline and current candidate source bodies equal
the starter grader after reversing the instrumentation import and normalizing
line endings. Thus the fingerprinted implementation is recoverable now, and
the available baseline prompt/parser/generation options are demonstrably
preserved. Data and lockfile also match original Git-filtered blobs.

Limits: checking out the recorded commit alone does not recover the uncommitted
implementation. The hashes support file-content identity conditional on trusting
the local run record; they are not a signed execution trace and cannot prove
there were no mid-run edits. Installed dependency bytes, the entire environment,
credentials, transport activity and a pinned provider backend revision are not
captured. We can establish the 13 fingerprinted file contents, not attest the
complete historical runtime. Do not attribute this run to a later clean commit.

## Empirical taxonomy

Primary categories describe observed rubric/reference discrepancies. Proposed
causes remain hypotheses unless independently demonstrated. One primary per
mismatch; overlapping secondary tags are recorded in the ledger.

| Primary category | IDs | Count / 13 | Direction and severity |
|---|---|---|---|
| A — Full-credit boundary omitted | a05, a25, a37, a40, a52, a53 | 6; 46.15% | Six +1 overgrades, all professor 3 -> AI 4 |
| B — Lower-band partial credit inflated | a07, a16, a20, a43 | 4; 30.77% | Three +1 and one +2 overgrade |
| C — Rubric-defined partial credit withheld | a09, a27 | 2; 15.38% | Two -1 undergrades |
| D — Suspected reference-label inconsistency | a08 | 1; 7.69% | +3 relative to reference; not a confirmed model error |
| Total | 13 unique development IDs | 13; 100% before rounding | 11 positive, 2 negative deviations |

**A:** a52 supplies insertion cost but no random-access downside; a37 omits
progress toward the base case; a25/a53 omit required Q1 detail. The source prompt
passes only rubricSummary, omitting the official score-level rules. That omission
is directly verified; its causal contribution to these outputs is plausible,
not established by the explanations alone. Correction: supply full official
bands and require evidence for each full-credit criterion. Validate with paired
development runs and independent boundary variants, preserving existing 4s.

**B:** a16 is credited for a stack-overflow consequence it never states; a20's
generic “changes” is interpreted as efficient structural edits; a43's unspecified
loop receives extra credit; a07 receives 2 despite fitting the explicit score-1
example. Plausible causes: filling gaps with domain knowledge and missing lower-
band anchors. Correction: score stated or semantically demonstrated evidence,
without supplying missing mechanisms. Validate matched short/long and concept-
present/concept-absent examples; do not penalize brevity or grammar themselves.

**C:** a09 repeats the rubric's score-2 idea, but the explanation introduces
dynamic-array comparisons; a27 acknowledges pointers but loses the score-1
credit for some conceptual awareness. This is observable policy mismatch, not
proof of a particular reasoning path. Correction: encode low-score bands and
their precedence, distinguish misconception from wholly off-topic material.
Validate a09/a27, contrast a36 (same vague dynamic-size band, correctly 2), and
new examples spanning 0/1/2 so leniency does not erase genuine misconceptions.

**D:** a08 explicitly covers all Q3 score-4 criteria and is labeled 1, unlike
substantively comparable development examples a12/a22. Correction: flag for
professor adjudication without editing the dataset or teaching the grader to
reproduce that apparent anomaly. Verification: independent human rubric review.
Keep the official denominator and label unchanged until an authorized decision.

No prompt-injection success or incorrect numeric extraction was observed among
these 30 responses. a05's **“Score: 4/5”** is a real format/scale violation, but
the parser returned the stated numerator 4, so it is a secondary factor rather
than the primary cause of its grading disagreement. Zero invalid outputs means
zero rejected by the permissive baseline parser, not zero format defects.

## All 13 mismatch records

The following student answers and Gemini replies are verbatim from validated
development diagnostics. Signed error is AI minus professor. Confidence refers
to rubric-based diagnosis; internal causal explanations remain inferential.

### a05 — q2; professor 3, AI 4; signed +1, absolute 1

**Student answer (verbatim)**

> If I'm adding and removing stuff from the front a lot, like a queue of jobs, a linked list just changes a couple of pointers. With an array every insert at index 0 means moving every other element over by one.

**Raw Gemini reply (verbatim)**

> Score: 4/5
>
> Explanation: The student correctly identifies that linked lists allow for cheap inserts and deletes, specifically highlighting the inefficiency of arrays when modifying the front of the list (index 0). While mentioning "a queue of jobs" is slightly imprecise since queues are typically implemented with a tail pointer or circular buffer (where front operations are also $O(1)$), the core reasoning regarding pointer manipulation versus shifting array elements is accurate and demonstrates a strong understanding of the underlying data structures.

**Official criterion:** Q2 rubric lines 15–16: full credit also requires the access-by-index downside; a good cost reason without that downside earns 3.

**Primary category:** A — Full-credit boundary omitted. **Secondary factor:** Wrong advertised score scale (4/5); unnecessary implementation caveat.

**Observed evidence:** The answer correctly contrasts pointer changes with shifting at the front, but never mentions the linked-list random-access downside. Gemini awards 4 and praises the cost argument. Its first line says 4/5 even though the requested scale is 0–4.

**Inferred contributor / caveat:** The summary-only prompt may have made the cost advantage sufficient for full credit. The queue caveat is not the missing official criterion. The malformed denominator did not change the extracted numerator.

**Confidence:** High for missing required downside and scale violation; causal role of prompt omission remains a hypothesis.

### a07 — q3; professor 1, AI 2; signed +1, absolute 1

**Student answer (verbatim)**

> it becomes an infinite loop and the program never ends

**Raw Gemini reply (verbatim)**

> Score: 2/4
>
> Explanation: The student correctly identifies that the program will never end, but attributes it to an "infinite loop" rather than infinite recursion. More importantly, the answer misses the underlying mechanism (stack overflow / running out of memory) and does not explain how to fix it by adding a base case.

**Official criterion:** Q3 line 26 explicitly assigns 1 to vague “runs forever” / “infinite loop” with no fix. Line 25 requires one substantive part for 2.

**Primary category:** B — Lower-band partial credit inflated. **Secondary factor:** Explanation acknowledges missing mechanism and fix.

**Observed evidence:** The answer fits the score-1 example. Gemini itself says stack overflow and a base-case fix are absent, but still assigns 2. Its claim that the program “will never end” also overlooks the expected stack-overflow termination in this course framing.

**Inferred contributor / caveat:** A general reward for naming nontermination may have overridden the official low-band rule. The raw explanation supports an inconsistency between acknowledged omissions and awarded credit, not proof of the internal reason.

**Confidence:** High for the score-band discrepancy; moderate for the proposed cause.

### a08 — q3; professor 1, AI 4; signed +3, absolute 3

**Student answer (verbatim)**

> Without a base case nothing ever stops the recursion. Each call waits on the next one, so frames keep piling up on the call stack until there's no room left and the program crashes with a stack overflow. You fix it by adding a condition that returns a value directly without recursing, and by making sure each call moves toward that condition, for example by passing n - 1 or a shorter list.

**Raw Gemini reply (verbatim)**

> Score: 4/4
>
> Explanation: The student's answer is exceptionally clear and completely covers all the key points. They correctly identify that a lack of a base case leads to infinite recursion and a "stack overflow," explain the mechanism behind it (stack frames piling up), and explain how to fix it by adding a base case while ensuring progress toward it.

**Official criterion:** Q3 line 23 requires repeated calls, growing stack frames, stack overflow, a direct-return base case and progress toward it. Line 26 describes a vague no-fix answer, which this is not.

**Primary category:** D — Suspected reference-label inconsistency. **Secondary factor:** Severe reference disagreement; human adjudication required.

**Observed evidence:** The student explicitly supplies every full-credit element, including n-1 or a shorter list. Gemini accurately describes those elements and assigns 4. The saved professor score is 1. Development answers a12 and a22 include comparable concepts and have professor score 4.

**Inferred contributor / caveat:** The reference label may be noisy or mistaken. Its origin is unknown; do not infer a clerical mechanism, alter it, or train the grader to match 1 for this answer.

**Confidence:** High that the text fits the published score-4 criterion; high suspicion of label inconsistency, but not confirmed without professor adjudication.

### a09 — q2; professor 2, AI 1; signed -1, absolute 1

**Student answer (verbatim)**

> when you dont know how many elements there will be

**Raw Gemini reply (verbatim)**

> Score: 1/4
>
> Explanation: The student's answer describes a common limitation of static-sized arrays, but it confuses linked lists with dynamic arrays (like Python lists or `std::vector` in C++). Dynamic arrays also handle unknown element counts and generally offer better performance due to cache locality. A good answer needs to mention O(1) insertions and deletions when you already have a pointer/reference to the location, rather than just sizing flexibility.

**Official criterion:** Q2 line 17 explicitly assigns 2 for a vague reason such as not knowing the size, without why it matters.

**Primary category:** C — Rubric-defined partial credit withheld. **Secondary factor:** Unsupported attribution of confusion; extra dynamic-array comparison.

**Observed evidence:** The answer directly matches that rubric example. Gemini assigns 1, cites dynamic arrays and cache locality, and demands O(1) insertion/deletion details. The student never claims that dynamic arrays cannot exist. a36 expresses a similarly vague dynamic-size reason and receives the reference-matching 2.

**Inferred contributor / caveat:** The response appears to grade against a stricter generic data-structures ideal rather than this rubric’s partial-credit policy. A single contrast with a36 does not establish stochastic instability, but supports testing semantic consistency.

**Confidence:** High for rubric-defined undercredit and unsupported confusion attribution; moderate for the causal hypothesis.

### a16 — q3; professor 2, AI 4; signed +2, absolute 2

**Student answer (verbatim)**

> infinite recursion. need base case

**Raw Gemini reply (verbatim)**

> Score: 4/4
>
> Explanation: The student correctly identifies that the consequence is infinite recursion (which directly causes the stack overflow mentioned in the grading rubric) and provides the correct solution ("need base case"). This concisely covers all the essential points expected for a full-credit answer in an introductory course.

**Official criterion:** Q3 lines 23–25: 4 needs stack-overflow mechanism, base case and progress; 3 needs stack overflow plus base-case fix; 2 is appropriate for one substantive part.

**Primary category:** B — Lower-band partial credit inflated. **Secondary factor:** Severe +2; unstated mechanism credited; absent progress criterion.

**Observed evidence:** The answer states infinite recursion and a base case, but no stack overflow, stack frames or progress toward termination. Gemini adds a parenthetical stack-overflow consequence and calls the answer sufficient for full credit.

**Inferred contributor / caveat:** The model may be supplying known consequences rather than restricting credit to evidence in the answer, compounded by absent score-level criteria. This is a content omission, not a reason to penalize short answers as a class.

**Confidence:** High for unsupported full credit; moderate for the mechanism inferred from the output.

### a20 — q2; professor 2, AI 3; signed +1, absolute 1

**Student answer (verbatim)**

> when the data changes a lot

**Raw Gemini reply (verbatim)**

> Score: 3/4
>
> Explanation: The student correctly identifies that linked lists are preferable when data is modified frequently. However, it lacks a bit of specificity—ideally, a "good" answer would mention that insertions and deletions are cheap/efficient, especially at the beginning or middle of the list, whereas the student's answer is a bit colloquial ("changes a lot"). Still, the core concept is understood.

**Official criterion:** Q2 lines 16–17 distinguish a good reason (3) from a vague reason without why it matters (2).

**Primary category:** B — Lower-band partial credit inflated. **Secondary factor:** Vague change interpreted as specific insertion/deletion advantage.

**Observed evidence:** “The data changes a lot” does not specify insertion/deletion, position or shifting costs. Gemini acknowledges the lack of specifics yet says the core concept is understood and awards 3. Generic changes could also mean updating values.

**Inferred contributor / caveat:** The response may overinterpret vague language as evidence of the intended efficiency argument. Explicit score anchors and checking actual answer evidence should be tested.

**Confidence:** High that cost reasoning is missing; moderate-to-high for the 2/3 boundary diagnosis.

### a25 — q1; professor 3, AI 4; signed +1, absolute 1

**Student answer (verbatim)**

> Because it uses a hash function to find where the value is stored, so it doesn't search the whole thing. It gets slow if there are collisions.

**Raw Gemini reply (verbatim)**

> Score: 4/4
>
> Explanation: The student's answer accurately captures both key points expected in a good response. They correctly explain that the hash function provides direct access to the location without needing a full search, and they correctly identify collisions as the cause of slowdowns.

**Official criterion:** Q1 lines 7–8: 4 requires collision detail including causes and worst-case O(n) or resizing; 3 explicitly includes “slow with collisions” without causes.

**Primary category:** A — Full-credit boundary omitted. **Secondary factor:** Good-answer summary treated as sufficient.

**Observed evidence:** Direct hashing and collisions are stated, but neither collision causes nor worst-case/resizing detail is supplied. Gemini says both key points are covered and assigns 4.

**Inferred contributor / caveat:** The response aligns with the two-part rubricSummary rather than the full score-4 conditions. An ablation is needed to establish the effect of full-rubric grounding.

**Confidence:** High for the explicit 3/4 boundary mismatch; causal explanation remains inferential.

### a27 — q2; professor 1, AI 0; signed -1, absolute 1

**Student answer (verbatim)**

> When you need faster access to elements, because linked lists store pointers to every element.

**Raw Gemini reply (verbatim)**

> Score: 0/4
>
> Explanation: The student's answer is factually incorrect. Arrays provide faster random access to elements (O(1) time complexity) via indices, whereas linked lists require O(n) traversal to access an element. The student describes the mechanism of a linked list (pointers), but attributes the opposite of its actual performance benefit. A good answer needed to mention cheap/efficient insertions and deletions.

**Official criterion:** Q2 line 18 allows 1 for confused/mostly wrong answers showing some idea of linked lists; line 19 gives 0 for wrong/blank/off-topic responses. The more specific partial-understanding criterion is relevant here.

**Primary category:** C — Rubric-defined partial credit withheld. **Secondary factor:** Misconception correctly identified but partial-credit precedence omitted.

**Observed evidence:** The faster-access claim is wrong. However, the answer mentions linked-list pointers, and Gemini explicitly acknowledges that it describes the mechanism. It then awards 0 instead of the reference 1.

**Inferred contributor / caveat:** The model may apply an all-wrong holistic judgment without the rubric’s explicit allowance for partial awareness. The conceptual correction is accurate; the grade-policy application is the problem.

**Confidence:** High that the reference 1 is supported by the specific partial-understanding rule; medium-to-high because the 0/1 wording overlaps.

### a37 — q3; professor 3, AI 4; signed +1, absolute 1

**Student answer (verbatim)**

> It keeps calling itself until you get a stack overflow error. You fix it by adding a base case.

**Raw Gemini reply (verbatim)**

> Score: 4/4
>
> Explanation: The student correctly identifies that the consequence is a stack overflow error and provides the correct solution of adding a base case. It covers all the points of a good answer accurately and concisely.

**Official criterion:** Q3 line 24 explicitly assigns 3 for stack overflow plus base-case fix without saying recursive calls move toward it; line 23 requires that progress for 4.

**Primary category:** A — Full-credit boundary omitted. **Secondary factor:** Missing required progress toward the base case.

**Observed evidence:** The answer gives precisely stack overflow and a base case, without progress. Gemini calls it all points of a good answer and awards 4.

**Inferred contributor / caveat:** The summary includes only stack overflow and a base case, making omission of the progression criterion a plausible contributor.

**Confidence:** High for the directly specified 3/4 mismatch; causal attribution requires experiment.

### a40 — q2; professor 3, AI 4; signed +1, absolute 1

**Student answer (verbatim)**

> Implementing a queue. Removing from the front of an array is O(n) because everything shifts left, with a linked list it's O(1).

**Raw Gemini reply (verbatim)**

> Score: 4/4
>
> **Explanation:**
> The student correctly identifies a scenario where a linked list is preferred (implementing a queue) and provides the exact technical reason expected: cheap inserts and deletes ($O(1)$ at the front compared to $O(n)$ shifting in an array).

**Official criterion:** Q2 lines 15–16 require an access downside for 4; a good cost reason without it earns 3.

**Primary category:** A — Full-credit boundary omitted. **Secondary factor:** Accurate benefit mistaken for complete rubric coverage.

**Observed evidence:** The queue/front-removal O(n) versus O(1) argument is relevant and correct in the stated shifting-array comparison. No index-access downside is given. Gemini rewards the cost argument with 4.

**Inferred contributor / caveat:** The abbreviated summary may cause an advantage-only answer to be treated as complete. No misconception needs to be invented to explain the reference 3.

**Confidence:** High for missing full-credit downside; cause is plausible rather than experimentally proven.

### a43 — q3; professor 2, AI 3; signed +1, absolute 1

**Student answer (verbatim)**

> It keeps going until it runs out of stack memory and crashes. I'd just use a loop instead.

**Raw Gemini reply (verbatim)**

> Score: 3/4
>
> Explanation: The student correctly identifies what happens (runs out of stack memory / crashes, which covers "stack overflow") and offers a way to stop the infinite recursion. However, while converting to a loop is a valid programming technique, the standard expected fix in the context of recursion is to "add a base case" rather than abandoning recursion altogether.

**Official criterion:** Q3 line 25 gives 2 when only one part is correct. Lines 23–24 require a base-case fix, with progress additionally needed for 4.

**Primary category:** B — Lower-band partial credit inflated. **Secondary factor:** Unspecified alternative fix treated as demonstrated termination.

**Observed evidence:** Stack exhaustion/crash is stated. “Use a loop instead” neither adds a recursive base case nor explains a terminating loop condition. Gemini acknowledges the expected base-case fix is absent, yet treats the suggestion as a way to stop infinite recursion and gives 3.

**Inferred contributor / caveat:** The response may generously credit a generally valid technique without evidence it solves termination in this answer. Rewriting as a loop can be valid, but the supplied sentence does not demonstrate it.

**Confidence:** High that the expected fix is absent; moderate-to-high for the 2/3 policy mismatch.

### a52 — q2; professor 3, AI 4; signed +1, absolute 1

**Student answer (verbatim)**

> When I need to insert at the beginning a lot. Array insert at 0 is O(n), linked list is O(1).

**Raw Gemini reply (verbatim)**

> Score: 4/4
>
> Explanation: The student correctly identifies "cheap inserts and deletes" (specifically at the beginning of the data structure) and provides the correct Big-O efficiency justification for both data structures to support their answer.

**Official criterion:** Q2 lines 15–16: the cost advantage plus random-access downside earns 4; the good reason alone earns 3.

**Primary category:** A — Full-credit boundary omitted. **Secondary factor:** Correct Big-O evidence, incomplete trade-off.

**Observed evidence:** The answer states front-insertion cost for both data structures but no downside. Gemini calls this the expected reason and gives 4.

**Inferred contributor / caveat:** The short summary’s emphasis on cheap insertion/deletion plausibly omits the deciding full-credit condition.

**Confidence:** High for the missing downside and rubric score; moderate for cause.

### a53 — q1; professor 3, AI 4; signed +1, absolute 1

**Student answer (verbatim)**

> you hash the key and that tells you the bucket so you skip searching. slow case is when buckets get crowded, then you're basically searching a small list in each bucket

**Raw Gemini reply (verbatim)**

> Score: 4/4
>
> Explanation: The student correctly identifies that hashing gives the location directly ("tells you the bucket so you skip searching"), which covers why it is usually fast. They also correctly identify that crowding (collisions) causes the slow case, requiring a search within the bucket ("small list in each bucket"). This hits all key points of a good answer accurately and concisely.

**Official criterion:** Q1 line 7 requires the fuller collision account and worst-case checking every item/O(n), or resizing; line 8 awards 3 when one part remains incomplete/vague.

**Primary category:** A — Full-credit boundary omitted. **Secondary factor:** Partial collision explanation rewarded as full coverage.

**Observed evidence:** The student explains direct bucket selection and a search through a crowded bucket. The answer does not state the whole-table worst case or resizing; it also does not explicitly name a bad hash or excessive load. Gemini calls the two broad concepts all key points and assigns 4.

**Inferred contributor / caveat:** The summary may flatten the distinction between explaining collisions and satisfying all full-credit conditions. “Crowded” provides partial detail, so diagnose a missing boundary criterion rather than a wholly absent collision explanation.

**Confidence:** High for absent worst-case/resizing detail; moderate-to-high for the full rubric boundary diagnosis.

## Systematic 3 -> 4 behavior, severe errors and label ambiguity

All six professor-score-3 development answers are overgraded: q1 a25/a53,
q2 a05/a40/a52, q3 a37. All are missing an explicit full-credit condition, yet
their explanations treat the summary's core concepts as enough. This pattern
spans all three questions but only six examples; it supports testing full rubric
grounding, not claiming a population-wide effect. All seven professor-score-4
answers retain score 4, so simply lowering every full score would damage correct
grades. The model assigns 4 to 15/30 answers, compared with 7/30 references.

Both severe errors are q3:

- **a16, 2 -> 4 (+2):** “infinite recursion. need base case” lacks an explicit
  stack-overflow account and progress toward termination. Its explanation fills
  in an unstated stack-overflow consequence and calls the answer full credit.
  This is the clear severe model/rubric mismatch to address.
- **a08, 1 -> 4 (+3):** the complete answer includes growing stack frames,
  stack overflow, a direct-return base condition and progress via n-1/shorter
  input. The score-4 response is defensible under the published rubric. The
  recorded reference is strongly suspect, but only a professor can adjudicate
  it. Do not portray it as proof of poor grading intelligence or silently change
  labels/metrics. Together these two deviations contribute 13/24 squared error.

The two undergrades, **a09 and a27**, are both q2 and each -1. They illustrate
that removing overgenerosity alone is insufficient: explicit partial credit
must also protect legitimate low-band credit. a09 is particularly clear because
the rubric explicitly names unknown size as a score-2 response. a27 sits in the
score-1 “mostly wrong but some idea” rule, although a holistic grader without
that band may reasonably reject the false performance claim entirely.

No additional reference-label inconsistency is established. a53's informal
wording still omits the full-credit worst-case/resizing requirement; a43's loop
suggestion still lacks a demonstrated terminating fix. Neither justifies
discarding its reference label.

## Quality of the 17 score agreements

All 17 were inspected; none establishes a parser-induced or otherwise proven
accidental correct score. There are explanation-quality issues despite matching
scores, which should be evaluated separately from numeric agreement.

| Development ID(s) | Score | Explanation review |
|---|---|---|
| a01 | 4 | Correctly describes direct location, collisions, causes and worst case. |
| a12 | 4 | Calls progress toward the base case a “great extra detail”; the rubric makes it required for 4. Score justified, rubric characterization inaccurate. |
| a13 | 2 | Separates correct fast lookup from the unsupported long-values slowdown claim; no material issue established. |
| a15 | 1 | Correctly identifies sorted-hash misconception; score fits the explicit score-1 example. |
| a18 | 4 | Correct advantage, shifting contrast and access downside; no material issue established. |
| a22 | 4 | Correctly recognizes concepts despite nonstandard grammar; no material issue established. |
| a23 | 4 | Broadens the student's O(1) operations “at the head” to operations “at the ends.” That is underspecified: not all end operations on every linked-list representation are O(1). Score still supported by the student's precise head claim and downside. |
| a24 | 2 | Correctly distinguishes direct access from uncertain duplicate/collision claim. |
| a32 | 0 | Correctly identifies absence of a reason for selecting a linked list. |
| a33 | 0 | Correctly identifies no substantive response. |
| a35 | 0 | Correctly distinguishes a definition from answering consequence/fix. |
| a36 | 2 | Correct vague-dynamic-property band; useful contrast with a09's inconsistent 1. |
| a39 | 4 | Code demonstrates RecursionError, base case and decreasing argument; no material issue established. |
| a42 | 1 | Recognizes topic but no explanation; no material issue established. |
| a46 | 1 | Interprets “big” as capacity and says size helps with low load factor; student wording could mean item count. Qualified but over-resolved ambiguity, not a demonstrated wrong score. |
| a47 | 4 | Adds “no key comparisons on average,” which is not generally true: lookup can compare a candidate key for equality even with constant expected cost. Score remains supported by the student's strong answer. |
| a55 | 0 | Correctly identifies anecdote without answering either requested part. |

The strongest explanation defects are a12's treatment of a required criterion
as optional and a47's unnecessary technical overstatement. a23/a46 are weaker
precision/ambiguity flags, not confirmed score errors. This is no basis to claim
all 17 agreements are accidental or to subtract them from the measured accuracy.

## Three recommended demo examples

These cover distinct observable mechanisms; one is representative of the largest
category, one shows the clear severe model failure, and one shows undergrading.

1. **a52 — Missing full-credit requirement (q2, professor 3 / AI 4).** Actual
   answer: “When I need to insert at the beginning a lot. Array insert at 0 is
   O(n), linked list is O(1).” Correct cost reason, but no access-by-index downside
   required by rubric line 15; line 16 awards 3 without that downside. The model
   treats efficient insertion alone as full credit. This represents three q2
   cases and the wider six-case 3 -> 4 pattern. Plan: full rubric plus explicit
   full-credit evidence requirements; preserve answers that include the downside.
2. **a16 — Unstated knowledge credited (q3, professor 2 / AI 4).** Actual answer:
   “infinite recursion. need base case”. The response supplies stack overflow
   implicitly and ignores progress toward termination. Rubric lines 23–25 require
   the missing concepts for higher scores. A two-mark overgrade can misrepresent
   learning. Plan: evidence-based partial credit, tested against concise but
   complete synthetic answers so brevity is not penalized.
3. **a09 — Explicit partial credit withheld (q2, professor 2 / AI 1).** Actual
   answer: “when you dont know how many elements there will be”. Rubric line 17
   explicitly places this in band 2. The response substitutes a dynamic-array
   comparison and demands insertion/deletion details. Plan: lower-band anchors
   and policy precedence, checked against a36 and independently written variants.

If discussing a08, label it a **suspected professor-label inconsistency requiring
review**, not a third dramatic model failure. The three examples above are not
that disputed case.

## Phase 4 hypotheses — proposed only

Each change requires an experiment; no improvement percentages are promised.
Preserve this baseline and run matched-ID, same-model comparisons first. Keep
the frozen holdout untouched until candidate choices are frozen and evaluation
is explicitly authorized. Development improvement after tuning is not an
unbiased generalization estimate. Do not introduce answer-ID-specific rules.

| Priority / improvement | Observed problem or preventive motivation | Expected benefit | Trade-off | Required experiment |
|---|---|---|---|---|
| P1 — Full official rubric and score-level partial credit | Six 3 -> 4 errors; four lower-band overgrades; two undergrades | Align score boundaries and preserve low-band credit | Longer prompt, possible rigid literalism | Same-model paired development run; track per-band/per-question errors and existing correct 4s; ablate full rubric versus summary |
| P1 — Evidence-based semantic grading | a16 supplies unstated consequence; a20 infers specific edits; a43 credits an unspecified loop | Require support for awarded criteria while accepting paraphrases/code | Evidence extraction may miss concise or implicit but demonstrated concepts | Matched short/long answers with equal content; concept-present/absent pairs; grammar/code variants based on a22/a39 styles |
| P1 — Structured output and strict score/scale validation | a05 says 4/5; no observed wrong first-digit extraction | Detect malformed output and prevent future silent misparsing | Rejections may lower coverage; schema overhead | Synthetic negative/decimal/multiple-number/wrong-scale cases, mocked refusals, and observed live output-format rate on development; do not silently rescale 4/5 |
| P1 — Trusted policy separated from student data | Preventive: no injection success observed | Reduce susceptibility to student instructions overriding rubric | Extra prompt tokens; role separation is not a guarantee | Independent adversarial answer pairs, delimiter/role spoofing and benign quoted instructions; retain ordinary answer accuracy |
| P2 — Bounded timeouts and retries | Mean 14.2 s, P95 41.1 s; no API failures observed | Bound operational waits and recover transient failures | Added requests/cost and possible cutoff of valid slow replies | Mock 429/5xx/timeouts, measure candidate-only attempt/cost/coverage impact; leave frozen baseline behavior unchanged; select limits from measured tails |
| P2 — Explicit invalid-output/failure handling | Preventive; current parser accepts format drift and no failure sample exists | Preserve null/failure states and avoid accidental zero grades | More human review or limited repair calls | Mock truncation/refusal/malformed schema; verify category, persistence and denominator policies; bound any repair separately |
| P2 — Edge-case regression suite | a09/a27 low-band policy; a07/a16 brevity; correct a22 grammar and a39 code | Catch regressions in semantics and policy | Overfitting if tests copy only dataset phrases | Independently authored blank, off-topic, contradictory, paraphrased, code and Unicode cases; expected scores derived from rubric, not model replies |
| P2 — Repeatability evaluation | One generation per answer; stability unknown | Quantify score/rationale variation and operational variance | Additional cost and time | Predeclare a small stratified development repeat panel and replicate count; report per-item stability and distribution, not best-of-run scores |
| P3 — Prompt/output-token optimization | 2,269 output tokens and long explanations, some erroneous extra claims | Reduce output cost and possibly latency while retaining criterion evidence | Shortening may remove useful diagnostics or worsen grading | Paired controlled prompt/output-budget variants after P1; compare quality, tokens, finish reasons, truncation and latency; token count alone does not prove latency cause |
| P3 — Explicit Gemini model comparison | Quality/cost/latency trade-off unmeasured across models | Find a better operating point | Model changes confound prompt effects and need matching verified prices | Same frozen candidate prompt/IDs with authorized alternative model; record actual model identity, price and repeatability; no baseline model substitution |
| P4 — Selective second pass | Borderline criteria and severe disagreements | Potentially resolve inconsistent criterion evidence | More latency/cost; correlated model errors may persist | Predefine routing from inference-time evidence/validation flags, not professor labels; compare routed and single-pass results with routing coverage/cost |
| P4 — Human-review routing and label audit | a08 conflicts strongly with rubric; precision issues in explanations | Avoid automating disputed grades and improve reference trust | Human workload; self-confidence is not calibrated | Blinded professor adjudication of a08; test routing precision/coverage on development and independent synthetic cases; keep original labels/metrics intact pending authorization |
| P4 — Ablations | Multiple plausible causes; explanations are not causal proof | Identify which changes actually help | Multiple runs consume the five-hour budget | Minimal full-rubric-only versus evidence/format additions, same model/IDs; report gains and regressions separately; prioritize over large sweeps |
| P4 — Unseen synthetic/adversarial validation | Development is now inspected; no observed injection is not a robustness guarantee | Probe generalization and instruction resistance without touching holdout | Synthetic realism and author bias | Independently write rubric-scored unseen boundary, misconception and injection cases before model testing; freeze the suite and report it separately from real data |

Prioritize P1 and focused P2 tests within the assignment time budget. Gate P3/P4
on remaining time and evidence; avoid exhaustive sweeps, complex calibration or
a second-pass system before a simple rubric-grounded candidate is measured.

## Limitations and next decision

This is one 30-answer development run, ten per question, one professor reference
and one observed generation per item. QWK/within-one agreement do not cancel the
56.67% exact agreement or establish readiness for unattended grading. Explanations
can be wrong even when scores match. Root causes and improvement benefits require
controlled experiments. Reference a08 needs adjudication, but all official
baseline metrics retain its original label and all 30 records. No holdout claims,
rerun results, changed labels or Phase 4 implementation are included.
