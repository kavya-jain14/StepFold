import { WorkflowError } from "../../core/errors";
import { assertDimensions, fitDimensions, inspectImage, MAX_BATCH_OUTPUT_BYTES, MAX_IMAGE_BYTES } from "./formats";
import { compressImage } from "./compression";
import { cropRectangle, rotatedDimensions } from "./operations";
import type { ImageRequest } from "./image.protocol";

export async function processImage({ blob, operation }: ImageRequest, reportProgress: (fraction: number) => void = () => {}): Promise<Blob> {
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
    const crop = operation.type === "crop" ? cropRectangle(source, { x: operation.x, y: operation.y, width: operation.width, height: operation.height, quality: operation.quality }) : { x: 0, y: 0, ...source };
    const dimensions = operation.type === "resize"
      ? fitDimensions(source, { width: operation.maxWidth, height: operation.maxHeight }, operation.allowUpscale)
      : operation.type === "transform" ? rotatedDimensions(source, operation.angle) : crop;
    const format = operation.type === "convert" || operation.type === "compress" ? operation.format : info.mime;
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
      if (operation.type === "transform") {
        context.translate(dimensions.width / 2, dimensions.height / 2);
        context.scale(operation.flipHorizontal ? -1 : 1, operation.flipVertical ? -1 : 1);
        context.rotate(Number(operation.angle) * Math.PI / 180);
        context.drawImage(bitmap, -source.width / 2, -source.height / 2);
      } else {
        context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, dimensions.width, dimensions.height);
      }
      const encode = (quality: number) => canvas.convertToBlob({ type: format, quality });
      const result = operation.type === "compress"
        ? await compressImage(blob.size, operation, encode, reportProgress)
        : await encode(operation.quality);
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

