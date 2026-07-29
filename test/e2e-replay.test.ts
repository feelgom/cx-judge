import { test } from "node:test";
import assert from "node:assert/strict";
import { runEvaluation } from "../src/run/runner.ts";
import { loadBaselineSnapshot, snapshotFromReport, diffSnapshots } from "../src/run/baseline-diff.ts";

// This is the CI regression detector (plan step 9 / npm test item 2-3):
// full replay eval over both response sets, diffed against the committed
// baselines/baseline.json. A pass -> fail transition fails the build; a
// fail -> pass transition just warns (the snapshot is stale, not broken)
// and asks for `npm run baseline:update`.
//
// Parse failures are not asserted to be zero: two of the 25 baseline judge
// fixtures (TC-007, TC-008) genuinely failed to parse even after the
// live-mode retry when they were recorded, and that is real, reportable
// data about gpt-5-mini's reliability at this token budget, not something
// to paper over by re-recording until it looks clean. Those two cases are
// baked into baselines/baseline.json as "fail," so they do not by
// themselves trigger a regression on a stable replay.

for (const set of ["baseline", "regressed"] as const) {
  test(`replay eval for ${set} covers all 25 cases`, async () => {
    const report = await runEvaluation({ set, mode: "replay" });
    assert.equal(report.cases.length, 25);
    assert.equal(report.mode, "replay");
    assert.equal(report.responseSet, set);
  });
}

test("regressed replay eval reports the 8-case seeded-catch matrix", async () => {
  const report = await runEvaluation({ set: "regressed", mode: "replay" });
  assert.ok(report.summary.seededCatch);
  assert.equal(report.summary.seededCatch?.total, 8);
});

test("replay verdicts match the committed baselines/baseline.json snapshot (no pass -> fail regressions)", async () => {
  const snapshot = await loadBaselineSnapshot();
  assert.ok(
    snapshot,
    "baselines/baseline.json is missing; run `node src/cli.ts eval --set <set> --mode replay --write-baseline` for both sets and commit the result",
  );
  if (!snapshot) return;

  for (const set of ["baseline", "regressed"] as const) {
    const report = await runEvaluation({ set, mode: "replay" });
    const current = snapshotFromReport(report);
    const diff = diffSnapshots(snapshot[set], current);

    if (diff.improvements.length > 0) {
      console.warn(`[${set}] fail -> pass for: ${diff.improvements.join(", ")}. Run \`npm run baseline:update\` to refresh the snapshot.`);
    }
    if (diff.newCases.length > 0) {
      console.warn(`[${set}] new cases not in the snapshot: ${diff.newCases.join(", ")}. Run \`npm run baseline:update\`.`);
    }

    assert.deepEqual(diff.regressions, [], `[${set}] pass -> fail regression detected for: ${diff.regressions.join(", ")}`);
  }
});
