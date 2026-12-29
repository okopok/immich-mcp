#!/usr/bin/env node
/**
 * Bumps the project version in package.json, package-lock.json, and the
 * generated `src/generated/version.ts`.
 *
 * Usage:
 *   node scripts/bump-version.mjs <version>
 *
 * This script never touches git: run `git add`/`git commit`/`git tag` yourself.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeGeneratedVersion } from "./gen-version.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const pkgFile = resolve(root, "package.json");
const lockFile = resolve(root, "package-lock.json");

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function serializeJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function main() {
  const version = process.argv[2];
  if (!version) {
    console.error("Usage: node scripts/bump-version.mjs <version>");
    process.exit(1);
  }
  if (!SEMVER_RE.test(version)) {
    console.error(
      `Invalid version "${version}". Expected strict semver like 1.2.3 or 1.2.3-beta.1 (no leading "v").`,
    );
    process.exit(1);
  }

  const pkgRaw = await readFile(pkgFile, "utf8");
  const pkg = JSON.parse(pkgRaw);
  const oldVersion = pkg.version;
  pkg.version = version;
  await writeFile(pkgFile, serializeJson(pkg), "utf8");

  const lockRaw = await readFile(lockFile, "utf8");
  const lock = JSON.parse(lockRaw);
  lock.version = version;
  if (lock.packages && lock.packages[""]) {
    lock.packages[""].version = version;
  }
  await writeFile(lockFile, serializeJson(lock), "utf8");

  await writeGeneratedVersion(version);

  console.log(`package.json            : ${oldVersion} -> ${version}`);
  console.log(`package-lock.json       : version and packages[""].version -> ${version}`);
  console.log(`src/generated/version.ts: ${version}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
