import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after, before } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createMockImmich } from "./mock-immich.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const serverEntry = join(root, "dist/index.js");

const EXPECTED_SKILLS = [
  "immich-album-builder",
  "immich-duplicate-cleanup",
  "immich-library-health",
  "immich-people-cleanup",
  "immich-photo-search",
  "immich-remote-upload",
];

const mock = createMockImmich();
let baseUrl;
let downloadDir;

before(async () => {
  baseUrl = await mock.start();
  downloadDir = await mkdtemp(join(tmpdir(), "immich-mcp-skills-test-"));
});

after(async () => {
  await mock.stop();
  if (downloadDir) await rm(downloadDir, { recursive: true, force: true });
});

async function connect(envOverrides = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  Object.assign(
    env,
    {
      IMMICH_BASE_URL: baseUrl,
      IMMICH_API_KEY: "test-api-key",
      IMMICH_MCP_LOG_LEVEL: "error",
      IMMICH_MCP_DOWNLOAD_DIR: downloadDir,
    },
    envOverrides,
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    env,
    stderr: "pipe",
  });
  const client = new Client({ name: "immich-mcp-skills-test", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

test("declares the skills extension and lists validated manifests", async () => {
  const client = await connect();
  try {
    const capabilities = client.getServerCapabilities();
    assert.ok(capabilities);
    assert.deepEqual(capabilities.extensions?.["io.modelcontextprotocol/skills"], { directoryRead: true });
    assert.ok(capabilities.resources, "resources capability must be advertised");
    assert.match(client.getInstructions() ?? "", /skills\/list/);

    const skills = new SkillsClient(client);
    assert.equal(skills.supported, true);
    assert.equal(skills.directoryRead, true);

    const { skills: entries, invalid } = await skills.list();
    assert.equal(invalid.length, 0);
    assert.deepEqual(entries.map((entry) => entry.frontmatter.name).sort(), EXPECTED_SKILLS);

    for (const entry of entries) {
      assert.equal(entry.uri, `skill://${entry.frontmatter.name}/SKILL.md`);
      assert.equal(typeof entry.frontmatter.description, "string");
      assert.ok(entry.frontmatter.description.length > 0);
      assert.ok(Array.isArray(entry.resources), "expected a complete file manifest");
      const manifest = entry.resources.find((resource) => resource.uri === entry.uri);
      assert.ok(manifest, "manifest must include SKILL.md");
      assert.match(manifest.digest, /^sha256:[0-9a-f]{64}$/);
      assert.ok(manifest.size > 0);
      for (const resource of entry.resources) {
        assert.ok(resource.uri.startsWith(`skill://${entry.frontmatter.name}/`));
      }
    }
  } finally {
    await client.close();
  }
});

test("reads and verifies SKILL.md and supporting files", async () => {
  const client = await connect();
  try {
    const skills = new SkillsClient(client);
    const { skills: entries } = await skills.list();
    const search = entries.find((entry) => entry.frontmatter.name === "immich-photo-search");
    assert.ok(search, "expected immich-photo-search skill");

    const manifest = await skills.read(search);
    assert.equal(manifest.verified, true);
    assert.equal(manifest.frontmatter.name, "immich-photo-search");
    assert.match(manifest.body, /# Searching the Immich library/);
    assert.match(manifest.text ?? manifest.body, /references\/search-filters\.md/);

    const own = search.resources.find((resource) => resource.uri === search.uri);
    assert.equal(`sha256:${createHash("sha256").update(manifest.bytes).digest("hex")}`, own.digest);
    assert.equal(manifest.bytes.byteLength, own.size);

    const reference = await skills.read(search, "references/search-filters.md");
    assert.match(reference.text, /Immich search filters cheat sheet/);

    const { skill } = await skills.get(search.uri);
    assert.equal(skill.uri, search.uri);
    assert.equal(skill.frontmatter.name, "immich-photo-search");

    const { resources } = await client.listResources();
    assert.ok(resources.some((resource) => resource.uri === search.uri && resource.mimeType === "text/markdown"));
  } finally {
    await client.close();
  }
});

test("lists skill directories via resources/directory/read", async () => {
  const client = await connect();
  try {
    const skills = new SkillsClient(client);
    const rootListing = await skills.readDirectory("skill://immich-photo-search");
    assert.deepEqual(
      rootListing.resources.map((resource) => `${resource.name}:${resource.mimeType}`).sort(),
      ["SKILL.md:text/markdown", "references:inode/directory"],
    );

    const references = await skills.readDirectory("skill://immich-photo-search/references");
    assert.deepEqual(references.resources.map((resource) => resource.name), ["search-filters.md"]);
  } finally {
    await client.close();
  }
});

test("returns -32602 for unknown skill, file and directory URIs", async () => {
  const client = await connect();
  try {
    const skills = new SkillsClient(client);
    await assert.rejects(
      () => skills.get("skill://no-such-skill/SKILL.md"),
      (error) => error?.code === -32602,
    );
    await assert.rejects(
      () => client.readResource({ uri: "skill://immich-photo-search/references/missing.md" }),
      (error) => error?.code === -32602,
    );
    await assert.rejects(
      () => skills.readDirectory("skill://immich-photo-search/nope"),
      (error) => error?.code === -32602,
    );
  } finally {
    await client.close();
  }
});

test("IMMICH_MCP_SKILLS=0 disables the extension", async () => {
  const client = await connect({ IMMICH_MCP_SKILLS: "0" });
  try {
    const capabilities = client.getServerCapabilities();
    assert.equal(capabilities?.extensions?.["io.modelcontextprotocol/skills"], undefined);
    const instructions = client.getInstructions() ?? "";
    assert.doesNotMatch(instructions, /skills\/list/);
    assert.match(instructions, /photos\/<assetId>/);
    assert.equal(new SkillsClient(client).supported, false);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 277);
  } finally {
    await client.close();
  }
});

test("IMMICH_MCP_SKILLS_DIR serves a custom skills folder", async () => {
  const customDir = await mkdtemp(join(tmpdir(), "immich-mcp-custom-skills-"));
  await mkdir(join(customDir, "custom-skill"), { recursive: true });
  await writeFile(
    join(customDir, "custom-skill", "SKILL.md"),
    [
      "---",
      "name: custom-skill",
      "description: A custom skill served from IMMICH_MCP_SKILLS_DIR.",
      "---",
      "",
      "# Custom skill",
      "",
      "Do the custom thing.",
      "",
    ].join("\n"),
  );

  const client = await connect({ IMMICH_MCP_SKILLS_DIR: customDir });
  try {
    const skills = new SkillsClient(client);
    const { skills: entries } = await skills.list();
    assert.deepEqual(entries.map((entry) => entry.frontmatter.name), ["custom-skill"]);
    const manifest = await skills.read(entries[0]);
    assert.equal(manifest.verified, true);
    assert.match(manifest.body, /Do the custom thing\./);
  } finally {
    await client.close();
    await rm(customDir, { recursive: true, force: true });
  }
});
