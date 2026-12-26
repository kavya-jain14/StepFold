import { describe, expect, it, vi } from "vitest";
import { compressImage } from "../../src/tools/image/compression";
import { compressSchema, cropRectangle, cropSchema, rotatedDimensions, transformSchema } from "../../src/tools/image/operations";

const config = { format: "image/webp" as const, quality: 0.9, targetKiB: 0 };
const blob = (size: number) => new Blob([new Uint8Array(size)], { type: "image/webp" });

describe("image operation validation and geometry", () => {
  it("maps percentage crops across different raster sizes and rejects subpixel crops", () => {
    const c = { x: 25, y: 10, width: 50, height: 80, quality: 0.9 };
    expect(cropRectangle({ width: 200, height: 100 }, c)).toEqual({ x: 50, y: 10, width: 100, height: 80 });
    expect(cropRectangle({ width: 40, height: 20 }, c)).toEqual({ x: 10, y: 2, width: 20, height: 16 });
    expect(() => cropRectangle({ width: 1, height: 1 }, c)).toThrow(/one pixel/);
    expect(cropSchema.safeParse({ ...c, x: 60 }).success).toBe(false);
    expect(cropSchema.safeParse({ ...c, width: 0 }).success).toBe(false);
    expect(cropSchema.safeParse({ ...c, y: Infinity }).success).toBe(false);
  });
  it("supports only right angles and validates compression bounds", () => {
    expect(rotatedDimensions({ width: 40, height: 20 }, "90")).toEqual({ width: 20, height: 40 });
    expect(rotatedDimensions({ width: 40, height: 20 }, "180")).toEqual({ width: 40, height: 20 });
    expect(transformSchema.safeParse({ angle: "45" }).success).toBe(false);
    expect(compressSchema.safeParse({ ...config, targetKiB: -1 }).success).toBe(false);
    expect(compressSchema.safeParse({ ...config, format: "image/png" }).success).toBe(false);
  });
});

describe("bounded compression selection", () => {
  it("allows a target-only conversion to grow a tiny input while meeting the byte ceiling", async () => {
    const encode = vi.fn(async () => blob(500));
    expect((await compressImage(100, { ...config, targetKiB: 1, targetOnly: true }, encode)).size).toBe(500);
    expect(encode).toHaveBeenCalledTimes(1);
    expect(compressSchema.safeParse({ ...config, targetOnly: true }).success).toBe(false);
    await expect(compressImage(100, { ...config, targetKiB: 0.1, targetOnly: true }, encode)).rejects.toThrow(/Could not reach/);
  });
  it("keeps the smallest tested output despite nonmonotonic encoder results", async () => {
    const sizes = [900, 800, 500, 650, 700, 600, 710, 900, 850];
    const encode = vi.fn(async () => blob(sizes.shift()!));
    const progress = vi.fn();
    expect((await compressImage(1000, config, encode, progress)).size).toBe(500);
    expect(encode).toHaveBeenCalledTimes(9);
    expect(progress).toHaveBeenLastCalledWith(1);
  });
  it("returns highest tested quality meeting a target without requiring an exact byte match", async () => {
    const sizes = [800, 700, 400];
    const encode = vi.fn(async () => blob(sizes.shift()!));
    expect((await compressImage(1000, { ...config, targetKiB: 0.5 }, encode)).size).toBe(400);
    expect(encode).toHaveBeenCalledTimes(3);
  });
  it("reports unreachable targets and refuses to claim a larger output is compressed", async () => {
    await expect(compressImage(1000, { ...config, targetKiB: 0.1 }, async () => blob(500))).rejects.toThrow(/Smallest result was 500/);
    await expect(compressImage(100, config, async () => blob(500))).rejects.toThrow(/No smaller output/);
  });
  it("bounds minimum-quality attempts and rejects wrong encoder formats", async () => {
    const encode = vi.fn(async () => blob(50));
    await compressImage(100, { ...config, quality: 0.1 }, encode);
    expect(encode).toHaveBeenCalledTimes(1);
    await expect(compressImage(100, config, async () => new Blob(["x"], { type: "image/png" }))).rejects.toThrow(/requested compression format/);
  });
});
