import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createToolRegistry, exportWorkflow, importWorkflow, planWorkflow, validateWorkflow, type ToolDefinition } from "../../src/core";

const schema = z.strictObject({ prefix: z.string().min(1).max(10) });
const definition: ToolDefinition<z.infer<typeof schema>> = {
  id: "prefix", name: "Prefix", description: "Test-only byte transformation",
  accepts: ["file"], produces: "preserve", schema,
  async execute(inputs, config, context) {
    return Promise.all(inputs.map(async (input) => ({
      name: input.name,
      blob: new Blob([config.prefix, await context.read(input.id).text()], { type: "text/plain" }),
    })));
  },
};

const workflow = (config: unknown = { prefix: "x" }) => ({
  version: 1, name: "Example", steps: [{ id: "a", toolId: "prefix", config }],
});

function registry() {
  const result = createToolRegistry();
  result.register(definition);
  return result;
}

describe("registry and versioned workflow", () => {
  it("creates an empty framework-independent registry", () => expect(createToolRegistry().list()).toEqual([]));
  it("rejects duplicate registrations and invalid metadata", () => {
    const r = registry();
    expect(() => r.register(definition)).toThrow(/Duplicate tool ID/);
    expect(() => r.register({ ...definition, id: "another", accepts: [] })).toThrow(/nonempty/);
  });
  it("exports and imports config-only definitions", () => {
    const r = registry();
    expect(importWorkflow(exportWorkflow(workflow(), r), r)).toEqual(workflow());
  });
  it.each([
    { ...workflow(), version: 2 },
    { ...workflow(), files: [] },
    { ...workflow(), steps: [...workflow().steps, ...workflow().steps] },
    workflow({ prefix: "x", ignored: true }),
    workflow({ prefix: 1 }),
    workflow({ prefix: "" }),
  ])("rejects incompatible versions, unknown fields, duplicate IDs and invalid config", (input) => {
    expect(() => validateWorkflow(input, registry())).toThrow();
  });
  it("rejects unknown tools with step context", () => {
    expect(() => validateWorkflow(workflow(), createToolRegistry())).toThrow(expect.objectContaining({ code: "UNKNOWN_TOOL", stepId: "a" }));
  });
  it("rejects malformed import, excessive nesting and non-JSON values", () => {
    const r = registry();
    expect(() => importWorkflow("[", r)).toThrow(expect.objectContaining({ code: "INVALID_WORKFLOW" }));
    expect(() => importWorkflow("x".repeat(140_000), r)).toThrow(/large/);
    expect(() => importWorkflow("[".repeat(50) + "]".repeat(50), r)).toThrow(/complex/);
    expect(() => validateWorkflow(workflow({ prefix: new Date() }), r)).toThrow(/JSON data/);
    expect(() => importWorkflow('{"__proto__":{"polluted":true}}', r)).toThrow(/unsupported property/);
    const cycle: { self?: unknown } = {};
    cycle.self = cycle;
    expect(() => validateWorkflow(workflow(cycle), r)).toThrow(/complex/);
  });
  it("rejects incompatible input types at preflight", () => {
    expect(() => planWorkflow(workflow(), registry(), ["image"])).toThrow(expect.objectContaining({ code: "INCOMPATIBLE_INPUT", stepId: "a" }));
  });
  it("allows saving an empty draft but does not execute it", () => {
    const draft = { version: 1, name: "Draft", steps: [] };
    expect(validateWorkflow(draft, registry())).toEqual(draft);
    expect(() => planWorkflow(draft, registry(), ["file"])).toThrow(/Add at least one/);
  });
});
