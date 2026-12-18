import { z } from "zod";
import type { Artifact, ArtifactDraft, ToolContext, ToolDefinition } from "../../core";
import { checkCancelled, WorkflowError } from "../../core/errors";
import { runWorkerTask } from "../../workers/task-client";
import {
  IMAGE_MIMES, imageOutputName, isImageMime, MAX_BATCH_FILES, MAX_BATCH_INPUT_BYTES,
  MAX_BATCH_OUTPUT_BYTES, MAX_IMAGE_BYTES, MAX_RESIZE_SIDE,
} from "./formats";
import type { ImageOperation, ImageRequest } from "./image.protocol";

export const resizeSchema = z.strictObject({
  maxWidth: z.number().int().min(1).max(MAX_RESIZE_SIDE).describe("Maximum width"),
  maxHeight: z.number().int().min(1).max(MAX_RESIZE_SIDE).describe("Maximum height"),
  allowUpscale: z.boolean().default(false).describe("Allow upscaling"),
  quality: z.number().min(0.1).max(1).default(0.9).describe("Encoding quality (JPEG/WebP)"),
});
export const convertSchema = z.strictObject({
  format: z.enum(IMAGE_MIMES).describe("Output format"),
  quality: z.number().min(0.1).max(1).default(0.9).describe("Encoding quality (JPEG/WebP)"),
});
export type ResizeConfig = z.infer<typeof resizeSchema>;
export type ConvertConfig = z.infer<typeof convertSchema>;

export function validateImageBatch(inputs: readonly Pick<Artifact, "name" | "mimeType" | "size">[]): void {
  if (!inputs.length || inputs.length > MAX_BATCH_FILES) {
    throw new WorkflowError("RESOURCE_LIMIT", `Select between 1 and ${MAX_BATCH_FILES} images.`);
  }
  let total = 0;
  for (const input of inputs) {
    if (!isImageMime(input.mimeType)) throw new WorkflowError("INVALID_ARTIFACT", `${input.name}: only PNG, JPEG and WebP are supported.`);
    if (!input.size) throw new WorkflowError("INVALID_ARTIFACT", `${input.name}: image is empty.`);
    if (input.size > MAX_IMAGE_BYTES) throw new WorkflowError("RESOURCE_LIMIT", `${input.name}: image exceeds 32 MiB.`);
    total += input.size;
  }
  if (total > MAX_BATCH_INPUT_BYTES) throw new WorkflowError("RESOURCE_LIMIT", "Selected images exceed 96 MiB in total.");
}

async function processBatch(inputs: readonly Artifact[], operation: ImageOperation, context: ToolContext): Promise<readonly ArtifactDraft[]> {
  validateImageBatch(inputs);
  const outputs: ArtifactDraft[] = [];
  let bytes = 0;
  for (const [index, input] of inputs.entries()) {
    checkCancelled(context.signal);
    try {
      const result = await runWorkerTask<ImageRequest, Blob>(
        () => new Worker(new URL("../../workers/image.worker.ts", import.meta.url), { type: "module" }),
        { blob: context.read(input.id), operation }, context.signal,
      );
      const expected = operation.type === "convert" ? operation.format : input.mimeType;
      if (!(result instanceof Blob) || result.type !== expected || !isImageMime(result.type) || !result.size) {
        throw new WorkflowError("INVALID_OUTPUT", "Image worker returned an unexpected format or empty output.");
      }
      bytes += result.size;
      if (bytes > MAX_BATCH_OUTPUT_BYTES) throw new WorkflowError("RESOURCE_LIMIT", "Processed images exceed the 48 MiB batch output limit.");
      outputs.push({ name: imageOutputName(input.name, result.type), blob: result });
      context.reportProgress((index + 1) / inputs.length);
    } catch (cause) {
      if (cause instanceof WorkflowError) throw new WorkflowError(cause.code, `${input.name}: ${cause.message}`, undefined, { cause });
      throw new WorkflowError("TOOL_FAILED", `${input.name}: image processing failed.`, undefined, { cause });
    }
  }
  return outputs;
}

export const resizeTool: ToolDefinition<ResizeConfig> = {
  id: "image-resize", name: "Resize image", description: "Fit static PNG, JPEG or WebP images within an aspect-ratio-preserving bounding box.",
  accepts: ["image"], produces: ["image"], schema: resizeSchema,
  defaultConfig: { maxWidth: 800, maxHeight: 800, allowUpscale: false, quality: 0.9 },
  execute: (inputs, config, context) => processBatch(inputs, { type: "resize", ...config }, context),
};

export const convertTool: ToolDefinition<ConvertConfig> = {
  id: "image-convert", name: "Convert image", description: "Re-encode static images as PNG, JPEG or WebP.",
  accepts: ["image"], produces: ["image"], schema: convertSchema,
  defaultConfig: { format: "image/webp", quality: 0.9 },
  execute: (inputs, config, context) => processBatch(inputs, { type: "convert", ...config }, context),
};
