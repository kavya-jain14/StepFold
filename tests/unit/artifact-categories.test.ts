import { describe, expect, it } from "vitest";
import { ARTIFACT_KINDS, classifyMime, createToolRegistry, planWorkflow } from "../../src/core";
import { z } from "zod";
import { createBrowserToolRegistry } from "../../src/tools/registry";

describe("extensible artifact categories", () => {
  it("classifies common media and office MIME types without claiming tool availability", () => {
    expect([
      "image/png", "application/pdf", "application/zip", "audio/mpeg", "video/mp4",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "text/plain",
    ].map(classifyMime)).toEqual(ARTIFACT_KINDS);
    expect(createBrowserToolRegistry().list().map(({ metadata }) => metadata.id)).toEqual(["image-resize", "image-convert", "create-zip", "images-to-pdf", "pdf-merge", "pdf-split", "pdf-reorder", "image-crop", "image-transform", "image-strip-metadata", "image-compress", "file-rename"]);
  });

  it("uses the same engine planning contract for future cross-category tools with no engine changes", () => {
    const registry = createToolRegistry();
    // Planning fixtures only — no audio or document tool implementation is shipped.
    registry.register({ id: "transcribe", name: "Fixture", description: "Planning only", accepts: ["audio"], produces: ["document"], schema: z.object({}), async execute() { throw new Error("Planning fixture"); } });
    registry.register({ id: "pack", name: "Fixture", description: "Planning only", accepts: "*", produces: ["zip"], schema: z.object({}), async execute() { throw new Error("Planning fixture"); } });
    const workflow = { version: 1, name: "Cross-category plan", steps: [{ id: "a", toolId: "transcribe", config: {} }, { id: "b", toolId: "pack", config: {} }] };
    expect(planWorkflow(workflow, registry, ["audio"]).map(({ tool }) => tool.metadata.id)).toEqual(["transcribe", "pack"]);
    expect(() => planWorkflow(workflow, registry, ["video"])).toThrow(expect.objectContaining({ code: "INCOMPATIBLE_INPUT", stepId: "a" }));
  });
});

describe("registry editor defaults", () => {
  it("keeps raw JSON defaults independent and applies schema transforms only during preparation", async () => {
    const registry = createToolRegistry();
    registry.register({
      id: "transformed", name: "Transformed", description: "Config contract fixture",
      accepts: "*", produces: "preserve",
      schema: z.strictObject({ count: z.string().regex(/^\d+$/).transform(Number) }),
      defaultConfig: { count: "3" },
      async execute(_, config) { return [{ name: "count.txt", blob: new Blob([String(config.count)]) }]; },
    });
    const tool = registry.get("transformed");
    const raw = tool.createDefaultConfig();
    expect(raw).toEqual({ count: "3" });
    const result = await tool.prepare(raw).execute([], { signal: new AbortController().signal, read() { throw Error("not used"); }, reportProgress() {} });
    expect(await result[0]!.blob.text()).toBe("3");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) raw.count = "9";
    expect(tool.createDefaultConfig()).toEqual({ count: "3" });
  });

  it("rejects invalid declared defaults and never registers the invalid tool", () => {
    const registry = createToolRegistry();
    expect(() => registry.register({
      id: "invalid", name: "Invalid", description: "Config fixture", accepts: "*", produces: "preserve",
      schema: z.strictObject({ count: z.number().positive() }), defaultConfig: { count: 0 },
      async execute() { return []; },
    })).toThrow(/Invalid default configuration/);
    expect(registry.list()).toEqual([]);
  });
});
