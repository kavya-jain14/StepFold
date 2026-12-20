import { checkCancelled, WorkflowError } from "../../core/errors";
import { inspectImage, isImageMime, MAX_IMAGE_BYTES } from "../../tools/image/formats";

export const canPreviewImage = isImageMime;
export interface ImagePreview {
  readonly url: string;
  readonly width: number;
  readonly height: number;
  dispose(): void;
}
/** A preview owns its URL independently of download URLs. Never accepts HTML/SVG/PDF. */
export async function createImagePreview(blob: Blob, signal: AbortSignal): Promise<ImagePreview> {
  checkCancelled(signal);
  if (!canPreviewImage(blob.type)) throw new WorkflowError("INVALID_ARTIFACT", "Preview is available only for static PNG, JPEG and WebP images.");
  if (blob.size > MAX_IMAGE_BYTES) throw new WorkflowError("RESOURCE_LIMIT", "Preview image exceeds 32 MiB.");
  const info = inspectImage(new Uint8Array(await blob.arrayBuffer()), blob.type);
  checkCancelled(signal);
  const url = URL.createObjectURL(blob);
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener("abort", dispose);
    URL.revokeObjectURL(url);
  };
  signal.addEventListener("abort", dispose, { once: true });
  return { url, width: info.width, height: info.height, dispose };
}
