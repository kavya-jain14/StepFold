import type { Artifact, ArtifactDraft, ArtifactStore } from "./artifacts";
import { checkCancelled, WorkflowError } from "./errors";
import type { ToolRegistry } from "./registry";
import { planWorkflow } from "./workflow";

export type ExecutionEvent =
  | { readonly type: "step-start" | "step-progress" | "step-complete"; readonly stepId: string; readonly index: number; readonly totalSteps: number; readonly progress: number }
  | { readonly type: "completed"; readonly outputs: readonly Artifact[] }
  | { readonly type: "failed" | "cancelled"; readonly error: WorkflowError };

export interface ExecutionRequest {
  readonly workflow: unknown;
  readonly inputIds: readonly string[];
  readonly signal?: AbortSignal;
  readonly onEvent?: (event: ExecutionEvent) => void;
}

export interface ExecutionResult {
  /** Caller owns these IDs on success and must release them when no longer needed. */
  readonly outputs: readonly Artifact[];
}

/** Executes ordered collection-to-collection transforms. No UI or browser worker dependencies. */
export class WorkflowEngine {
  constructor(private readonly registry: ToolRegistry, private readonly store: ArtifactStore) {}

  async execute(request: ExecutionRequest): Promise<ExecutionResult> {
    const signal = request.signal ?? new AbortController().signal;
    const owned = new Set<string>();
    let stepId: string | undefined;
    const emit = (event: ExecutionEvent) => {
      // Observers cannot affect engine integrity, even if UI callbacks fail.
      try { request.onEvent?.(event); } catch { /* observer failure is isolated */ }
    };
    try {
      checkCancelled(signal);
      if (!request.inputIds.length) throw new WorkflowError("INVALID_ARTIFACT", "Select at least one input file.");
      if (new Set(request.inputIds).size !== request.inputIds.length) throw new WorkflowError("INVALID_ARTIFACT", "Duplicate input artifact ID.");
      let current = request.inputIds.map((id) => this.store.get(id));
      const plan = planWorkflow(request.workflow, this.registry, current.map(({ kind }) => kind));
      for (const [index, step] of plan.entries()) {
        stepId = step.id;
        checkCancelled(signal);
        const allowed = new Set(current.map(({ id }) => id));
        const inputKinds = new Set(current.map(({ kind }) => kind));
        const { accepts, produces, name } = step.tool.metadata;
        if (accepts !== "*" && current.some(({ kind }) => !accepts.includes(kind))) {
          throw new WorkflowError("INCOMPATIBLE_INPUT", `${name} cannot accept these artifacts.`);
        }
        emit({ type: "step-start", stepId, index, totalSteps: plan.length, progress: 0 });
        let lastProgress = 0;
        let active = true;
        let drafts: readonly ArtifactDraft[];
        try {
          checkCancelled(signal);
          drafts = await step.tool.execute(Object.freeze([...current]), {
            signal,
            read: (id) => {
              checkCancelled(signal);
              if (!active || !allowed.has(id)) throw new WorkflowError("MISSING_ARTIFACT", "Tool may only read its current step inputs.");
              return this.store.read(id);
            },
            reportProgress: (fraction) => {
              if (!active || signal.aborted || !Number.isFinite(fraction) || fraction < lastProgress || fraction > 1) return;
              lastProgress = fraction;
              emit({ type: "step-progress", stepId: step.id, index, totalSteps: plan.length, progress: fraction });
            },
          });
        } finally {
          active = false;
        }
        checkCancelled(signal);
        if (!Array.isArray(drafts) || drafts.length === 0) {
          throw new WorkflowError("INVALID_OUTPUT", `${name} did not return output artifacts.`);
        }
        const outputs = this.store.addMany(drafts);
        for (const { id } of outputs) owned.add(id);
        if (outputs.some(({ kind }) => produces === "preserve" ? !inputKinds.has(kind) : !produces.includes(kind))) {
          throw new WorkflowError("INVALID_OUTPUT", `${name} returned an undeclared artifact type.`);
        }
        // Release only run-generated intermediates. Input artifacts belong to the caller.
        const obsolete = current.filter(({ id }) => owned.has(id)).map(({ id }) => id);
        this.store.deleteMany(obsolete);
        for (const id of obsolete) owned.delete(id);
        current = [...outputs];
        checkCancelled(signal);
        emit({ type: "step-complete", stepId, index, totalSteps: plan.length, progress: 1 });
      }
      checkCancelled(signal);
      const outputs = Object.freeze(current);
      emit({ type: "completed", outputs });
      checkCancelled(signal);
      return { outputs };
    } catch (cause) {
      this.store.deleteMany([...owned]);
      const code = signal.aborted ? "CANCELLED" : cause instanceof WorkflowError ? cause.code : "TOOL_FAILED";
      const message = code === "CANCELLED" ? "Workflow was cancelled." :
        cause instanceof Error ? cause.message : "Tool execution failed.";
      const error = new WorkflowError(code, message, cause instanceof WorkflowError ? cause.stepId ?? stepId : stepId, { cause });
      emit({ type: code === "CANCELLED" ? "cancelled" : "failed", error });
      throw error;
    }
  }
}
