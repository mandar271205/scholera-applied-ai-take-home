import { validateVNext3Benchmark } from "./vnext3-validator";

const report = validateVNext3Benchmark();
console.log(JSON.stringify(report, null, 2));
if (!report.valid) {
  process.exit(1);
}

