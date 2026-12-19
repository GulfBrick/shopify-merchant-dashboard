import { spawnSync } from "node:child_process";

// Use installed tools only. Select an interpreter that already has Playwright.
const candidates = process.env.PYTHON
  ? [[process.env.PYTHON]]
  : process.platform === "win32"
    ? [["py", "-3"], ["py", "-3.13"], ["python"], ["py", "-3.12"], ["py", "-3.11"]]
    : [["python3"], ["python"]];

for (const [exe, ...flags] of candidates) {
  const check = spawnSync(exe, [...flags, "-B", "-c", "import playwright.sync_api"], { stdio: "ignore" });
  if (check.status !== 0) continue;
  const run = spawnSync(exe, [...flags, "-B", "scripts/acceptance.py", ...process.argv.slice(2)], {
    stdio: "inherit",
  });
  process.exit(run.status ?? 2);
}
console.error("Requires Python 3.10+ with Playwright and an installed Google Chrome. Set PYTHON to your interpreter.");
process.exitCode = 2;
