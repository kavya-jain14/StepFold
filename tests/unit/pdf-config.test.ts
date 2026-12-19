import { describe, expect, it } from "vitest";
import { imagesToPdfSchema, mergePdfSchema, pageOrder, reorderPdfSchema, splitPdfSchema } from "../../src/tools/pdf/config";
import { validatePdfBatch, validatePdfHeader } from "../../src/tools/pdf/validation";

describe("PDF configuration and input bounds", () => {
  it("uses validated defaults and refuses unsafe output names or invalid split sizes", () => {
    expect(mergePdfSchema.parse({})).toEqual({ filename: "merged.pdf" });
    expect(splitPdfSchema.parse({})).toEqual({ pagesPerFile: 1 });
    expect(imagesToPdfSchema.parse({})).toEqual({ filename: "images.pdf", pageSize: "a4", margin: 24 });
    expect(mergePdfSchema.safeParse({ filename: "../x.pdf" }).success).toBe(false);
    expect(mergePdfSchema.safeParse({ filename: "output.zip" }).success).toBe(false);
    expect(splitPdfSchema.safeParse({ pagesPerFile: 0 }).success).toBe(false);
    expect(splitPdfSchema.safeParse({ pagesPerFile: 101 }).success).toBe(false);
    expect(splitPdfSchema.safeParse({ pagesPerFile: 1.5 }).success).toBe(false);
    expect(imagesToPdfSchema.safeParse({ margin: 300 }).success).toBe(false);
  });
  it("accepts reverse or a full unique one-based permutation", () => {
    expect(pageOrder("reverse", 3)).toEqual([2, 1, 0]);
    expect(pageOrder("3, 1, 2", 3)).toEqual([2, 0, 1]);
    for (const order of ["1,1,2", "1,2", "1,2,4", "99999999999999999999,2,3"]) {
      expect(() => pageOrder(order, 3)).toThrow();
    }
    for (const order of ["0,1,2", "1-3", "1,,2", "1,2,", "all", ""]) {
      expect(reorderPdfSchema.safeParse({ order }).success).toBe(false);
    }
  });
  it("requires actual PDF header and final EOF marker", () => {
    const bytes = new TextEncoder();
    expect(() => validatePdfHeader(bytes.encode("%PDF-1.7\n%%EOF\n"))).not.toThrow();
    expect(() => validatePdfHeader(bytes.encode("file.pdf"))).toThrow(/header/);
    expect(() => validatePdfHeader(bytes.encode("%PDF-1.7\ntruncated"))).toThrow(/incomplete/);
  });
  it("rejects incompatible MIME, empty batches, oversized files and too many inputs before parsing", () => {
    const blob = new Blob(["%PDF-1.7\n%%EOF"], { type: "application/pdf" });
    expect(() => validatePdfBatch([], "merge")).toThrow();
    expect(() => validatePdfBatch(Array.from({ length: 51 }, () => ({ name: "x.pdf", blob })), "merge")).toThrow(/50/);
    expect(() => validatePdfBatch([{ name: "x.pdf", blob: new Blob(["file"], { type: "text/plain" }) }], "merge")).toThrow(/expected a PDF/);
    expect(() => validatePdfBatch([{ name: "x.pdf", blob: new Blob([new Uint8Array(25 * 1024 * 1024)], { type: "application/pdf" }) }], "merge")).toThrow(/24 MiB/);
    expect(() => validatePdfBatch([{ name: "x.pdf", blob }], "images")).toThrow(/PNG/);
  });
});
