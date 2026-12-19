import { WorkflowError } from "../../core/errors";
import { isImageMime, MAX_IMAGE_BYTES } from "../image/formats";
import { PDF_LIMITS, type PdfInput, type PdfOperation } from "./config";

export function validatePdfBatch(inputs: readonly PdfInput[], type: PdfOperation["type"]): void {
  if (!inputs.length || inputs.length > PDF_LIMITS.maxFiles) {
    throw new WorkflowError("RESOURCE_LIMIT", "PDF operations accept between 1 and 50 input files.");
  }
  let total = 0;
  for (const input of inputs) {
    const maximum = type === "images" ? MAX_IMAGE_BYTES : PDF_LIMITS.maxFileBytes;
    if (!(input.blob instanceof Blob) || !input.blob.size) throw new WorkflowError("INVALID_ARTIFACT", `${input.name}: file is empty or unavailable.`);
    if (input.blob.size > maximum) throw new WorkflowError("RESOURCE_LIMIT", `${input.name}: file exceeds the ${maximum / 1024 / 1024} MiB limit.`);
    if (type === "images" ? !isImageMime(input.blob.type) : input.blob.type !== "application/pdf") {
      throw new WorkflowError("INCOMPATIBLE_INPUT", `${input.name}: ${type === "images" ? "only PNG, JPEG and WebP images are supported" : "expected a PDF file"}.`);
    }
    total += input.blob.size;
  }
  if (total > PDF_LIMITS.maxTotalBytes) throw new WorkflowError("RESOURCE_LIMIT", "PDF operation inputs exceed 48 MiB.");
}

export function validatePdfHeader(bytes: Uint8Array): void {
  const header = new TextDecoder("ascii").decode(bytes.subarray(0, 8));
  if (!/^%PDF-(?:1\.[0-7]|2\.0)/.test(header)) throw new WorkflowError("INVALID_ARTIFACT", "File contents do not start with a supported PDF header.");
  const tail = new TextDecoder("ascii").decode(bytes.subarray(Math.max(0, bytes.length - 1024))).trimEnd();
  if (!tail.endsWith("%%EOF")) throw new WorkflowError("INVALID_ARTIFACT", "PDF is incomplete or has unsupported trailing data.");
}
