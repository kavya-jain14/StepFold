import { describe, expect, it } from "vitest";
import { MemoryArtifactStore, planWorkflow } from "../../src/core";
import { createBrowserToolRegistry } from "../../src/tools/registry";
import { compatibleNextTools, compressionOrderWarning, finalImageTarget, imageTargetWorkflow } from "../../src/features/workflow/outcomes";

const goal = { targetKB: 50, format: "image/jpeg" as const, resize: false, maxSide: 800 };
const registry = createBrowserToolRegistry();
const inputs = (...types: string[]) => new MemoryArtifactStore().addMany(types.map((type, i) => ({ name: `file-${i}`, blob: new Blob(["fixture"], { type }) })));
const step = (toolId: string) => ({ id: toolId, toolId, config: registry.get(toolId).createDefaultConfig() });

describe("image outcome planning", () => {
  it("uses a decimal per-file byte limit and a real compatible compression plan", () => {
    const workflow = imageTargetWorkflow(goal);
    expect(planWorkflow(workflow, registry, ["image"])).toHaveLength(1);
    expect(finalImageTarget(workflow.steps)).toBe(50_000);
    expect(workflow.steps[0]?.config).toMatchObject({ targetOnly: true, targetKiB: 50000 / 1024 });
  });
  it("only resizes with consent and always puts compression last", () => {
    const workflow = imageTargetWorkflow({ ...goal, resize: true, maxSide: 600 });
    expect(workflow.steps.map(({ toolId }) => toolId)).toEqual(["image-resize", "image-compress"]);
    expect(workflow.steps[0]?.config).toMatchObject({ maxWidth: 600, maxHeight: 600, allowUpscale: false });
    expect(planWorkflow(workflow, registry, ["image"])).toHaveLength(2);
    expect(() => imageTargetWorkflow({ ...goal, targetKB: 0 })).toThrow();
    expect(() => imageTargetWorkflow({ ...goal, targetKB: NaN })).toThrow();
    expect(() => imageTargetWorkflow({ ...goal, maxSide: 9000 })).toThrow();
  });
  it("does not claim the target after a later transform or packager", () => {
    const workflow = imageTargetWorkflow(goal);
    const changed = [...workflow.steps, step("image-convert")];
    expect(compressionOrderWarning(changed)).toBe(true);
    expect(finalImageTarget(changed)).toBeNull();
    expect(compressionOrderWarning([...workflow.steps, step("file-rename")])).toBe(false);
    expect(finalImageTarget([...workflow.steps, step("create-zip")])).toBeNull();
  });
});

describe("compatible next tools", () => {
  it("filters by uploaded type, follows type-changing steps, and preserves types through rename", () => {
    const images = inputs("image/png");
    const names = (steps: ReturnType<typeof step>[]) => compatibleNextTools(registry, steps, images).map(({ id }) => id);
    expect(names([])).toContain("image-resize");
    expect(names([])).not.toContain("pdf-merge");
    expect(names([step("images-to-pdf"), step("file-rename")])).toContain("pdf-merge");
    expect(names([step("images-to-pdf")])).not.toContain("image-resize");
    expect(names([step("create-zip")])).toEqual(["create-zip", "file-rename"]);
    expect(names([step("create-zip"), step("image-resize")])).toEqual([]);
  });
  it("only offers wildcard tools for mixed types and unsupported image formats", () => {
    for (const batch of [inputs("image/png", "application/pdf"), inputs("image/svg+xml"), inputs("video/mp4")]) {
      expect(compatibleNextTools(registry, [], batch).map(({ id }) => id)).toEqual(["create-zip", "file-rename"]);
    }
  });
});
