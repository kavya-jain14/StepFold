import type { PDFDocument, PDFPage } from "pdf-lib";
import type { ArtifactDraft } from "../../core";
import { checkCancelled, WorkflowError } from "../../core/errors";
import { inspectImage } from "../image/formats";
import { uniqueZipNames } from "../zip/names";
import { PDF_LIMITS, pageOrder, pdfOperationSchema, pdfOutputName, type PdfInput, type PdfRequest } from "./config";
import { validatePdfBatch, validatePdfHeader } from "./validation";

export interface PdfProcessingContext {
  readonly signal: AbortSignal;
  reportProgress(fraction: number): void;
  /** Browser adapter decodes/re-encodes images, applying orientation and keeping alpha. */
  normalizeImage?(blob: Blob): Promise<Blob>;
}

/** Shared processing logic; invoked in a worker in the app, directly in correctness tests. */
export async function processPdf(request: PdfRequest, context: PdfProcessingContext): Promise<readonly ArtifactDraft[]> {
  const { signal } = context;
  checkCancelled(signal);
  const operation = pdfOperationSchema.parse(request.operation);
  validatePdfBatch(request.inputs, operation.type);
  const lib = await import("pdf-lib");
  checkCancelled(signal);
  const report = (value: number) => { checkCancelled(signal); context.reportProgress(value); };
  let totalPages = 0;
  let savedBytes = 0;
  const outputs: ArtifactDraft[] = [];

  function claimPages(count: number) {
    totalPages += count;
    if (!count || totalPages > PDF_LIMITS.maxPages) {
      throw new WorkflowError("RESOURCE_LIMIT", "PDF operations support 1–100 pages in total.");
    }
  }
  async function save(document: PDFDocument, name: string) {
    checkCancelled(signal);
    if (outputs.length >= PDF_LIMITS.maxOutputs) throw new WorkflowError("RESOURCE_LIMIT", "Splitting would create more than 50 output files. Increase pages per output.");
    const bytes = await document.save({ addDefaultPage: false, updateFieldAppearances: false });
    checkCancelled(signal);
    savedBytes += bytes.length;
    if (savedBytes > PDF_LIMITS.maxOutputBytes) throw new WorkflowError("RESOURCE_LIMIT", "PDF outputs exceed 48 MiB.");
    outputs.push({ name, blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }) });
  }
  async function load(input: PdfInput): Promise<PDFDocument> {
    try {
      checkCancelled(signal);
      const bytes = new Uint8Array(await input.blob.arrayBuffer());
      validatePdfHeader(bytes);
      const doc = await lib.PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
      checkCancelled(signal);
      // V1 supports ordinary page documents. Reject interactive forms instead of silently breaking them.
      if (doc.catalog.has(lib.PDFName.of("AcroForm"))) {
        throw new WorkflowError("INVALID_ARTIFACT", "Interactive or signed PDFs are not supported. Export a flattened, unsigned copy first.");
      }
      claimPages(doc.getPageCount());
      return doc;
    } catch (cause) {
      if (cause instanceof WorkflowError) throw new WorkflowError(cause.code, `${input.name}: ${cause.message}`, undefined, { cause });
      // pdf-lib 1.x transpiled Error subclasses do not reliably preserve instanceof.
      if (cause instanceof Error && cause.message === new lib.EncryptedPDFError().message) {
        throw new WorkflowError("INVALID_ARTIFACT", `${input.name}: encrypted PDFs are not supported. Supply an unencrypted copy.`);
      }
      throw new WorkflowError("INVALID_ARTIFACT", `${input.name}: could not read this PDF.`, undefined, { cause });
    }
  }
  async function copy(target: PDFDocument, source: PDFDocument, indices: readonly number[]): Promise<void> {
    checkCancelled(signal);
    const pages = await target.copyPages(source, [...indices]);
    checkCancelled(signal);
    pages.forEach((page: PDFPage) => target.addPage(page));
  }

  if (operation.type === "images") {
    const { filename, pageSize, margin } = operation.config;
    if (!context.normalizeImage) throw new WorkflowError("TOOL_FAILED", "Browser image normalization is unavailable.");
    // Inspect all input dimensions before raster decoding any file.
    let pixels = 0;
    for (const input of request.inputs) {
      checkCancelled(signal);
      const info = inspectImage(new Uint8Array(await input.blob.arrayBuffer()), input.blob.type);
      pixels += info.width * info.height;
      if (pixels > PDF_LIMITS.maxImagePixels) throw new WorkflowError("RESOURCE_LIMIT", "Images-to-PDF exceeds the 32-megapixel aggregate limit.");
    }
    const document = await lib.PDFDocument.create();
    let normalizedBytes = 0;
    for (const [index, input] of request.inputs.entries()) {
      checkCancelled(signal);
      try {
        const blob = await context.normalizeImage(input.blob);
        checkCancelled(signal);
        normalizedBytes += blob.size;
        if (normalizedBytes > PDF_LIMITS.maxTotalBytes) throw new WorkflowError("RESOURCE_LIMIT", "Normalized images exceed 48 MiB.");
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const info = inspectImage(bytes, blob.type);
        if (info.mime !== "image/png" && info.mime !== "image/jpeg") throw new WorkflowError("INVALID_OUTPUT", "Expected a normalized PNG or JPEG.");
        const embedded = info.mime === "image/jpeg" ? await document.embedJpg(bytes) : await document.embedPng(bytes);
        const size = pageSize === "a4" ? lib.PageSizes.A4 : pageSize === "letter" ? lib.PageSizes.Letter : [embedded.width + 2 * margin, embedded.height + 2 * margin];
        const width = size[0]!, height = size[1]!;
        const scale = Math.min(1, (width - 2 * margin) / embedded.width, (height - 2 * margin) / embedded.height);
        const drawWidth = embedded.width * scale, drawHeight = embedded.height * scale;
        const page = document.addPage([width, height]);
        page.drawImage(embedded, { x: (width - drawWidth) / 2, y: (height - drawHeight) / 2, width: drawWidth, height: drawHeight });
        // Flush embedded image buffers incrementally to avoid retaining all encoder inputs.
        await embedded.embed();
        report(0.9 * (index + 1) / request.inputs.length);
      } catch (cause) {
        if (cause instanceof WorkflowError) throw new WorkflowError(cause.code, `${input.name}: ${cause.message}`, undefined, { cause });
        throw new WorkflowError("INVALID_ARTIFACT", `${input.name}: could not embed this image.`, undefined, { cause });
      }
    }
    await save(document, filename);
  } else if (operation.type === "merge") {
    const result = await lib.PDFDocument.create();
    for (const [index, input] of request.inputs.entries()) {
      const doc = await load(input);
      await copy(result, doc, doc.getPageIndices());
      report(0.9 * (index + 1) / request.inputs.length);
    }
    await save(result, operation.config.filename);
  } else {
    for (const [index, input] of request.inputs.entries()) {
      const source = await load(input);
      const count = source.getPageCount();
      if (operation.type === "reorder") {
        const order = pageOrder(operation.config.order, count);
        const result = await lib.PDFDocument.create();
        await copy(result, source, order);
        await save(result, pdfOutputName(input.name, "-reordered"));
      } else {
        const size = operation.config.pagesPerFile;
        if (outputs.length + Math.ceil(count / size) > PDF_LIMITS.maxOutputs) {
          throw new WorkflowError("RESOURCE_LIMIT", "Splitting would create more than 50 output files. Increase pages per output.");
        }
        for (let first = 0; first < count; first += size) {
          const last = Math.min(first + size, count);
          const indices = Array.from({ length: last - first }, (_, i) => first + i);
          const result = await lib.PDFDocument.create();
          await copy(result, source, indices);
          const suffix = first + 1 === last ? `-page-${first + 1}` : `-pages-${first + 1}-${last}`;
          await save(result, pdfOutputName(input.name, suffix));
          report(0.9 * (index + last / count) / request.inputs.length);
        }
      }
      report(0.9 * (index + 1) / request.inputs.length);
    }
  }
  report(1);
  const names = uniqueZipNames(outputs.map(({ name }) => name));
  return outputs.map((output, index) => ({ ...output, name: names[index]! }));
}
