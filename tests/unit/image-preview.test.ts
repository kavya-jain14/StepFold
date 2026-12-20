import { afterEach, describe, expect, it, vi } from "vitest";
import { canPreviewImage, createImagePreview } from "../../src/features/preview/image-preview";
// Real one-pixel PNG; header inspection and browser decoding are covered separately.
const png = () => new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64")], { type: "image/png" });
afterEach(() => vi.restoreAllMocks());
describe("owned image previews", () => {
  it("creates an independent URL and revokes exactly once on abort/dispose", async () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const controller = new AbortController();
    const preview = await createImagePreview(png(), controller.signal);
    expect(preview).toMatchObject({ width: 1, height: 1, url: "blob:preview" });
    controller.abort(); preview.dispose();
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:preview");
  });
  it("does not allocate URLs for unsupported, malformed or cancelled inputs", async () => {
    const create = vi.spyOn(URL, "createObjectURL");
    expect(canPreviewImage("image/svg+xml")).toBe(false);
    expect(canPreviewImage("application/pdf")).toBe(false);
    await expect(createImagePreview(new Blob(["<svg/>"], { type: "image/svg+xml" }), new AbortController().signal)).rejects.toThrow(/only for static/);
    await expect(createImagePreview(new Blob(["bad"], { type: "image/png" }), new AbortController().signal)).rejects.toThrow();
    const c = new AbortController(); c.abort();
    await expect(createImagePreview(png(), c.signal)).rejects.toMatchObject({ code: "CANCELLED" });
    expect(create).not.toHaveBeenCalled();
  });
  it("drops asynchronous reads that finish after cancellation", async () => {
    const input = png();
    const bytes = await input.arrayBuffer();
    let finish!: (buffer: ArrayBuffer) => void;
    vi.spyOn(input, "arrayBuffer").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const create = vi.spyOn(URL, "createObjectURL");
    const c = new AbortController();
    const pending = createImagePreview(input, c.signal);
    c.abort(); finish(bytes);
    await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
    expect(create).not.toHaveBeenCalled();
  });
});
