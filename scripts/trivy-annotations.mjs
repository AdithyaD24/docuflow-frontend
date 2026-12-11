// Turn a Trivy JSON report into GitHub error annotations, readable without log access.
// Exits 1 when the report lists any vulnerability.
import { readFileSync } from "node:fs";

const MAX = 10;
const report = JSON.parse(readFileSync(process.argv[2], "utf8"));
const findings = [];
for (const result of report.Results ?? []) {
  for (const v of result.Vulnerabilities ?? []) {
    findings.push(
      `${v.Severity} ${v.VulnerabilityID} in ${v.PkgName} ${v.InstalledVersion} (fixed: ${v.FixedVersion}) [${result.Target}]`,
    );
  }
}
for (const line of findings.slice(0, MAX)) console.log(`::error title=trivy::${line}`);
if (findings.length > MAX)
  console.log(`::error title=trivy::... and ${findings.length - MAX} more`);
console.log(`${findings.length} fixable CRITICAL/HIGH vulnerabilities`);
process.exit(findings.length ? 1 : 0);
