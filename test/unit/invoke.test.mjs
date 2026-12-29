import assert from "node:assert/strict";
import test from "node:test";
import { buildSdkArgs, formatError, mimeTypeForFile, truncate } from "../../dist/invoke.js";

function makeTool({ params = [], body, binaryFields = [], bodyInputKeys = [] } = {}) {
  return {
    operation: { operationId: "testOp", params, body },
    inputSchema: {},
    binaryFields,
    paramInputKeys: params.map((param) => param.name),
    bodyInputKeys,
  };
}

test("buildSdkArgs maps parameters and flattened body fields, dropping control args", async () => {
  const tool = makeTool({
    params: [{ name: "id", sdkName: "id", in: "path", required: true, schema: { type: "string" } }],
    body: {
      sdkName: "createAlbumDto",
      schema: {},
      required: true,
      contentType: "application/json",
      multipart: false,
      flattened: true,
      properties: { albumName: { type: "string" }, description: { type: "string" } },
      requiredProperties: ["albumName"],
      hasBinary: false,
    },
    bodyInputKeys: ["albumName", "description"],
  });

  const sdkArgs = await buildSdkArgs(tool, {
    id: "album-1",
    albumName: "Holidays",
    confirm: true,
    dryRun: false,
    ignored: "value",
  });

  assert.deepEqual(sdkArgs, { id: "album-1", createAlbumDto: { albumName: "Holidays" } });
  assert.equal("confirm" in sdkArgs, false);
  assert.equal("dryRun" in sdkArgs, false);
});

test("buildSdkArgs rejects a missing required body", async () => {
  const tool = makeTool({
    body: {
      sdkName: "createAlbumDto",
      schema: {},
      required: true,
      contentType: "application/json",
      multipart: false,
      flattened: true,
      properties: { albumName: { type: "string" } },
      requiredProperties: ["albumName"],
      hasBinary: false,
    },
    bodyInputKeys: ["albumName"],
  });
  await assert.rejects(() => buildSdkArgs(tool, {}), /Missing required request body/);
});

test("buildSdkArgs supports nested bodies and optional bodies", async () => {
  const nested = makeTool({
    body: {
      sdkName: "sharedLinkCreateDto",
      schema: {},
      required: true,
      contentType: "application/json",
      multipart: false,
      flattened: false,
      hasBinary: false,
    },
    bodyInputKeys: ["body"],
  });
  assert.deepEqual(await buildSdkArgs(nested, { body: { type: "ALBUM" } }), {
    sharedLinkCreateDto: { type: "ALBUM" },
  });

  const optional = makeTool({
    body: {
      sdkName: "dto",
      schema: {},
      required: false,
      contentType: "application/json",
      multipart: false,
      flattened: false,
      hasBinary: false,
    },
    bodyInputKeys: ["body"],
  });
  assert.deepEqual(await buildSdkArgs(optional, {}), {});
});

test("truncate keeps short text and labels long text", () => {
  assert.equal(truncate("abc", 5), "abc");
  const out = truncate("abcdefghij", 4);
  assert.match(out, /^abcd/);
  assert.match(out, /\[truncated: 6 more characters of 10 total\]/);
});

test("mimeTypeForFile maps known extensions and falls back to octet-stream", () => {
  assert.equal(mimeTypeForFile("photo.JPG"), "image/jpeg");
  assert.equal(mimeTypeForFile("clip.mp4"), "video/mp4");
  assert.equal(mimeTypeForFile("unknown.bin"), "application/octet-stream");
});

test("formatError formats plain errors", () => {
  assert.equal(formatError(new Error("boom"), "op"), "Error while calling op: boom");
  assert.equal(formatError("weird", "op"), "Error while calling op: weird");
});
