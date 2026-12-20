import type { ImageMime } from "./formats";
import type { CropConfig, TransformConfig, StripConfig, CompressConfig } from "./operations";

export type ImageOperation =
  | { readonly type: "resize"; readonly maxWidth: number; readonly maxHeight: number; readonly allowUpscale: boolean; readonly quality: number }
  | { readonly type: "convert"; readonly format: ImageMime; readonly quality: number }
  | ({ readonly type: "crop" } & CropConfig)
  | ({ readonly type: "transform" } & TransformConfig)
  | ({ readonly type: "strip" } & StripConfig)
  | ({ readonly type: "compress" } & CompressConfig);

export interface ImageRequest {
  readonly blob: Blob;
  readonly operation: ImageOperation;
}
