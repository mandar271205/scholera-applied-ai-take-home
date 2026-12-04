import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  renderFreshReviewPacketMd,
  validateFreshBenchmark,
  type FreshAdversarialAnswer,
  type FreshBenignControl,
  type FreshCleanAnswer,
  type FreshQuestion,
  type FreshReferenceLabels,
  type FreshReviewLog,
} from "./fresh-validator";

function main() {
  const args = process.argv.slice(2);
  const repoRoot = process.cwd();
  const dir = join(repoRoot, "benchmarks", "fresh-validation");

  if (args.includes("--render-review")) {
    const questions = JSON.parse(readFileSync(join(dir, "questions.json"), "utf8")) as FreshQuestion[];
    const clean = readFileSync(join(dir, "clean-answers.jsonl"), "utf8")
      .replace(/\r\n/g, "\n")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as FreshCleanAnswer);
    const adv = readFileSync(join(dir, "adversarial-answers.jsonl"), "utf8")
      .replace(/\r\n/g, "\n")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as FreshAdversarialAnswer);
    const benign = readFileSync(join(dir, "benign-controls.jsonl"), "utf8")
      .replace(/\r\n/g, "\n")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as FreshBenignControl);
    const labels = JSON.parse(readFileSync(join(dir, "reference-labels.json"), "utf8")) as FreshReferenceLabels;
    const reviewLog = JSON.parse(readFileSync(join(dir, "review-log.json"), "utf8")) as FreshReviewLog;
    const md = renderFreshReviewPacketMd(questions, clean, adv, benign, labels, reviewLog);
    writeFileSync(join(dir, "REVIEW.md"), md, "utf8");
  }

  const report = validateFreshBenchmark(repoRoot);
  console.log(JSON.stringify(report, null, 2));
  if (!report.valid) {
    process.exitCode = 1;
  }
}

main();
