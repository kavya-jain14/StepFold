export interface ZipEntry {
  readonly name: string;
  readonly blob: Blob;
}
export interface ZipRequest {
  readonly entries: readonly ZipEntry[];
}
