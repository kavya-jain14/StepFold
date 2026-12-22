import { describe, expect, it } from "vitest";
import { createBrowserToolRegistry } from "../../src/tools/registry";
import { getWorkflowTemplates } from "../../src/features/templates/templates";
import { readWorkflowFile, serializeWorkflow, validateReusableWorkflow } from "../../src/features/workflow-library/serialization";
import { parseSavedWorkflow } from "../../src/persistence/workflow-record";
import { createWorkflowRepository } from "../../src/persistence/workflow-repository";
import { searchTools, standaloneWorkflow, toolCatalog } from "../../src/features/tools/catalog";

const registry = createBrowserToolRegistry();
const workflow = () => standaloneWorkflow(registry, "image-resize");
const file = (value: unknown) => new Blob([JSON.stringify(value)], { type: "application/json" });
describe("workflow file exchange", () => {
  it("round-trips configuration-only JSON and does not accept attached user data", async () => {
    const original = workflow();
    expect(await readWorkflowFile(new Blob([serializeWorkflow(original, registry)]), registry)).toEqual(original);
    expect(Object.keys(JSON.parse(serializeWorkflow(original, registry)))).toEqual(["version", "name", "steps"]);
    await expect(readWorkflowFile(file({ ...original, files: [{ name: "secret.txt", contents: "secret" }] }), registry)).rejects.toThrow();
  });
  it("rejects malformed UTF-8, malformed JSON, oversized files and unknown versions/tools", async () => {
    for (const input of [new Blob([new Uint8Array([0xff])]), new Blob(["{bad"]), new Blob([new Uint8Array(512 * 1024 + 1)]), file({ ...workflow(), version: 2 }), file({ ...workflow(), steps: [{ id: "x", toolId: "user-code", config: {} }] })]) {
      await expect(readWorkflowFile(input, registry)).rejects.toThrow();
    }
  });
  it("rejects incompatible pipelines, prototype properties and invalid configs before loading", async () => {
    const zip = standaloneWorkflow(registry, "create-zip").steps[0]!;
    expect(() => validateReusableWorkflow({ ...workflow(), steps: [{ ...zip, id: "zip" }, ...workflow().steps] }, registry)).toThrow(/cannot accept/);
    await expect(readWorkflowFile(new Blob(['{"version":1,"name":"x","steps":[],"__proto__":{}}']), registry)).rejects.toThrow(/unsupported property/);
    await expect(readWorkflowFile(file({ ...workflow(), steps: [{ id: "x", toolId: "image-resize", config: { maxWidth: -1, maxHeight: 50 } }] }), registry)).rejects.toThrow();
  });
  it("allows an empty reusable draft and valid UTF-8 with a BOM", async () => {
    const draft = { version: 1, name: "Empty", steps: [] };
    expect(await readWorkflowFile(new Blob(["\ufeff", JSON.stringify(draft)]), registry)).toEqual(draft);
  });
});
describe("saved envelopes", () => {
  const record = () => ({ storageVersion: 1, id: "ff347c74-28e8-4c77-87a5-2d85279b3051", revision: 1, createdAt: "2026-12-22T00:00:00.000Z", updatedAt: "2026-12-22T00:00:00.000Z", workflow: workflow() });
  it("validates storage and workflow versions independently", () => {
    expect(parseSavedWorkflow(record(), registry)).toEqual(record());
    for (const value of [{ ...record(), storageVersion: 2 }, { ...record(), revision: 0 }, { ...record(), files: [] }, { ...record(), workflow: { ...workflow(), version: 2 } }, { ...record(), updatedAt: "2025-01-01T00:00:00.000Z" }]) {
      expect(() => parseSavedWorkflow(value, registry)).toThrow();
    }
  });
  it("compares valid timestamp values rather than textual fractional precision", () => {
    expect(parseSavedWorkflow({ ...record(), createdAt: "2026-12-22T00:00:00Z" }, registry).revision).toBe(1);
  });
  it("reports unavailable storage without disabling JSON export", async () => {
    const repository = createWorkflowRepository(registry);
    await expect(repository.list()).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(serializeWorkflow(workflow(), registry)).toContain("image-resize");
  });
});
describe("registry-backed templates and discovery", () => {
  it("builds fresh validated declarative templates without mutable shared definitions", () => {
    const templates = getWorkflowTemplates(registry);
    expect(templates).toHaveLength(4);
    for (const template of templates) expect(validateReusableWorkflow(template.workflow, registry)).toEqual(template.workflow);
    templates[0]!.workflow.name = "Mutated";
    expect(getWorkflowTemplates(registry)[0]!.workflow.name).toBe("Web images ZIP");
  });
  it("exposes only registered tools, with valid standalone defaults and searchable metadata", () => {
    const catalog = toolCatalog(registry);
    expect(catalog).toHaveLength(12);
    expect(searchTools(catalog, " PDF merge ").map(({ id }) => id)).toEqual(["pdf-merge"]);
    expect(searchTools(catalog, "unknown-tool")).toHaveLength(0);
    for (const tool of catalog) expect(standaloneWorkflow(registry, tool.id).steps[0]?.toolId).toBe(tool.id);
    expect(() => standaloneWorkflow(registry, "unknown-tool")).toThrow();
  });
});
