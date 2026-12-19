import { z } from "zod";
import { WorkflowError } from "../../core/errors";
import { uniqueZipNames } from "../zip/names";

export const PDF_LIMITS = Object.freeze({
  maxFiles: 50,
  maxFileBytes: 24 * 1024 * 1024,
  maxTotalBytes: 48 * 1024 * 1024,
  maxPages: 100,
  maxOutputs: 50,
  maxOutputBytes: 48 * 1024 * 1024,
  maxImagePixels: 32 * 1024 * 1024,
});

const filename = z.string().trim().min(5).max(120).refine(
  (name) => name.toLowerCase().endsWith(".pdf") && uniqueZipNames([name])[0] === name,
  "Use a safe, portable .pdf filename.",
);
export const mergePdfSchema = z.strictObject({
  filename: filename.default("merged.pdf").describe("Output PDF filename"),
});
export const splitPdfSchema = z.strictObject({
  pagesPerFile: z.number().int().min(1).max(PDF_LIMITS.maxPages).default(1).describe("Pages per output PDF"),
});
export const reorderPdfSchema = z.strictObject({
  order: z.string().trim().min(1).max(600)
    .refine((value) => value === "reverse" || /^[1-9]\d*(\s*,\s*[1-9]\d*)*$/.test(value), 'Use "reverse" or comma-separated page numbers, e.g. 3,1,2.')
    .default("reverse").describe('Page order ("reverse" or e.g. 3,1,2)'),
});
export const imagesToPdfSchema = z.strictObject({
  filename: filename.default("images.pdf").describe("Output PDF filename"),
  pageSize: z.enum(["image", "a4", "letter"]).default("a4").describe("Page size"),
  margin: z.number().min(0).max(72).default(24).describe("Page margin (points)"),
});

export const pdfOperationSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("merge"), config: mergePdfSchema }),
  z.strictObject({ type: z.literal("split"), config: splitPdfSchema }),
  z.strictObject({ type: z.literal("reorder"), config: reorderPdfSchema }),
  z.strictObject({ type: z.literal("images"), config: imagesToPdfSchema }),
]);
export type PdfOperation = z.infer<typeof pdfOperationSchema>;
export interface PdfInput { readonly name: string; readonly blob: Blob }
export interface PdfRequest { readonly inputs: readonly PdfInput[]; readonly operation: PdfOperation }

export function pageOrder(order: string, count: number): readonly number[] {
  const checked = reorderPdfSchema.parse({ order }).order;
  if (checked === "reverse") return Array.from({ length: count }, (_, i) => count - 1 - i);
  const pages = checked.split(",").map((value) => Number(value.trim()));
  if (pages.length !== count || new Set(pages).size !== count || pages.some((value) => !Number.isSafeInteger(value) || value < 1 || value > count)) {
    throw new WorkflowError("INVALID_CONFIG", `Page order must include each page from 1 to ${count} exactly once.`);
  }
  return pages.map((value) => value - 1);
}

export function pdfOutputName(original: string, suffix: string): string {
  const stem = original.replace(/\.pdf$/i, "");
  return uniqueZipNames([`${stem.slice(0, 160)}${suffix}.pdf`])[0]!;
}
