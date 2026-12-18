import type { ImageMime } from "./formats";

export type ImageOperation =
  | { readonly type: "resize"; readonly maxWidth: number; readonly maxHeight: number; readonly allowUpscale: boolean; readonly quality: number }
  | { readonly type: "convert"; readonly format: ImageMime; readonly quality: number };

export interface ImageRequest {
  readonly blob: Blob;
  readonly operation: ImageOperation;
}
