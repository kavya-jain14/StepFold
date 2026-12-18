import { describe, expect, it } from "vitest";
import { assertDimensions, fitDimensions, imageOutputName, inspectImage, MAX_IMAGE_PIXELS } from "../../src/tools/image/formats";
import { resizeSchema, convertSchema, validateImageBatch } from "../../src/tools/image/definitions";
import { zipSchema } from "../../src/tools/zip/definition";

function pngHeader(width = 12, height = 8, animated = false): Uint8Array {
  // Structural header fixture only, deliberately not presented as decodable pixel data.
  const bytes = new Uint8Array(animated ? 69 : 57);
  const view = new DataView(bytes.buffer);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  view.setUint32(8, 13);
  bytes.set([73, 72, 68, 82], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  let offset = 33;
  if (animated) {
    bytes.set([97, 99, 84, 76], offset + 4);
    offset += 12;
  }
  bytes.set([73, 68, 65, 84], offset + 4);
  bytes.set([73, 69, 78, 68], offset + 16);
  return bytes;
}

describe("image format and dimension constraints", () => {
  it("fits both landscape and portrait images while preserving proportions", () => {
    expect(fitDimensions({ width: 800, height: 400 }, { width: 300, height: 300 })).toEqual({ width: 300, height: 150 });
    expect(fitDimensions({ width: 400, height: 800 }, { width: 300, height: 300 })).toEqual({ width: 150, height: 300 });
  });
  it("does not upscale unless explicitly configured, and preserves at least one pixel", () => {
    expect(fitDimensions({ width: 10, height: 20 }, { width: 80, height: 80 })).toEqual({ width: 10, height: 20 });
    expect(fitDimensions({ width: 10, height: 20 }, { width: 80, height: 80 }, true)).toEqual({ width: 40, height: 80 });
    expect(fitDimensions({ width: 8000, height: 1 }, { width: 1, height: 1 })).toEqual({ width: 1, height: 1 });
  });
  it("rejects unreasonable raster sizes before decoding", () => {
    expect(() => assertDimensions(8192, 8192)).toThrow(expect.objectContaining({ code: "RESOURCE_LIMIT" }));
    expect(() => assertDimensions(MAX_IMAGE_PIXELS, 1)).toThrow(expect.objectContaining({ code: "RESOURCE_LIMIT" }));
    expect(() => assertDimensions(0, 5)).toThrow(expect.objectContaining({ code: "INVALID_ARTIFACT" }));
    expect(() => inspectImage(pngHeader(8192, 8192), "image/png")).toThrow(expect.objectContaining({ code: "RESOURCE_LIMIT" }));
  });
  it("identifies PNG by bytes and rejects spoofed MIME, animation and truncated data", () => {
    expect(inspectImage(pngHeader(), "image/png")).toEqual({ mime: "image/png", width: 12, height: 8 });
    expect(() => inspectImage(pngHeader(), "image/jpeg")).toThrow(/declared image type/);
    expect(() => inspectImage(pngHeader(12, 8, true), "image/png")).toThrow(/Animated PNG/);
    expect(() => inspectImage(pngHeader().slice(0, 40), "image/png")).toThrow();
    expect(() => inspectImage(new Uint8Array([1, 2, 3]), "image/png")).toThrow(/contents/);
    expect(() => inspectImage(new Uint8Array(), "image/svg+xml")).toThrow(/Only PNG/);
  });
  it("reads JPEG frame dimensions and rejects invalid segment bounds", () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 8, 8, 0, 20, 0, 40, 1]);
    expect(inspectImage(bytes, "image/jpeg")).toEqual({ mime: "image/jpeg", width: 40, height: 20 });
    expect(() => inspectImage(bytes.slice(0, 9), "image/jpeg")).toThrow();
  });
  it("reads WebP lossless frame dimensions and refuses an animated container", () => {
    const bytes = new Uint8Array(26);
    bytes.set(new TextEncoder().encode("RIFF"), 0);
    const view = new DataView(bytes.buffer);
    view.setUint32(4, 18, true);
    bytes.set(new TextEncoder().encode("WEBPVP8L"), 8);
    view.setUint32(16, 5, true);
    bytes[20] = 0x2f;
    view.setUint32(21, 19 | (9 << 14), true);
    expect(inspectImage(bytes, "image/webp")).toEqual({ mime: "image/webp", width: 20, height: 10 });
    bytes.set(new TextEncoder().encode("ANIM"), 12);
    expect(() => inspectImage(bytes, "image/webp")).toThrow(/Animated WebP/);
  });
  it("changes file extensions to reflect the actual output format", () => {
    expect(imageOutputName("photo.original.png", "image/jpeg")).toBe("photo.original.jpg");
    expect(imageOutputName("a", "image/webp")).toBe("a.webp");
    expect(imageOutputName("x".repeat(255), "image/png")).toHaveLength(255);
  });
  it("rejects invalid configs and unsupported file types", () => {
    expect(resizeSchema.safeParse({ maxWidth: 0, maxHeight: 20 }).success).toBe(false);
    expect(resizeSchema.safeParse({ maxWidth: 4097, maxHeight: 20 }).success).toBe(false);
    expect(resizeSchema.parse({ maxWidth: 20, maxHeight: 20 })).toMatchObject({ allowUpscale: false, quality: 0.9 });
    expect(convertSchema.safeParse({ format: "image/gif" }).success).toBe(false);
    expect(convertSchema.safeParse({ format: "image/png", quality: 2 }).success).toBe(false);
    expect(zipSchema.safeParse({ filename: "../unsafe.zip" }).success).toBe(false);
    expect(zipSchema.parse({})).toEqual({ filename: "stepfold.zip" });
    expect(() => validateImageBatch([{ name: "bad.svg", mimeType: "image/svg+xml", size: 100 }])).toThrow(/only PNG/);
    expect(() => validateImageBatch([{ name: "empty.png", mimeType: "image/png", size: 0 }])).toThrow(/empty/);
    expect(() => validateImageBatch(Array.from({length: 51}, () => ({ name: "a.png", mimeType: "image/png", size: 1 })))).toThrow(/50/);
  });
});
