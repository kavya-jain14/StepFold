import { z } from "zod";
import { WorkflowError } from "../../core/errors";
import { assertDimensions, type Dimensions } from "./formats";

const quality = z.number().min(0.1).max(1).default(0.9).describe("Encoding quality (JPEG/WebP)");
export const cropSchema = z.strictObject({
  x: z.number().min(0).max(100).describe("Left (%)"),
  y: z.number().min(0).max(100).describe("Top (%)"),
  width: z.number().positive().max(100).describe("Crop width (%)"),
  height: z.number().positive().max(100).describe("Crop height (%)"),
  quality,
}).refine((c) => c.x + c.width <= 100 && c.y + c.height <= 100, "Crop must fit inside the image.");
export const transformSchema = z.strictObject({
  angle: z.enum(["0", "90", "180", "270"]).describe("Clockwise rotation (degrees)"),
  flipHorizontal: z.boolean().default(false).describe("Flip horizontally after rotation"),
  flipVertical: z.boolean().default(false).describe("Flip vertically after rotation"),
  quality,
});
export const stripSchema = z.strictObject({ quality });
export const compressSchema = z.strictObject({
  format: z.enum(["image/jpeg", "image/webp"]).describe("Compression format"),
  quality: z.number().min(0.1).max(1).default(0.9).describe("Maximum encoding quality"),
  targetKiB: z.number().min(0).max(32768).default(0).describe("Target KiB (0 = smallest tested output)"),
  targetOnly: z.boolean().optional().describe("Accept any output within the target, even if larger than the input"),
}).refine((config) => !config.targetOnly || config.targetKiB > 0, "Target-only mode requires a positive size limit.");
export type CropConfig = z.infer<typeof cropSchema>;
export type TransformConfig = z.infer<typeof transformSchema>;
export type StripConfig = z.infer<typeof stripSchema>;
export type CompressConfig = z.infer<typeof compressSchema>;

/** Coordinates refer to the orientation-corrected raster, not raw EXIF dimensions. */
export function cropRectangle(source: Dimensions, config: CropConfig) {
  assertDimensions(source.width, source.height);
  const crop = cropSchema.parse(config);
  const x = Math.floor(source.width * crop.x / 100);
  const y = Math.floor(source.height * crop.y / 100);
  const width = Math.floor(source.width * (crop.x + crop.width) / 100) - x;
  const height = Math.floor(source.height * (crop.y + crop.height) / 100) - y;
  if (!width || !height) throw new WorkflowError("INVALID_CONFIG", "Crop is smaller than one pixel for this image.");
  return { x, y, ...assertDimensions(width, height) };
}
export function rotatedDimensions(source: Dimensions, angle: TransformConfig["angle"]): Dimensions {
  return angle === "90" || angle === "270" ? { width: source.height, height: source.width } : source;
}
