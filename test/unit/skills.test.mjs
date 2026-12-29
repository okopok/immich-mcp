import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import test from "node:test";
import { loadConfig } from "../../dist/config.js";
import { clearSkillsCatalogCache, getSkillsCatalog } from "../../dist/server.js";

function baseEnv(overrides = {}) {
  return {
    IMMICH_BASE_URL: "http://localhost:2283",
    IMMICH_API_KEY: "test-key",
    ...overrides,
  };
}

test("skills are enabled by default and point at the bundled folder", () => {
  const config = loadConfig(baseEnv());
  assert.equal(config.skills.enabled, true);
  assert.ok(isAbsolute(config.skills.dir));
  assert.ok(config.skills.dir.endsWith("/skills"));
});

test("IMMICH_MCP_SKILLS toggles the extension", () => {
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_SKILLS: "0" })).skills.enabled, false);
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_SKILLS: "false" })).skills.enabled, false);
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_SKILLS: "1" })).skills.enabled, true);
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_SKILLS: "true" })).skills.enabled, true);
});

test("IMMICH_MCP_SKILLS_DIR resolves relative and absolute paths", () => {
  const relativeConfig = loadConfig(baseEnv({ IMMICH_MCP_SKILLS_DIR: "custom-skills" }));
  assert.equal(relativeConfig.skills.dir, resolve(process.cwd(), "custom-skills"));

  const absoluteDir = resolve("/tmp", "my-skills");
  const absoluteConfig = loadConfig(baseEnv({ IMMICH_MCP_SKILLS_DIR: absoluteDir }));
  assert.equal(absoluteConfig.skills.dir, absoluteDir);
});

test("getSkillsCatalog loads valid skills and skips invalid ones", async () => {
  clearSkillsCatalogCache();
  const dir = await mkdtemp(join(tmpdir(), "immich-mcp-skills-unit-"));
  try {
    await mkdir(join(dir, "valid-skill"), { recursive: true });
    await writeFile(
      join(dir, "valid-skill", "SKILL.md"),
      "---\nname: valid-skill\ndescription: A valid skill.\n---\n\n# Valid\n",
    );
    await mkdir(join(dir, "invalid-skill"), { recursive: true });
    await writeFile(
      join(dir, "invalid-skill", "SKILL.md"),
      "---\nname: wrong-name\ndescription: Name does not match the folder.\n---\n\n# Invalid\n",
    );

    const catalog = await getSkillsCatalog(dir);
    assert.ok(catalog);
    assert.deepEqual(catalog.entries.map((entry) => entry.uri), ["skill://valid-skill/SKILL.md"]);
    // The same directory returns the cached catalog instance.
    assert.equal(await getSkillsCatalog(dir), catalog);
  } finally {
    clearSkillsCatalogCache();
    await rm(dir, { recursive: true, force: true });
  }
});

test("getSkillsCatalog returns undefined for a missing directory", async () => {
  clearSkillsCatalogCache();
  const missing = join(tmpdir(), `immich-mcp-no-skills-${Date.now()}`);
  const catalog = await getSkillsCatalog(missing);
  assert.equal(catalog, undefined);
  clearSkillsCatalogCache();
});

test("bundled skills load from the default folder", async () => {
  clearSkillsCatalogCache();
  const config = loadConfig(baseEnv());
  const catalog = await getSkillsCatalog(config.skills.dir);
  assert.ok(catalog);
  assert.equal(catalog.entries.length, 6);
  clearSkillsCatalogCache();
});
