import { WorkflowError } from "../../core/errors";

export const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;
export type ImageMime = typeof IMAGE_MIMES[number];

export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 16 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 8192;
export const MAX_RESIZE_SIDE = 4096;
export const MAX_BATCH_FILES = 50;
export const MAX_BATCH_INPUT_BYTES = 96 * 1024 * 1024;
export const MAX_BATCH_OUTPUT_BYTES = 48 * 1024 * 1024;

export interface Dimensions { readonly width: number; readonly height: number }
export interface ImageInfo extends Dimensions { readonly mime: ImageMime }

export function isImageMime(value: string): value is ImageMime {
  return (IMAGE_MIMES as readonly string[]).includes(value);
}

export function assertDimensions(width: number, height: number): Dimensions {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new WorkflowError("INVALID_ARTIFACT", "Image dimensions are invalid.");
  }
  if (width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE || width * height > MAX_IMAGE_PIXELS) {
    throw new WorkflowError("RESOURCE_LIMIT", "Image exceeds the 8192px side or 16-megapixel decoding limit.");
  }
  return { width, height };
}

/** Aspect-ratio-preserving bounding-box resize, never crops. */
export function fitDimensions(source: Dimensions, maximum: Dimensions, allowUpscale = false): Dimensions {
  assertDimensions(source.width, source.height);
  assertDimensions(maximum.width, maximum.height);
  const scale = Math.min(maximum.width / source.width, maximum.height / source.height, allowUpscale ? Infinity : 1);
  return assertDimensions(Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)));
}

const extensions: Record<ImageMime, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp" };

export function imageOutputName(original: string, mime: ImageMime): string {
  const extension = extensions[mime];
  const dot = original.lastIndexOf(".");
  const stem = dot > 0 ? original.slice(0, dot) : original;
  return (stem.slice(0, 255 - extension.length) || "image") + extension;
}

function invalid(message = "Image header is malformed or unsupported."): never {
  throw new WorkflowError("INVALID_ARTIFACT", message);
}
function ascii(bytes: Uint8Array, offset: number, code: string): boolean {
  return Array.from(code).every((char, i) => bytes[offset + i] === char.charCodeAt(0));
}

function pngSize(bytes: Uint8Array, view: DataView): Dimensions {
  if (bytes.length < 33 || view.getUint32(8) !== 13 || !ascii(bytes, 12, "IHDR")) invalid();
  const size = assertDimensions(view.getUint32(16), view.getUint32(20));
  let cursor = 8;
  let foundData = false;
  while (cursor + 12 <= bytes.length) {
    const length = view.getUint32(cursor);
    const next = cursor + 12 + length;
    if (next > bytes.length) invalid();
    if (ascii(bytes, cursor + 4, "acTL")) invalid("Animated PNG is not supported.");
    if (ascii(bytes, cursor + 4, "IDAT")) foundData = true;
    if (ascii(bytes, cursor + 4, "IEND")) {
      if (length !== 0 || !foundData || next !== bytes.length) invalid();
      return size;
    }
    cursor = next;
  }
  return invalid("PNG is incomplete.");
}

const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
function jpegSize(bytes: Uint8Array, view: DataView): Dimensions {
  let cursor = 2;
  while (cursor < bytes.length) {
    if (bytes[cursor++] !== 0xff) invalid();
    while (bytes[cursor] === 0xff) cursor++;
    const marker = bytes[cursor++];
    if (marker === undefined || marker === 0xda || marker === 0xd9 || marker === 0x00) invalid();
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (cursor + 2 > bytes.length) invalid();
    const length = view.getUint16(cursor);
    if (length < 2 || cursor + length > bytes.length) invalid();
    if (SOF.has(marker)) {
      if (length < 8) invalid();
      return assertDimensions(view.getUint16(cursor + 5), view.getUint16(cursor + 3));
    }
    cursor += length;
  }
  return invalid("JPEG frame header not found.");
}

function uint24(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16);
}
function webpSize(bytes: Uint8Array, view: DataView): Dimensions {
  if (bytes.length < 20 || view.getUint32(4, true) + 8 !== bytes.length) invalid();
  let cursor = 12;
  let canvas: Dimensions | undefined;
  let frame: Dimensions | undefined;
  while (cursor + 8 <= bytes.length) {
    const length = view.getUint32(cursor + 4, true);
    const start = cursor + 8;
    const next = start + length + (length % 2);
    if (next > bytes.length) invalid();
    if (ascii(bytes, cursor, "ANIM") || ascii(bytes, cursor, "ANMF")) invalid("Animated WebP is not supported.");
    if (ascii(bytes, cursor, "VP8X")) {
      if (length !== 10 || canvas) invalid();
      if ((bytes[start]! & 0x02) !== 0) invalid("Animated WebP is not supported.");
      canvas = assertDimensions(uint24(bytes, start + 4) + 1, uint24(bytes, start + 7) + 1);
    } else if (ascii(bytes, cursor, "VP8 ")) {
      if (length < 10 || frame || bytes[start + 3] !== 0x9d || bytes[start + 4] !== 0x01 || bytes[start + 5] !== 0x2a) invalid();
      frame = assertDimensions(view.getUint16(start + 6, true) & 0x3fff, view.getUint16(start + 8, true) & 0x3fff);
    } else if (ascii(bytes, cursor, "VP8L")) {
      if (length < 5 || frame || bytes[start] !== 0x2f) invalid();
      const bits = view.getUint32(start + 1, true);
      frame = assertDimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    cursor = next;
  }
  if (cursor !== bytes.length || !frame || (canvas && (canvas.width !== frame.width || canvas.height !== frame.height))) invalid();
  return frame;
}

/** Bounded header inspection before the browser decoder allocates a raster. Not a full codec validator. */
export function inspectImage(bytes: Uint8Array, declaredMime: string): ImageInfo {
  if (!isImageMime(declaredMime)) invalid("Only PNG, JPEG and WebP images are supported.");
  if (bytes.length > MAX_IMAGE_BYTES) throw new WorkflowError("RESOURCE_LIMIT", "Image exceeds the 32 MiB input limit.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let mime: ImageMime;
  let size: Dimensions;
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, "PNG\r\n\x1a\n")) {
    mime = "image/png";
    size = pngSize(bytes, view);
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    mime = "image/jpeg";
    size = jpegSize(bytes, view);
  } else if (bytes.length >= 12 && ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) {
    mime = "image/webp";
    size = webpSize(bytes, view);
  } else {
    return invalid("File contents do not match a supported image format.");
  }
  if (mime !== declaredMime) invalid("File contents do not match the declared image type.");
  return { mime, ...size };
}
