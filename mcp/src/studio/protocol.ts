/**
 * Shared pure-erasable TypeScript protocol contracts between Forma Studio
 * (`mcp/src/studio/server.ts`) and the Browser Hub (`apps/browser/`).
 *
 * Pure erasable TypeScript only: no `enum`, `namespace`, or parameter properties,
 * and zero React / Vite / DOM imports.
 */

export const AI_PROVIDERS = [
  "local-deterministic",
  "gemini",
  "openai",
  "anthropic",
  "openrouter",
  "ollama",
  "custom-openai",
] as const;

export type AiProviderId = (typeof AI_PROVIDERS)[number];

export type MutationOrigin = "human" | "director" | "link-sync" | "desktop";

export interface RevisionEnvelope {
  readonly revision: string;
  readonly updatedAtIso: string;
  readonly undoDepth: number;
  readonly redoDepth: number;
}

export type ApiErrorCode =
  | "REVISION_CONFLICT"
  | "LOCKED_BY_HUMAN"
  | "LOCKED_RANGE"
  | "MERGE_CONFLICT"
  | "LINK_INTEGRITY_ERROR"
  | "LLM_AUTH_ERROR"
  | "LLM_RATE_LIMIT"
  | "LLM_TIMEOUT"
  | "SANDBOX_EXECUTION_ERROR"
  | "INVALID_SESSION_TOKEN";

export interface ApiErrorPayload {
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly recoverable: boolean;
  readonly latestRevision?: string;
  readonly impactedLinks?: readonly string[];
}

/**
 * BYOK API key MUST travel in HTTP header `X-Forma-Api-Key`, never in this body.
 * Session token MUST travel in HTTP header `X-Forma-Session`.
 */
export interface DirectorRequest {
  readonly expectedRevision?: string;
  readonly prompt: string;
  readonly provider: AiProviderId;
  readonly model?: string;
  readonly baseUrl?: string;
  readonly mode?: "create" | "surgical";
  readonly comboId?: string;
  readonly contextRefs?: readonly string[];
  readonly selectedSlideId?: string;
  readonly activeSheetId?: string;
  readonly dryRun?: boolean;
}

export type RepairErrorKind =
  | "SYNTAX_ERROR"
  | "TYPESCRIPT_SYNTAX_IN_JS"
  | "CONTRACT_VIOLATION"
  | "LOCK_VIOLATION"
  | "SANDBOX_TIMEOUT_OR_OOM"
  | "SCHEMA_VALIDATION_ERROR";

export interface DirectorResponse extends RevisionEnvelope {
  readonly status: "applied" | "repaired_and_applied" | "preview" | "failed";
  readonly providerUsed: AiProviderId;
  readonly attempts: 1 | 2;
  readonly script: string;
  readonly diffSummary: readonly string[];
  readonly linksImpacted: readonly string[];
  readonly repairDiagnostic?: {
    readonly firstErrorKind: RepairErrorKind;
    readonly firstErrorMessage: string;
  };
  readonly metrics: {
    readonly llmMs: number;
    readonly sandboxMs: number;
    readonly inputTokens?: number;
    readonly outputTokens?: number;
  };
  readonly error?: ApiErrorPayload;
}

export type SlotEditability = "direct" | "flowSpec-node" | "readonly";

export interface EditableSlotMeta {
  readonly slotPath: string;
  readonly blockId?: string;
  readonly flowNodeId?: string;
  readonly rawTemplate: string;
  readonly resolvedText: string;
  readonly hasLinks: boolean;
  readonly linkKeys: readonly string[];
  readonly editability: SlotEditability;
  readonly lockedByHuman: boolean;
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
}

export type SlidePatchOp =
  | {
      readonly kind: "patch-slot";
      readonly slotPath: string;
      readonly rawTemplate: string;
      readonly autoLockSlot?: boolean;
    }
  | {
      readonly kind: "patch-flow-node";
      readonly blockId?: string;
      readonly flowNodeId: string;
      readonly label: string;
      readonly sublabel?: string;
    }
  | {
      readonly kind: "set-notes";
      readonly notes: string;
    }
  | {
      readonly kind: "set-lock";
      readonly lockedByHuman: boolean;
      readonly lockedSlots?: readonly string[];
    };

export interface PatchSlideRequest {
  readonly expectedRevision?: string;
  readonly origin: MutationOrigin;
  readonly ops: readonly SlidePatchOp[];
}

export type CellEvalStatus = "ok" | "error" | "cached" | "cycle";

export interface RenderedSheetCell {
  readonly row: number;
  readonly col: number;
  readonly a1: string;
  readonly rawInput: string;
  readonly displayValue: string;
  readonly numericValue?: number;
  readonly evalStatus: CellEvalStatus;
  readonly errorCode?: string;
  readonly colSpan?: number;
  readonly rowSpan?: number;
  readonly mergedSkip?: boolean;
  readonly mergeAnchor?: { readonly row: number; readonly col: number };
  readonly dataBarPct?: number;
  readonly dataBarColor?: string;
  readonly monospace?: boolean;
  readonly locked?: boolean;
  readonly semanticRef?: string;
  readonly publishedLinkKeys?: readonly string[];
}

export type SheetMutationOp =
  | { readonly kind: "set-cell"; readonly tabId: string; readonly row: number; readonly col: number; readonly rawInput: string }
  | { readonly kind: "insert-rows"; readonly tabId: string; readonly atRow: number; readonly count: number }
  | { readonly kind: "delete-rows"; readonly tabId: string; readonly atRow: number; readonly count: number }
  | { readonly kind: "insert-cols"; readonly tabId: string; readonly atCol: number; readonly count: number }
  | { readonly kind: "delete-cols"; readonly tabId: string; readonly atCol: number; readonly count: number }
  | { readonly kind: "add-tab"; readonly name: string; readonly preset?: "swiss-editorial-sheet" | "ib-navy-model" }
  | { readonly kind: "rename-tab"; readonly tabId: string; readonly newName: string }
  | { readonly kind: "delete-tab"; readonly tabId: string };

export interface MutateSheetRequest {
  readonly expectedRevision?: string;
  readonly op: SheetMutationOp;
  readonly dryRun?: boolean;
  readonly force?: boolean;
}

export interface DesktopStatusResponse {
  readonly platform: "win32" | "darwin" | "linux";
  readonly slidesBinaryAvailable: boolean;
  readonly sheetsBinaryAvailable: boolean;
  readonly activeExternalSession?: {
    readonly app: "slides" | "sheets";
    readonly pid: number;
    readonly startedAtIso: string;
    readonly mode: "watch-readonly" | "exclusive-lock";
  };
}

export interface DesktopOpenRequest {
  readonly app: "slides" | "sheets";
  readonly targetId?: string;
  readonly browserModeDuringSession: "watch-readonly";
}
