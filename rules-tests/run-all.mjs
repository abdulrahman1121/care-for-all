// Runs every suite in ./suites against the emulator and stops with a failing exit code if any suite fails.
// Start the emulator first, e.g. from the repo root:
//   npx firebase-tools emulators:exec --only auth,firestore --project demo-rules-test "cd rules-tests && npm test"
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const suites = readdirSync(new URL("./suites/", import.meta.url)).filter((f) => f.endsWith(".test.mjs") || f.endsWith(".test.ts")).sort();
let failed = 0;
for (const suite of suites) {
  console.log(`\n=== ${suite} ===`);
  const run = spawnSync(process.execPath, ["--import", new URL("./firebase-hook.mjs", import.meta.url).pathname, new URL(`./suites/${suite}`, import.meta.url).pathname], { stdio: "inherit" });
  if (run.status !== 0) failed++;
}
console.log(failed ? `\n${failed} suite(s) FAILED` : `\nall ${suites.length} suites passed`);
process.exit(failed ? 1 : 0);
