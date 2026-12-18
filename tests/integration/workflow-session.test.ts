import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createToolRegistry, MemoryArtifactStore, WorkflowError, type ToolContext } from "../../src/core";
import { createWorkflowSession } from "../../src/features/workflow/session";
import { createBrowserToolRegistry } from "../../src/tools/registry";

function fixtures() {
  const registry = createToolRegistry();
  registry.register({
    id: "append", name: "Append", description: "Test fixture that appends text bytes",
    accepts: ["file"], produces: "preserve", schema: z.strictObject({ suffix: z.string().min(1) }),
    defaultConfig: { suffix: "!" },
    async execute(inputs, config, context) {
      const outputs = [];
      for (const [index, input] of inputs.entries()) {
        outputs.push({ name: input.name, blob: new Blob([await context.read(input.id).text(), config.suffix], { type: "text/plain" }) });
        context.reportProgress((index + 1) / inputs.length);
      }
      return outputs;
    },
  });
  const artifacts = new MemoryArtifactStore();
  return { registry, artifacts, session: createWorkflowSession({ registry, artifacts }) };
}
const text = (name: string, data: string) => ({ name, blob: new Blob([data], { type: "text/plain" }) });

describe("workflow session editor", () => {
  it("provides registry defaults, stable unique step IDs, draft edits, removal and reordering", () => {
    const session = createWorkflowSession({ registry: createBrowserToolRegistry() });
    expect(session.store.getState().validation).toMatchObject({ code: "INVALID_WORKFLOW" });
    const first = session.addStep("image-resize");
    const second = session.addStep("image-convert");
    const third = session.addStep("image-resize");
    expect(new Set([first, second, third]).size).toBe(3);
    expect(session.store.getState().workflow.steps[0]?.config).toMatchObject({ maxWidth: 800, maxHeight: 800 });
    session.setStepConfig(first, { maxWidth: 60, maxHeight: 30 });
    expect(session.store.getState().workflow.steps[2]?.config).toMatchObject({ maxWidth: 800 });
    session.moveStep(third, first);
    expect(session.store.getState().workflow.steps.map(({ id }) => id)).toEqual([third, first, second]);
    session.removeStep(first);
    expect(session.store.getState().workflow.steps.map(({ id }) => id)).toEqual([third, second]);
    expect(session.store.getState().validation).toMatchObject({ code: "INVALID_ARTIFACT" });
  });

  it("blocks malformed draft configuration and names without losing the draft", () => {
    const { session } = fixtures();
    const id = session.addStep("append");
    session.addInputs([text("a.txt", "a")]);
    expect(session.store.getState().validation).toBeNull();
    session.setStepConfig(id, { suffix: null });
    expect(session.store.getState().workflow.steps[0]?.config).toEqual({ suffix: null });
    expect(session.store.getState().validation).toMatchObject({ code: "INVALID_CONFIG", stepId: id });
    session.setStepConfig(id, { suffix: "?" });
    session.setName("");
    expect(session.store.getState().validation).toMatchObject({ code: "INVALID_WORKFLOW" });
    session.setName("My workflow");
    expect(session.store.getState().validation).toBeNull();
  });

  it("reports incompatible order before any work, even before upload", async () => {
    const session = createWorkflowSession({ registry: createBrowserToolRegistry() });
    const zip = session.addStep("create-zip");
    const resize = session.addStep("image-resize");
    expect(session.store.getState().validation).toMatchObject({ code: "INCOMPATIBLE_INPUT", stepId: resize });
    await expect(session.run()).rejects.toMatchObject({ code: "INCOMPATIBLE_INPUT", stepId: resize });
    session.moveStep(resize, zip);
    expect(session.store.getState().validation).toMatchObject({ code: "INVALID_ARTIFACT" });
    session.addInputs([text("a.txt", "a")]);
    expect(session.store.getState().validation).toMatchObject({ code: "INCOMPATIBLE_INPUT", stepId: resize });
    session.removeStep(resize);
    expect(session.store.getState().validation).toBeNull();
  });

  it("keeps file data out of serializable state and workflow definitions", async () => {
    const { session, artifacts } = fixtures();
    session.addStep("append");
    const [input] = session.addInputs([text("secret.txt", "sensitive contents")]);
    const state = JSON.stringify(session.store.getState());
    expect(state).not.toContain("sensitive contents");
    expect(state).not.toContain('"blob"');
    expect(await session.getArtifactBlob(input!.id).text()).toBe("sensitive contents");
    const workflow = session.getWorkflow();
    expect(JSON.stringify(workflow)).not.toContain("secret.txt");
    expect(JSON.stringify(workflow)).not.toContain(input!.id);
    session.clearInputs();
    expect(artifacts.count).toBe(0);
  });

  it("preserves a valid draft and input collection if adding oversized inputs or loading invalid JSON fails", () => {
    const { registry } = fixtures();
    const artifacts = new MemoryArtifactStore({ maxArtifacts: 10, maxFileBytes: 4, maxTotalBytes: 12 });
    const session = createWorkflowSession({ registry, artifacts });
    session.addStep("append");
    session.addInputs([text("a.txt", "a")]);
    const before = session.store.getState();
    expect(() => session.addInputs([text("b.txt", "too-big")])).toThrow(expect.objectContaining({ code: "RESOURCE_LIMIT" }));
    expect(() => session.loadWorkflow({ version: 99, name: "invalid", steps: [] })).toThrow();
    expect(session.store.getState()).toEqual(before);
    expect(artifacts.count).toBe(1);
  });

  it("loads just the validated workflow and does not mutate its caller-owned config", () => {
    const { session } = fixtures();
    const id = session.addStep("append");
    const config = { suffix: "original" };
    session.setStepConfig(id, config);
    config.suffix = "mutated";
    expect(session.getWorkflow().steps[0]?.config).toEqual({ suffix: "original" });
    const copied = session.getWorkflow();
    session.loadWorkflow({ ...copied, name: "Reused workflow" });
    expect(session.getWorkflow().name).toBe("Reused workflow");
    expect(Object.isFrozen(session.store.getState().workflow.steps)).toBe(true);
  });

  it("executes from dynamic order, publishes progress, retains original inputs, and replaces old outputs on rerun", async () => {
    const { session, artifacts } = fixtures();
    const a = session.addStep("append", { suffix: "A" });
    const b = session.addStep("append", { suffix: "B" });
    const [input] = session.addInputs([text("a.txt", "x")]);
    session.moveStep(b, a);
    const progress: number[] = [];
    const unsubscribe = session.store.subscribe((state) => progress.push(state.execution.progress));
    const first = await session.run();
    const output = first.outputs[0]!;
    expect(await session.getArtifactBlob(output.id).text()).toBe("xBA");
    expect(await session.getArtifactBlob(input!.id).text()).toBe("x");
    expect(artifacts.count).toBe(2);
    expect(session.store.getState().execution).toMatchObject({ phase: "completed", progress: 1 });
    expect(session.store.getState().execution.steps.map(({ phase }) => phase)).toEqual(["completed", "completed"]);
    expect(progress.some((value) => value > 0 && value < 1)).toBe(true);
    await session.run();
    expect(() => session.getArtifactBlob(output.id)).toThrow(expect.objectContaining({ code: "MISSING_ARTIFACT" }));
    expect(artifacts.count).toBe(2);
    unsubscribe();
    session.reset();
    expect(artifacts.count).toBe(0);
  });

  it("revokes old output URLs and releases results whenever the definition changes", async () => {
    const { session, artifacts } = fixtures();
    const step = session.addStep("append");
    session.addInputs([text("a.txt", "a")]);
    const result = await session.run();
    const output = result.outputs[0]!;
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    try {
      const url = session.getArtifactUrl(output.id);
      expect(session.getArtifactUrl(output.id)).toBe(url);
      session.setStepConfig(step, { suffix: "?" });
      expect(revoke).toHaveBeenCalledWith(url);
      expect(session.store.getState().outputs).toEqual([]);
      expect(session.store.getState().execution.phase).toBe("idle");
      expect(artifacts.count).toBe(1);
    } finally {
      revoke.mockRestore();
      session.reset();
    }
  });
});

describe("workflow execution lifecycle", () => {
  it("prevents concurrent edits/runs, cancels active work, and permits a subsequent run", async () => {
    const { session, registry, artifacts } = fixtures();
    registry.register({
      id: "wait", name: "Wait", description: "Test-only cancellable operation",
      accepts: "*", produces: "preserve", schema: z.strictObject({}),
      async execute(_, __, context: ToolContext) {
        await new Promise<void>((_, reject) => context.signal.addEventListener("abort", () => reject(new WorkflowError("CANCELLED", "Cancelled.")), { once: true }));
        return [];
      },
    });
    const id = session.addStep("wait");
    session.addInputs([text("a.txt", "a")]);
    const running = session.run();
    expect(session.store.getState().execution.phase).toBe("running");
    expect(() => session.removeStep(id)).toThrow(expect.objectContaining({ code: "WORKFLOW_BUSY" }));
    await expect(session.run()).rejects.toMatchObject({ code: "WORKFLOW_BUSY" });
    session.cancel();
    expect(session.store.getState().execution.phase).toBe("cancelling");
    await expect(running).rejects.toMatchObject({ code: "CANCELLED" });
    expect(session.store.getState().execution.phase).toBe("cancelled");
    expect(artifacts.count).toBe(1);
    session.removeStep(id);
    session.addStep("append");
    await session.run();
    expect(session.store.getState().execution.phase).toBe("completed");
  });

  it("does not let stale asynchronous work overwrite a reset and new execution", async () => {
    const { session, registry, artifacts } = fixtures();
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    registry.register({
      id: "late", name: "Late", description: "Test-only delayed operation",
      accepts: "*", produces: "preserve", schema: z.strictObject({}),
      async execute() { await gate; return [text("late.txt", "obsolete")]; },
    });
    session.addStep("late");
    session.addInputs([text("old.txt", "old")]);
    const old = session.run();
    const rejected = expect(old).rejects.toMatchObject({ code: "CANCELLED" });
    session.reset();
    expect(session.store.getState().execution.phase).toBe("idle");
    session.addStep("append");
    session.addInputs([text("new.txt", "new")]);
    const result = await session.run();
    finish();
    await rejected;
    expect(session.store.getState().execution.phase).toBe("completed");
    expect(session.store.getState().outputs).toEqual(result.outputs);
    expect(await session.getArtifactBlob(result.outputs[0]!.id).text()).toBe("new!");
    expect(artifacts.count).toBe(2);
    session.reset();
    expect(artifacts.count).toBe(0);
  });

  it("reports failed steps, cleans their intermediates and retains inputs", async () => {
    const { session, registry, artifacts } = fixtures();
    registry.register({
      id: "fail", name: "Fail", description: "Test-only failure",
      accepts: ["file"], produces: "preserve", schema: z.strictObject({}),
      async execute() { throw new WorkflowError("TOOL_FAILED", "Processing failure."); },
    });
    session.addStep("append");
    const id = session.addStep("fail");
    session.addInputs([text("a.txt", "a")]);
    await expect(session.run()).rejects.toMatchObject({ code: "TOOL_FAILED", stepId: id });
    expect(session.store.getState().execution).toMatchObject({ phase: "failed", issue: { stepId: id } });
    expect(session.store.getState().execution.steps.map(({ phase }) => phase)).toEqual(["completed", "failed"]);
    expect(session.store.getState().outputs).toEqual([]);
    expect(artifacts.count).toBe(1);
  });
});
