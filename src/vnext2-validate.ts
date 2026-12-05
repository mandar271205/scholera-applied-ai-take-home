import { validateVNext2Benchmark } from "./vnext2-validator";

const report = validateVNext2Benchmark();
console.log(JSON.stringify(report, null, 2));
if (!report.valid) {
  process.exitCode = 1;
}

