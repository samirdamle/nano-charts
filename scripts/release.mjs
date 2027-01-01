// Manual publish from a local machine.
//
// Why not `changeset publish`? That hands each package to `pnpm publish`,
// and pnpm publish answered 404 Not Found for the existing core package
// during the 0.9.0 release, even though the same account published fine
// through the npm CLI minutes later. So this script keeps the two jobs
// separate. pnpm pack builds each tarball, which is the step that rewrites
// workspace dependencies like `workspace:*` into real version numbers.
// Then the npm CLI publishes the tarball, which is the step that worked.
//
// Provenance stays off here on purpose. A provenance statement is a signed
// record of where a package was built, and npm only accepts it from a CI
// system with the right identity. A laptop cannot produce one, so local
// publishes say --no-provenance out loud. CI publishes keep provenance.
//
// Usage: node scripts/release.mjs [--dry-run]

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const PACKAGES = ["packages/core", "packages/react"];

// The exact commands for one package, as data, so a test can pin the shape
// without publishing anything.
export function publishPlan(pkgDir, name, version) {
  const tarball = `${name.replace("@", "").replace("/", "-")}-${version}.tgz`;
  return [
    { cmd: "pnpm", args: ["pack"], cwd: pkgDir },
    {
      cmd: "npm",
      args: ["publish", tarball, "--access", "public", "--no-provenance"],
      cwd: pkgDir,
    },
  ];
}

function isPublished(name, version) {
  try {
    const out = execFileSync("npm", ["view", `${name}@${version}`, "version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.trim() === version;
  } catch {
    return false;
  }
}

function main() {
  const dryRun = process.argv.includes("--dry-run");
  const root = fileURLToPath(new URL("..", import.meta.url));

  for (const pkgDir of PACKAGES) {
    const { name, version } = JSON.parse(
      readFileSync(join(root, pkgDir, "package.json"), "utf8"),
    );

    if (!dryRun && isPublished(name, version)) {
      console.log(`${name}@${version} is already on npm, skipping.`);
      continue;
    }

    for (const step of publishPlan(pkgDir, name, version)) {
      const args = dryRun && step.cmd === "npm" ? [...step.args, "--dry-run"] : step.args;
      console.log(`$ ${step.cmd} ${args.join(" ")}  (in ${pkgDir})`);
      execFileSync(step.cmd, args, { cwd: join(root, step.cwd), stdio: "inherit" });
    }

    // Clean up the tarball pnpm pack left behind.
    for (const file of readdirSync(join(root, pkgDir))) {
      if (file.endsWith(".tgz")) rmSync(join(root, pkgDir, file));
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
