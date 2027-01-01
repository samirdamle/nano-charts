// Pins the manual release path. The 0.9.0 publish taught us two things the
// hard way: pnpm publish can answer 404 for an existing package where the
// npm CLI succeeds, and a local publish must turn provenance off because
// only CI can produce a provenance statement. If either lesson gets
// unlearned in an edit, this test fails.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { PACKAGES, publishPlan } from "./release.mjs";

test("core publishes before react, so react's dependency exists first", () => {
  assert.deepEqual(PACKAGES, ["packages/core", "packages/react"]);
});

test("each package packs with pnpm, then publishes the tarball with npm", () => {
  const plan = publishPlan("packages/react", "@samirdamle/nano-charts-react", "0.3.1");
  assert.equal(plan.length, 2);
  assert.deepEqual(plan[0], { cmd: "pnpm", args: ["pack"], cwd: "packages/react" });
  assert.equal(plan[1].cmd, "npm");
  assert.deepEqual(plan[1].args, [
    "publish",
    "samirdamle-nano-charts-react-0.3.1.tgz",
    "--access",
    "public",
    "--no-provenance",
  ]);
});

test("no step ever calls pnpm publish or changeset publish", () => {
  for (const pkgDir of PACKAGES) {
    for (const step of publishPlan(pkgDir, "@samirdamle/nano-charts", "0.9.0")) {
      assert.notEqual(`${step.cmd} ${step.args[0]}`, "pnpm publish");
      assert.notEqual(step.cmd, "changeset");
    }
  }
});

test("the root release script runs the gate, then this script", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(pkg.scripts.release, /node scripts\/release\.mjs$/);
  assert.doesNotMatch(pkg.scripts.release, /changeset publish/);
});
