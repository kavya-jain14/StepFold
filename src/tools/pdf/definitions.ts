import type { z } from "zod";
import type { Artifact, ArtifactDraft, ToolContext, ToolDefinition } from "../../core";
import { WorkflowError } from "../../core/errors";
import { runWorkerTask } from "../../workers/task-client";
import { imagesToPdfSchema, mergePdfSchema, PDF_LIMITS, reorderPdfSchema, splitPdfSchema, type PdfOperation, type PdfRequest } from "./config";
import { validatePdfBatch } from "./validation";

async function execute(inputs: readonly Artifact[], operation: PdfOperation, context: ToolContext): Promise<readonly ArtifactDraft[]> {
  const files = inputs.map((input) => ({ name: input.name, blob: context.read(input.id) }));
  validatePdfBatch(files, operation.type);
  const outputs = await runWorkerTask<PdfRequest, readonly ArtifactDraft[]>(
    () => new Worker(new URL("../../workers/pdf.worker.ts", import.meta.url), { type: "module" }),
    { inputs: files, operation }, context.signal, context.reportProgress,
  );
  if (!Array.isArray(outputs) || !outputs.length || outputs.length > PDF_LIMITS.maxOutputs ||
      outputs.some((output) => !(output.blob instanceof Blob) || output.blob.type !== "application/pdf" || !output.blob.size) ||
      outputs.reduce((sum, output) => sum + output.blob.size, 0) > PDF_LIMITS.maxOutputBytes) {
    throw new WorkflowError("INVALID_OUTPUT", "PDF worker returned invalid outputs.");
  }
  return outputs;
}

export const imagesToPdfTool: ToolDefinition<z.infer<typeof imagesToPdfSchema>> = {
  id: "images-to-pdf", name: "Images to PDF",
  description: "Create one PDF from static PNG, JPEG or WebP images, one page per image in input order.",
  accepts: ["image"], produces: ["pdf"], schema: imagesToPdfSchema,
  defaultConfig: { filename: "images.pdf", pageSize: "a4", margin: 24 },
  execute: (inputs, config, context) => execute(inputs, { type: "images", config }, context),
};
export const mergePdfTool: ToolDefinition<z.infer<typeof mergePdfSchema>> = {
  id: "pdf-merge", name: "Merge PDFs",
  description: "Combine basic, unencrypted PDFs in input order. Document-level bookmarks and metadata are not preserved.",
  accepts: ["pdf"], produces: ["pdf"], schema: mergePdfSchema,
  defaultConfig: { filename: "merged.pdf" },
  execute: (inputs, config, context) => execute(inputs, { type: "merge", config }, context),
};
export const splitPdfTool: ToolDefinition<z.infer<typeof splitPdfSchema>> = {
  id: "pdf-split", name: "Split PDF",
  description: "Split each basic PDF into consecutive groups of pages. Choose the number of pages per output.",
  accepts: ["pdf"], produces: ["pdf"], schema: splitPdfSchema,
  defaultConfig: { pagesPerFile: 1 },
  execute: (inputs, config, context) => execute(inputs, { type: "split", config }, context),
};
export const reorderPdfTool: ToolDefinition<z.infer<typeof reorderPdfSchema>> = {
  id: "pdf-reorder", name: "Reorder PDF pages",
  description: 'Reverse each basic PDF or provide every page number exactly once, e.g. 3,1,2.',
  accepts: ["pdf"], produces: ["pdf"], schema: reorderPdfSchema,
  defaultConfig: { order: "reverse" },
  execute: (inputs, config, context) => execute(inputs, { type: "reorder", config }, context),
};
