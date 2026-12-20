import { describe, expect, it } from "vitest";
import { MemoryArtifactStore, WorkflowEngine, planWorkflow } from "../../src/core";
import { createBrowserToolRegistry } from "../../src/tools/registry";
import { renameFiles, renameSchema, renameTool } from "../../src/tools/file/rename";

const config = { pattern: "{name}-{n}", start: 1, digits: 3 };
describe("batch rename", () => {
  it("retains extensions, treats dotfiles as names, substitutes only declared tokens", () => {
    expect(renameFiles(["photo.JPG", ".env", "archive.tar.gz", "cash$&.txt"], config)).toEqual(["photo-001.JPG", ".env-002", "archive.tar-003.gz", "cash$&-004.txt"]);
    expect(renameSchema.safeParse({ ...config, pattern: "{code}" }).success).toBe(false);
    expect(renameSchema.safeParse({ ...config, pattern: "../{name}" }).success).toBe(false);
    expect(renameSchema.safeParse({ ...config, pattern: "x\u0000" }).success).toBe(false);
  });
  it("deduplicates portable names and bounds UTF-8 filenames", () => {
    expect(renameFiles(["a.txt", "B.txt"], { ...config, pattern: "CON" })).toEqual(["_CON.txt", "_CON (2).txt"]);
    expect(renameFiles(["A.png", "a.png"], { ...config, pattern: "{name}" })).toEqual(["A.png", "a (2).png"]);
    const [name] = renameFiles(["🦊".repeat(80) + ".png"], config);
    expect(new TextEncoder().encode(name!).length).toBeLessThanOrEqual(240);
    expect(name).toMatch(/\.png$/);
  });
  it("runs through the engine preserving original bytes, MIME and mixed categories", async () => {
    const store = new MemoryArtifactStore();
    const blobs = [new Blob(["csv-data"], { type: "text/csv" }), new Blob(["pdf-data"], { type: "application/pdf" })];
    const inputs = store.addMany(blobs.map((blob, i) => ({ name: ["a.csv", "b.pdf"][i]!, blob })));
    const registry = createBrowserToolRegistry();
    const workflow = { version: 1, name: "Rename", steps: [{ id: "r", toolId: "file-rename", config }] };
    const result = await new WorkflowEngine(registry, store).execute({ workflow, inputIds: inputs.map(({ id }) => id) });
    expect(result.outputs.map(({ name, kind }) => [name, kind])).toEqual([["a-001.csv", "spreadsheet"], ["b-002.pdf", "pdf"]]);
    for (const [i, output] of result.outputs.entries()) expect(store.read(output.id)).toBe(blobs[i]);
    expect(store.count).toBe(4);
    expect(() => planWorkflow({ ...workflow, steps: [...workflow.steps, { id: "resize", toolId: "image-resize", config: registry.get("image-resize").createDefaultConfig() }] }, registry, ["pdf"])).toThrow(/cannot accept/);
  });
  it("checks cancellation and input count", async () => {
    const controller = new AbortController(); controller.abort();
    const context = { signal: controller.signal, read: () => new Blob(), reportProgress() {} };
    await expect(renameTool.execute([], config, context)).rejects.toMatchObject({ code: "CANCELLED" });
    await expect(renameTool.execute([], config, { ...context, signal: new AbortController().signal })).rejects.toMatchObject({ code: "RESOURCE_LIMIT" });
  });
});
