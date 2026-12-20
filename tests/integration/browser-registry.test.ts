import { describe, expect, it } from "vitest";
import { planWorkflow } from "../../src/core";
import { imageZipWorkflow } from "../../src/features/pipeline/image-zip";
import { createBrowserToolRegistry } from "../../src/tools/registry";

describe("browser registry integration", () => {
  it("registers only implemented tools and validates the M2 pipeline", () => {
    const registry = createBrowserToolRegistry();
    expect(registry.list().map(({metadata}) => metadata.id)).toEqual(["image-resize", "image-convert", "create-zip", "images-to-pdf", "pdf-merge", "pdf-split", "pdf-reorder", "image-crop", "image-transform", "image-strip-metadata", "image-compress", "file-rename"]);
    const workflow = imageZipWorkflow({ maxWidth: 100, maxHeight: 100, allowUpscale: false, quality: 0.9 }, { format: "image/webp", quality: 0.9 }, { filename: "test.zip" });
    expect(planWorkflow(workflow, registry, ["image"]).map(({tool}) => tool.metadata.id)).toEqual(["image-resize", "image-convert", "create-zip"]);
    expect(() => planWorkflow(workflow, registry, ["pdf"])).toThrow(expect.objectContaining({ code: "INCOMPATIBLE_INPUT" }));
  });
});
