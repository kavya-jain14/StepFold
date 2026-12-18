/// <reference lib="webworker" />
import { WorkflowError } from "../core/errors";
import { assertDimensions, fitDimensions, inspectImage, MAX_BATCH_OUTPUT_BYTES, MAX_IMAGE_BYTES } from "../tools/image/formats";
import type { ImageRequest } from "../tools/image/image.protocol";
import type { TaskReply } from "./task.protocol";

const worker = self as unknown as DedicatedWorkerGlobalScope;

async function processImage({ blob, operation }: ImageRequest): Promise<Blob> {
  if (blob.size > MAX_IMAGE_BYTES) throw new WorkflowError("RESOURCE_LIMIT", "Image exceeds the 32 MiB input limit.");
  const info = inspectImage(new Uint8Array(await blob.arrayBuffer()), blob.type);
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas === "undefined") {
    throw new WorkflowError("TOOL_FAILED", "This browser does not support worker-based image processing.");
  }
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" }); }
  catch (cause) { throw new WorkflowError("INVALID_ARTIFACT", "The browser could not decode this image.", undefined, { cause }); }
  try {
    const source = assertDimensions(bitmap.width, bitmap.height);
    const dimensions = operation.type === "resize"
      ? fitDimensions(source, { width: operation.maxWidth, height: operation.maxHeight }, operation.allowUpscale)
      : source;
    const format = operation.type === "resize" ? info.mime : operation.format;
    const canvas = new OffscreenCanvas(dimensions.width, dimensions.height);
    try {
      const context = canvas.getContext("2d");
      if (!context) throw new WorkflowError("TOOL_FAILED", "Unable to allocate an image canvas.");
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      // JPEG has no alpha channel. Composite onto white intentionally instead of losing alpha unpredictably.
      if (format === "image/jpeg") {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, dimensions.width, dimensions.height);
      }
      context.drawImage(bitmap, 0, 0, dimensions.width, dimensions.height);
      const result = await canvas.convertToBlob({ type: format, quality: operation.quality });
      if (result.type !== format || !result.size) {
        throw new WorkflowError("INVALID_OUTPUT", "The browser did not encode the requested image format.");
      }
      if (result.size > MAX_IMAGE_BYTES || result.size > MAX_BATCH_OUTPUT_BYTES) {
        throw new WorkflowError("RESOURCE_LIMIT", "Encoded image exceeds the processing size limit.");
      }
      return result;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    bitmap.close();
  }
}

worker.onmessage = async ({ data }: MessageEvent<ImageRequest>) => {
  let reply: TaskReply<Blob>;
  try { reply = { type: "result", value: await processImage(data) }; }
  catch (error) {
    reply = {
      type: "error", code: error instanceof WorkflowError ? error.code : "TOOL_FAILED",
      message: error instanceof WorkflowError ? error.message : "Image processing failed.",
    };
  }
  worker.postMessage(reply);
};
