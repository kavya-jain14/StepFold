import { createStore, type StoreApi } from "zustand/vanilla";
import {
  assertWorkflowJson, MAX_STEPS, MemoryArtifactStore, planWorkflow, validateWorkflow, WORKFLOW_VERSION,
  WorkflowEngine, WorkflowError, type Artifact, type ArtifactDraft, type ArtifactStore, type ErrorCode,
  type ExecutionEvent, type ExecutionResult, type JsonValue, type ToolRegistry, type WorkflowDefinition, type WorkflowStep,
} from "../../core";

export interface WorkflowIssue {
  readonly code: ErrorCode;
  readonly message: string;
  readonly stepId?: string;
}
export type ExecutionPhase = "idle" | "running" | "cancelling" | "completed" | "failed" | "cancelled";
export interface StepExecution {
  readonly stepId: string;
  readonly phase: "pending" | "running" | "completed" | "failed" | "cancelled";
  readonly progress: number;
}
export interface WorkflowExecution {
  readonly phase: ExecutionPhase;
  readonly progress: number;
  readonly steps: readonly StepExecution[];
  readonly issue: WorkflowIssue | null;
}
export interface WorkflowSnapshot {
  readonly workflow: Readonly<{ version: typeof WORKFLOW_VERSION; name: string; steps: readonly Readonly<WorkflowStep>[] }>;
  readonly inputs: readonly Artifact[];
  readonly outputs: readonly Artifact[];
  readonly validation: WorkflowIssue | null;
  readonly execution: WorkflowExecution;
}
export interface WorkflowSession {
  /** Read-only Zustand API. All mutations go through the commands below. */
  readonly store: Pick<StoreApi<WorkflowSnapshot>, "getState" | "getInitialState" | "subscribe">;
  readonly registry: ToolRegistry;
  setName(name: string): void;
  addStep(toolId: string, config?: JsonValue): string;
  setStepConfig(stepId: string, config: JsonValue): void;
  removeStep(stepId: string): void;
  moveStep(stepId: string, targetId: string): void;
  loadWorkflow(value: unknown): void;
  getWorkflow(): WorkflowDefinition;
  addInputs(drafts: readonly ArtifactDraft[]): readonly Artifact[];
  removeInput(id: string): void;
  clearInputs(): void;
  clearOutputs(): void;
  run(): Promise<ExecutionResult>;
  cancel(): void;
  getArtifactBlob(id: string): Blob;
  /** URLs remain outside Zustand. Automatically revoked when artifacts are invalidated. */
  getArtifactUrl(id: string): string;
  releaseArtifactUrl(id: string): void;
  /** Abort, revoke URLs and release session-owned artifacts. Reusable after reset. */
  reset(): void;
}
export interface WorkflowSessionOptions {
  readonly registry: ToolRegistry;
  readonly artifacts?: ArtifactStore;
  readonly initialWorkflow?: unknown;
}

function issue(cause: unknown): WorkflowIssue {
  if (cause instanceof WorkflowError) {
    return { code: cause.code, message: cause.message, ...(cause.stepId ? { stepId: cause.stepId } : {}) };
  }
  return { code: "TOOL_FAILED", message: cause instanceof Error ? cause.message : "Unexpected workflow error." };
}
function asError(value: WorkflowIssue): WorkflowError {
  return new WorkflowError(value.code, value.message, value.stepId);
}
function idle(steps: readonly Readonly<WorkflowStep>[]): WorkflowExecution {
  return { phase: "idle", progress: 0, issue: null, steps: steps.map(({ id }) => ({ stepId: id, phase: "pending", progress: 0 })) };
}
function blankWorkflow(): WorkflowDefinition {
  return { version: WORKFLOW_VERSION, name: "Untitled workflow", steps: [] };
}

/** Drafts may contain invalid schema values while being edited, but only bounded JSON. */
function cloneConfig(config: JsonValue): JsonValue {
  assertWorkflowJson(config);
  return structuredClone(config);
}
/** Freeze the exposed draft so view code cannot bypass commands via nested mutation. */
function freezeJson<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeJson(child);
    Object.freeze(value);
  }
  return value;
}

export function createWorkflowSession({ registry, artifacts = new MemoryArtifactStore(), initialWorkflow }: WorkflowSessionOptions): WorkflowSession {
  const engine = new WorkflowEngine(registry, artifacts);
  const urls = new Map<string, string>();
  let activeRun: { readonly controller: AbortController } | null = null;

  function validate(workflow: WorkflowSnapshot["workflow"], inputs: readonly Artifact[]): WorkflowIssue | null {
    try {
      validateWorkflow(workflow, registry);
      if (!workflow.steps.length) return { code: "INVALID_WORKFLOW", message: "Add at least one operation before executing." };
      // Even before upload, incompatible downstream steps can be identified from tool declarations.
      planWorkflow(workflow, registry, inputs.map(({ kind }) => kind));
      if (!inputs.length) return { code: "INVALID_ARTIFACT", message: "Select at least one input file." };
      return null;
    } catch (cause) { return issue(cause); }
  }

  const initial = freezeJson(initialWorkflow === undefined ? blankWorkflow() : validateWorkflow(initialWorkflow, registry));
  const store = createStore<WorkflowSnapshot>(() => ({
    workflow: initial, inputs: [], outputs: [], validation: validate(initial, []), execution: idle(initial.steps),
  }));
  function ensureIdle() {
    if (activeRun) throw new WorkflowError("WORKFLOW_BUSY", "Wait for the current execution or cancel it first.");
  }
  function releaseArtifactUrl(id: string) {
    const url = urls.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      urls.delete(id);
    }
  }
  function release(ids: readonly string[]) {
    for (const id of ids) releaseArtifactUrl(id);
    artifacts.deleteMany(ids);
  }
  function invalidate(workflow: WorkflowSnapshot["workflow"], inputs: readonly Artifact[]) {
    assertWorkflowJson(workflow);
    const next = freezeJson(workflow);
    release(store.getState().outputs.map(({ id }) => id));
    store.setState({
      workflow: next, inputs: Object.freeze([...inputs]), outputs: [],
      validation: validate(next, inputs), execution: idle(next.steps),
    });
  }
  function changeWorkflow(workflow: WorkflowSnapshot["workflow"]) {
    invalidate(workflow, store.getState().inputs);
  }
  function findStep(stepId: string) {
    const step = store.getState().workflow.steps.find(({ id }) => id === stepId);
    if (!step) throw new WorkflowError("INVALID_WORKFLOW", "Operation no longer exists.", stepId);
    return step;
  }
  function ensureOwned(id: string) {
    const { inputs, outputs } = store.getState();
    if (![...inputs, ...outputs].some((artifact) => artifact.id === id)) {
      throw new WorkflowError("MISSING_ARTIFACT", "Artifact does not belong to this session.");
    }
  }
  function updateExecution(run: NonNullable<typeof activeRun>, event: ExecutionEvent) {
    if (activeRun !== run || run.controller.signal.aborted) return;
    if (event.type !== "step-start" && event.type !== "step-progress" && event.type !== "step-complete") return;
    const current = store.getState().execution;
    store.setState({
      execution: {
        ...current,
        progress: (event.index + event.progress) / event.totalSteps,
        steps: current.steps.map((step) => step.stepId === event.stepId
          ? { stepId: step.stepId, phase: event.type === "step-complete" ? "completed" : "running", progress: event.progress }
          : step),
      },
    });
  }

  const session: WorkflowSession = {
    store, registry,
    setName(name) {
      ensureIdle();
      changeWorkflow({ ...store.getState().workflow, name });
    },
    addStep(toolId, config) {
      ensureIdle();
      const workflow = store.getState().workflow;
      if (workflow.steps.length >= MAX_STEPS) throw new WorkflowError("RESOURCE_LIMIT", `A workflow supports at most ${MAX_STEPS} operations.`);
      const tool = registry.get(toolId);
      const id = crypto.randomUUID();
      const step: WorkflowStep = { id, toolId, config: cloneConfig(config === undefined ? tool.createDefaultConfig() : config) };
      changeWorkflow({ ...workflow, steps: [...workflow.steps, step] });
      return id;
    },
    setStepConfig(stepId, config) {
      ensureIdle();
      findStep(stepId);
      const workflow = store.getState().workflow;
      const next = cloneConfig(config);
      changeWorkflow({ ...workflow, steps: workflow.steps.map((step) => step.id === stepId ? { ...step, config: next } : step) });
    },
    removeStep(stepId) {
      ensureIdle();
      findStep(stepId);
      const workflow = store.getState().workflow;
      changeWorkflow({ ...workflow, steps: workflow.steps.filter(({ id }) => id !== stepId) });
    },
    moveStep(stepId, targetId) {
      ensureIdle();
      const workflow = store.getState().workflow;
      const from = workflow.steps.findIndex(({ id }) => id === stepId);
      const to = workflow.steps.findIndex(({ id }) => id === targetId);
      if (from < 0 || to < 0) throw new WorkflowError("INVALID_WORKFLOW", "Operation no longer exists.");
      if (from === to) return;
      const steps = [...workflow.steps];
      const [moved] = steps.splice(from, 1);
      steps.splice(to, 0, moved!);
      changeWorkflow({ ...workflow, steps });
    },
    loadWorkflow(value) {
      ensureIdle();
      changeWorkflow(validateWorkflow(value, registry));
    },
    getWorkflow() {
      return validateWorkflow(store.getState().workflow, registry);
    },
    addInputs(drafts) {
      ensureIdle();
      if (!drafts.length) return [];
      const current = store.getState();
      const added = artifacts.addMany(drafts);
      invalidate(current.workflow, [...current.inputs, ...added]);
      return added;
    },
    removeInput(id) {
      ensureIdle();
      const { workflow, inputs } = store.getState();
      if (!inputs.some((artifact) => artifact.id === id)) throw new WorkflowError("MISSING_ARTIFACT", "Input no longer exists.");
      release([id]);
      invalidate(workflow, inputs.filter((artifact) => artifact.id !== id));
    },
    clearInputs() {
      ensureIdle();
      const { workflow, inputs } = store.getState();
      release(inputs.map(({ id }) => id));
      invalidate(workflow, []);
    },
    clearOutputs() {
      ensureIdle();
      const { workflow, inputs } = store.getState();
      invalidate(workflow, inputs);
    },
    async run() {
      ensureIdle();
      const { workflow, inputs, validation, outputs } = store.getState();
      if (validation) throw asError(validation);
      release(outputs.map(({ id }) => id));
      const run = { controller: new AbortController() };
      activeRun = run;
      store.setState({ outputs: [], execution: { ...idle(workflow.steps), phase: "running" } });
      try {
        const result = await engine.execute({
          workflow, inputIds: inputs.map(({ id }) => id), signal: run.controller.signal,
          onEvent: (event) => updateExecution(run, event),
        });
        if (activeRun !== run || run.controller.signal.aborted) {
          release(result.outputs.map(({ id }) => id));
          throw new WorkflowError("CANCELLED", "Workflow was cancelled.");
        }
        store.setState({
          outputs: Object.freeze([...result.outputs]),
          execution: { ...store.getState().execution, phase: "completed", progress: 1, issue: null },
        });
        return result;
      } catch (cause) {
        const failure = issue(cause);
        if (activeRun === run) {
          const cancelled = failure.code === "CANCELLED";
          const execution = store.getState().execution;
          store.setState({
            outputs: [], execution: {
              ...execution, phase: cancelled ? "cancelled" : "failed", issue: failure,
              steps: execution.steps.map((step) => step.phase === "running" || step.stepId === failure.stepId
                ? { ...step, phase: cancelled ? "cancelled" : "failed" }
                : step),
            },
          });
        }
        throw asError(failure);
      } finally {
        if (activeRun === run) activeRun = null;
      }
    },
    cancel() {
      const run = activeRun;
      if (!run || run.controller.signal.aborted) return;
      store.setState({ execution: { ...store.getState().execution, phase: "cancelling" } });
      run.controller.abort();
    },
    getArtifactBlob(id) {
      ensureOwned(id);
      return artifacts.read(id);
    },
    getArtifactUrl(id) {
      ensureOwned(id);
      const existing = urls.get(id);
      if (existing) return existing;
      const url = URL.createObjectURL(artifacts.read(id));
      urls.set(id, url);
      return url;
    },
    releaseArtifactUrl,
    reset() {
      const run = activeRun;
      activeRun = null;
      run?.controller.abort();
      const { inputs, outputs } = store.getState();
      release([...inputs, ...outputs].map(({ id }) => id));
      for (const id of urls.keys()) releaseArtifactUrl(id);
      const workflow = freezeJson(blankWorkflow());
      store.setState({ workflow, inputs: [], outputs: [], validation: validate(workflow, []), execution: idle(workflow.steps) });
    },
  };
  return session;
}
