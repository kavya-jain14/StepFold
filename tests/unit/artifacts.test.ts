import { describe, expect, it } from "vitest";
import { MemoryArtifactStore } from "../../src/core";

const draft = (name = "file.txt", data = "abc", type = "text/plain") => ({ name, blob: new Blob([data], { type }) });

describe("MemoryArtifactStore", () => {
  it("keeps immutable, serializable metadata separate from bytes", async () => {
    const store = new MemoryArtifactStore();
    const [artifact] = store.addMany([draft()]);
    expect(artifact).toMatchObject({ name: "file.txt", mimeType: "text/plain", kind: "file", size: 3 });
    expect(Object.isFrozen(artifact)).toBe(true);
    expect(JSON.parse(JSON.stringify(artifact))).not.toHaveProperty("blob");
    expect(await store.read(artifact!.id).text()).toBe("abc");
  });

  it("classifies MIME and defaults missing MIME to generic", () => {
    const store = new MemoryArtifactStore();
    expect(store.addMany([draft("a.png", "a", "image/png"), draft("a.pdf", "b", "application/pdf"), draft("a.zip", "c", "application/zip"), draft("a", "d", "")])
      .map((a) => [a.kind, a.mimeType])).toEqual([
      ["image", "image/png"], ["pdf", "application/pdf"], ["zip", "application/zip"], ["file", "application/octet-stream"],
    ]);
  });

  it.each(["../x", "a/b", "a\\b", ".", "..", "", "x\n.txt"])("rejects unsafe filenames: %s", (name) => {
    const store = new MemoryArtifactStore();
    expect(() => store.addMany([draft("ok"), draft(name)])).toThrow(expect.objectContaining({ code: "INVALID_ARTIFACT" }));
    expect(store.count).toBe(0);
  });

  it("enforces individual and total byte limits atomically", () => {
    const store = new MemoryArtifactStore({ maxFileBytes: 4, maxTotalBytes: 6, maxArtifacts: 5 });
    const [a] = store.addMany([draft()]);
    expect(() => store.addMany([draft("long", "abcde")])).toThrow(expect.objectContaining({ code: "RESOURCE_LIMIT" }));
    expect(() => store.addMany([draft("1"), draft("2")])).toThrow(expect.objectContaining({ code: "RESOURCE_LIMIT" }));
    expect(store.totalBytes).toBe(3);
    store.deleteMany([a!.id, a!.id, "unknown"]);
    expect(store.totalBytes).toBe(0);
    expect(() => store.get(a!.id)).toThrow(expect.objectContaining({ code: "MISSING_ARTIFACT" }));
  });

  it("limits count and clears resources", () => {
    const store = new MemoryArtifactStore({ maxFileBytes: 8, maxTotalBytes: 10, maxArtifacts: 1 });
    store.addMany([draft()]);
    expect(() => store.addMany([draft()])).toThrow(expect.objectContaining({ code: "RESOURCE_LIMIT" }));
    store.clear();
    expect(store.count).toBe(0);
    expect(store.totalBytes).toBe(0);
  });
});
