import type { ConfirmMode } from "./config.js";
import type { OperationManifest } from "./types.js";

/**
 * Operations that can destroy data but are not HTTP DELETE requests.
 * Everything else destructive is a DELETE.
 */
const DESTRUCTIVE_EXTRA_OPERATION_IDS = new Set(["emptyQueue", "emptyTrash"]);

export interface SafetyOperation {
  operationId: string;
  method: string;
  mutation: boolean;
}

/** True when running the operation can destroy or remove user data. */
export function isDestructiveOperation(operation: Pick<SafetyOperation, "method" | "operationId">): boolean {
  return operation.method.toUpperCase() === "DELETE" || DESTRUCTIVE_EXTRA_OPERATION_IDS.has(operation.operationId);
}

/** True when the operation must be called with `confirm: true` under the given mode. */
export function needsConfirm(operation: Pick<SafetyOperation, "method" | "operationId" | "mutation">, mode: ConfirmMode): boolean {
  if (mode === "none") return false;
  if (mode === "all") return operation.mutation;
  return isDestructiveOperation(operation);
}

function listValue(value: unknown): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return "(none)";
    return value.map((item) => String(item)).join(", ");
  }
  return value === undefined || value === null ? "(none)" : String(value);
}

function countValue(value: unknown): number | undefined {
  return Array.isArray(value) ? value.length : undefined;
}

export type DryRunPreview = (args: Record<string, unknown>) => string;

/**
 * Narrow, hand-curated set of operations that support `dryRun: true`.
 * A generic dry-run is not feasible for the auto-generated API, so only
 * operations whose effect can be described from their arguments are listed.
 */
export const DRY_RUN_PREVIEWS: Record<string, DryRunPreview> = {
  deleteAssets: (args) => {
    const ids = listValue(args.ids);
    const count = countValue(args.ids);
    const noun = count === 1 ? "asset" : "assets";
    const force = args.force === true ? " (force: true — bypasses the trash)" : "";
    return [
      "Dry run — no changes were made.",
      `immich_delete_assets would delete ${count ?? "the requested"} ${noun}${force}: ${ids}.`,
      "Re-run with confirm: true and without dryRun to execute.",
    ].join(" ");
  },
  deleteAlbum: (args) => {
    return [
      "Dry run — no changes were made.",
      `immich_delete_album would delete album ${listValue(args.id)}.`,
      "Assets in the album are not deleted from the library.",
      "Re-run with confirm: true and without dryRun to execute.",
    ].join(" ");
  },
  removeAssetFromAlbum: (args) => {
    const count = countValue(args.ids);
    const noun = count === 1 ? "asset" : "assets";
    return [
      "Dry run — no changes were made.",
      `immich_remove_asset_from_album would remove ${count ?? "the requested"} ${noun} from album ${listValue(args.id)}: ${listValue(args.ids)}.`,
      "The assets themselves are not deleted.",
      "Re-run with confirm: true and without dryRun to execute.",
    ].join(" ");
  },
  deleteTag: (args) => {
    return [
      "Dry run — no changes were made.",
      `immich_delete_tag would delete tag ${listValue(args.id)}.`,
      "Re-run with confirm: true and without dryRun to execute.",
    ].join(" ");
  },
};

/** True when the operation supports a `dryRun: true` preview. */
export function dryRunSupported(operationId: string): boolean {
  return Object.hasOwn(DRY_RUN_PREVIEWS, operationId);
}

/** Returns the dry-run preview text, or undefined when the operation is not supported. */
export function dryRunPreview(operationId: string, args: Record<string, unknown>): string | undefined {
  const preview = DRY_RUN_PREVIEWS[operationId];
  return preview ? preview(args) : undefined;
}

/** Helper used by annotations/description builders. */
export function describeOperationSafety(
  operation: Pick<OperationManifest, "operationId" | "method" | "mutation">,
  mode: ConfirmMode,
): { destructive: boolean; requiresConfirm: boolean; supportsDryRun: boolean } {
  return {
    destructive: isDestructiveOperation(operation),
    requiresConfirm: needsConfirm(operation, mode),
    supportsDryRun: dryRunSupported(operation.operationId),
  };
}
