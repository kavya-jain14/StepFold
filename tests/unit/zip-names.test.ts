import { describe, expect, it } from "vitest";
import { uniqueZipNames } from "../../src/tools/zip/names";

describe("ZIP filenames", () => {
  it("preserves all files with deterministic case-insensitive collision handling", () => {
    expect(uniqueZipNames(["Photo.jpg", "photo.jpg", "photo (2).jpg", "photo.jpg"])).toEqual([
      "Photo.jpg", "photo (2).jpg", "photo (2) (2).jpg", "photo (3).jpg",
    ]);
  });
  it("removes unsafe paths and Windows-reserved names", () => {
    const names = uniqueZipNames(["../a.png", "CON.txt", "a\\b.png", "..", "x. ", "__proto__"]);
    expect(names).toEqual([".._a.png", "_CON.txt", "a_b.png", "file", "x", "__proto__"]);
    expect(names.every((name) => !/[\\/]/.test(name))).toBe(true);
  });
  it("normalizes Unicode and avoids long collision names", () => {
    expect(uniqueZipNames(["é.png", "e\u0301.png"])).toEqual(["é.png", "é (2).png"]);
    expect(uniqueZipNames(["x".repeat(255), "x".repeat(255), "🦊".repeat(120)]).every((name) => new TextEncoder().encode(name).length < 255)).toBe(true);
  });
});
