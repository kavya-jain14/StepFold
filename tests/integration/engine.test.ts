import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { checkCancelled, createToolRegistry, MemoryArtifactStore, WorkflowEngine, type ExecutionEvent, type ToolDefinition } from "../../src/core";

/** Real byte transformations used only as test fixtures; not shipped/advertised as product tools. */
function setup() {
  const store = new MemoryArtifactStore();
  const inputs = store.addMany([
    { name: "a.txt", blob: new Blob(["one"], { type: "text/plain" }) },
    { name: "b.txt", blob: new Blob(["two"], { type: "text/plain" }) },
  ]);
  const registry = createToolRegistry();
  const prefix = vi.fn<ToolDefinition<{ prefix: string }>["execute"]>(async (artifacts, config, ctx) => {
    const result = [];
    for (const [index, artifact] of artifacts.entries()) {
      checkCancelled(ctx.signal);
      result.push({ name: artifact.name, blob: new Blob([config.prefix, await ctx.read(artifact.id).text()], { type: "text/plain" }) });
      ctx.reportProgress((index + 1) / artifacts.length);
    }
    return result;
  });
  registry.register({
    id: "prefix", name: "Prefix", description: "Test transform",
    accepts: ["file"], produces: "preserve", schema: z.strictObject({ prefix: z.string() }),
    execute: prefix,
  });
  registry.register({
    id: "combine", name: "Combine", description: "Test batch transform",
    accepts: ["file"], produces: ["file"], schema: z.strictObject({}),
    async execute(artifacts, _, ctx) {
      const parts = await Promise.all(artifacts.map((a) => ctx.read(a.id).text()));
      return [{ name: "combined.txt", blob: new Blob([parts.join("|")], { type: "text/plain" }) }];
    },
  });
  const workflow = {
    version: 1, name: "Integration fixture",
    steps: [{ id: "first", toolId: "prefix", config: { prefix: "!" } }, { id: "second", toolId: "combine", config: {} }],
  };
  return { store, registry, prefix, workflow, engine: new WorkflowEngine(registry, store), inputIds: inputs.map((a) => a.id) };
}

describe("WorkflowEngine", () => {
  it("executes a real per-file transform followed by a batch transform, tracks progress and releases intermediates", async () => {
    const { engine, store, workflow, inputIds } = setup();
    const events: ExecutionEvent[] = [];
    const result = await engine.execute({ workflow, inputIds, onEvent: (event) => events.push(event) });
    expect(result.outputs).toHaveLength(1);
    expect(await store.read(result.outputs[0]!.id).text()).toBe("!one|!two");
    expect(store.count).toBe(3);
    expect(events.map((e) => e.type)).toEqual(["step-start", "step-progress", "step-progress", "step-complete", "step-start", "step-complete", "completed"]);
    store.deleteMany(result.outputs.map((a) => a.id));
    expect(store.count).toBe(2);
    expect(await store.read(inputIds[0]!).text()).toBe("one");
  });

  it("preflights all configurations before invoking any tool", async () => {
    const { engine, prefix, workflow, inputIds } = setup();
    const invalid = { ...workflow, steps: [...workflow.steps, { id: "bad", toolId: "prefix", config: {} }] };
    await expect(engine.execute({ workflow: invalid, inputIds })).rejects.toMatchObject({ code: "INVALID_CONFIG", stepId: "bad" });
    expect(prefix).not.toHaveBeenCalled();
  });

  it("rejects incompatible chain before doing work", async () => {
    const { registry, engine, prefix, workflow, inputIds } = setup();
    registry.register({ id: "image-only", name: "Image only", description: "Test", accepts: ["image"], produces: ["image"], schema: z.strictObject({}), async execute() { throw Error("must not run"); } });
    await expect(engine.execute({ workflow: { ...workflow, steps: [...workflow.steps, { id: "bad", toolId: "image-only", config: {} }] }, inputIds })).rejects.toMatchObject({ code: "INCOMPATIBLE_INPUT", stepId: "bad" });
    expect(prefix).not.toHaveBeenCalled();
  });

  it("cleans intermediates and emits a step-aware error on tool failure", async () => {
    const { registry, engine, store, workflow, inputIds } = setup();
    registry.register({ id: "fail", name: "Fail", description: "Test", accepts: "*", produces: "preserve", schema: z.strictObject({}), async execute() { throw new Error("fixture failure"); } });
    const events: ExecutionEvent[] = [];
    await expect(engine.execute({ workflow: { ...workflow, steps: [workflow.steps[0], { id: "bad", toolId: "fail", config: {} }] }, inputIds, onEvent: (event) => events.push(event) })).rejects.toMatchObject({ code: "TOOL_FAILED", stepId: "bad", message: "fixture failure" });
    expect(store.count).toBe(2);
    expect(events.at(-1)?.type).toBe("failed");
  });

  it("rejects undeclared output types and cleans output artifacts", async () => {
    const { registry, engine, store, workflow, inputIds } = setup();
    registry.register({ id: "wrong", name: "Wrong", description: "Test", accepts: "*", produces: ["pdf"], schema: z.strictObject({}), async execute() { return [{ name: "x", blob: new Blob(["data"]) }]; } });
    await expect(engine.execute({ workflow: { ...workflow, steps: [{ id: "bad", toolId: "wrong", config: {} }] }, inputIds })).rejects.toMatchObject({ code: "INVALID_OUTPUT", stepId: "bad" });
    expect(store.count).toBe(2);
  });

  it("handles cancellation before execution and during a step", async () => {
    const { engine, store, prefix, workflow, inputIds } = setup();
    const pre = new AbortController();
    pre.abort();
    await expect(engine.execute({ workflow, inputIds, signal: pre.signal })).rejects.toMatchObject({ code: "CANCELLED" });
    expect(prefix).not.toHaveBeenCalled();
    const controller = new AbortController();
    const events: ExecutionEvent[] = [];
    await expect(engine.execute({ workflow, inputIds, signal: controller.signal, onEvent(event) {
      events.push(event);
      if (event.type === "step-start" && event.stepId === "second") controller.abort();
    } })).rejects.toMatchObject({ code: "CANCELLED", stepId: "second" });
    expect(store.count).toBe(2);
    expect(events.at(-1)?.type).toBe("cancelled");
  });

  it("does not leak outputs if cancelled while a tool is awaiting work", async () => {
    const { registry, engine, store, workflow, inputIds } = setup();
    const controller = new AbortController();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    registry.register({ id: "async", name: "Async", description: "Test", accepts: "*", produces: "preserve", schema: z.strictObject({}), async execute() {
      controller.abort();
      await gate;
      return [{ name: "x", blob: new Blob(["data"]) }];
    } });
    const result = engine.execute({ workflow: { ...workflow, steps: [{ id: "async", toolId: "async", config: {} }] }, inputIds, signal: controller.signal });
    release();
    await expect(result).rejects.toMatchObject({ code: "CANCELLED" });
    expect(store.count).toBe(2);
  });

  it("rejects missing, duplicate and empty input selections", async () => {
    const { engine, workflow, inputIds } = setup();
    await expect(engine.execute({ workflow, inputIds: [] })).rejects.toMatchObject({ code: "INVALID_ARTIFACT" });
    await expect(engine.execute({ workflow, inputIds: ["missing"] })).rejects.toMatchObject({ code: "MISSING_ARTIFACT" });
    await expect(engine.execute({ workflow, inputIds: [inputIds[0]!, inputIds[0]!] })).rejects.toMatchObject({ code: "INVALID_ARTIFACT" });
  });

  it("enforces output storage budget and keeps input bytes on failure", async () => {
    const { registry, workflow } = setup();
    const store = new MemoryArtifactStore({ maxFileBytes: 10, maxTotalBytes: 5, maxArtifacts: 10 });
    const [input] = store.addMany([{ name: "a", blob: new Blob(["abc"]) }]);
    const engine = new WorkflowEngine(registry, store);
    await expect(engine.execute({ workflow, inputIds: [input!.id] })).rejects.toMatchObject({ code: "RESOURCE_LIMIT", stepId: "first" });
    expect(store.count).toBe(1);
    expect(await store.read(input!.id).text()).toBe("abc");
  });

  it("does not let observer exceptions corrupt a run", async () => {
    const { engine, workflow, inputIds } = setup();
    await expect(engine.execute({ workflow, inputIds, onEvent: () => { throw Error("observer"); } })).resolves.toMatchObject({ outputs: expect.any(Array) });
  });

  it("does not resolve successfully when completion observer cancels the run", async () => {
    const { engine, store, workflow, inputIds } = setup();
    const controller = new AbortController();
    const events: ExecutionEvent[] = [];
    await expect(engine.execute({ workflow, inputIds, signal: controller.signal, onEvent(event) {
      events.push(event);
      if (event.type === "completed") controller.abort();
    } })).rejects.toMatchObject({ code: "CANCELLED" });
    expect(store.count).toBe(2);
    expect(events.at(-1)?.type).toBe("cancelled");
  });

  it("prevents tools reading artifacts outside their current inputs", async () => {
    const { registry, engine, store, workflow, inputIds } = setup();
    const [secret] = store.addMany([{ name: "other.txt", blob: new Blob(["private"]) }]);
    registry.register({ id: "unauthorized", name: "Unauthorized", description: "Test", accepts: "*", produces: "preserve", schema: z.strictObject({}), async execute(_, __, ctx) {
      ctx.read(secret!.id);
      return [];
    } });
    await expect(engine.execute({ workflow: { ...workflow, steps: [{ id: "bad", toolId: "unauthorized", config: {} }] }, inputIds })).rejects.toMatchObject({ code: "MISSING_ARTIFACT" });
    expect(store.count).toBe(3);
  });
});
