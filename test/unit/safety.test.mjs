import assert from "node:assert/strict";
import test from "node:test";
import {
  DRY_RUN_PREVIEWS,
  describeOperationSafety,
  dryRunPreview,
  dryRunSupported,
  isDestructiveOperation,
  needsConfirm,
} from "../../dist/safety.js";

test("isDestructiveOperation flags DELETE and empty* operations", () => {
  assert.equal(isDestructiveOperation({ method: "DELETE", operationId: "deleteAlbum" }), true);
  assert.equal(isDestructiveOperation({ method: "POST", operationId: "emptyTrash" }), true);
  assert.equal(isDestructiveOperation({ method: "DELETE", operationId: "emptyQueue" }), true);
  assert.equal(isDestructiveOperation({ method: "POST", operationId: "createAlbum" }), false);
  assert.equal(isDestructiveOperation({ method: "GET", operationId: "getAllAlbums" }), false);
});

test("needsConfirm respects none / destructive / all modes", () => {
  const destructive = { method: "DELETE", operationId: "deleteAssets", mutation: true };
  const mutation = { method: "POST", operationId: "createAlbum", mutation: true };
  const read = { method: "GET", operationId: "getAllAlbums", mutation: false };

  assert.equal(needsConfirm(destructive, "none"), false);
  assert.equal(needsConfirm(destructive, "destructive"), true);
  assert.equal(needsConfirm(mutation, "destructive"), false);
  assert.equal(needsConfirm(mutation, "all"), true);
  assert.equal(needsConfirm(read, "all"), false);
});

test("dryRun is limited to the curated allowlist", () => {
  for (const id of ["deleteAssets", "deleteAlbum", "removeAssetFromAlbum", "deleteTag"]) {
    assert.equal(dryRunSupported(id), true, `${id} should support dryRun`);
    assert.ok(Object.hasOwn(DRY_RUN_PREVIEWS, id));
  }
  assert.equal(dryRunSupported("createAlbum"), false);
  assert.equal(dryRunPreview("createAlbum", {}), undefined);
});

test("dryRunPreview describes the affected assets without mutating", () => {
  const preview = dryRunPreview("deleteAssets", { ids: ["a", "b"], force: true });
  assert.match(preview, /Dry run/);
  assert.match(preview, /2 assets/);
  assert.match(preview, /a, b/);
  assert.match(preview, /force: true/);

  const album = dryRunPreview("deleteAlbum", { id: "album-1" });
  assert.match(album, /album-1/);
  assert.match(album, /not deleted/);

  const remove = dryRunPreview("removeAssetFromAlbum", { id: "album-1", ids: ["a"] });
  assert.match(remove, /1 asset/);
  assert.match(remove, /album-1/);

  const tag = dryRunPreview("deleteTag", { id: "tag-1" });
  assert.match(tag, /tag-1/);
});

test("confirm and dryRun arguments are accepted by describeOperationSafety", () => {
  const info = describeOperationSafety(
    { operationId: "deleteAssets", method: "DELETE", mutation: true },
    "destructive",
  );
  assert.deepEqual(info, { destructive: true, requiresConfirm: true, supportsDryRun: true });
});
