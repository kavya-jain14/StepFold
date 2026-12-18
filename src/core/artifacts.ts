import { WorkflowError } from "./errors";

/** Classification describes artifacts, not whether a processing tool is available. */
export const ARTIFACT_KINDS = ["image", "pdf", "zip", "audio", "video", "document", "presentation", "spreadsheet", "file"] as const;
export type ArtifactKind = typeof ARTIFACT_KINDS[number];

const SPECIFIC_MIME_KINDS: Readonly<Record<string, ArtifactKind>> = Object.freeze({
  "application/pdf": "pdf",
  "application/zip": "zip",
  "application/x-zip-compressed": "zip",
  "application/msword": "document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "document",
  "application/vnd.oasis.opendocument.text": "document",
  "application/rtf": "document",
  "application/vnd.ms-powerpoint": "presentation",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "presentation",
  "application/vnd.oasis.opendocument.presentation": "presentation",
  "application/vnd.ms-excel": "spreadsheet",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "spreadsheet",
  "application/vnd.oasis.opendocument.spreadsheet": "spreadsheet",
  "text/csv": "spreadsheet",
});

/** Serializable, immutable metadata; never embeds Blob contents or object URLs. */
export interface Artifact {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly kind: ArtifactKind;
  readonly size: number;
}

export interface ArtifactDraft {
  readonly name: string;
  readonly blob: Blob;
}

export interface ArtifactLimits {
  readonly maxFileBytes: number;
  readonly maxTotalBytes: number;
  readonly maxArtifacts: number;
}

export const DEFAULT_LIMITS: ArtifactLimits = Object.freeze({
  maxFileBytes: 64 * 1024 * 1024,
  maxTotalBytes: 256 * 1024 * 1024,
  maxArtifacts: 200,
});

export interface ArtifactStore {
  addMany(drafts: readonly ArtifactDraft[]): readonly Artifact[];
  get(id: string): Artifact;
  read(id: string): Blob;
  deleteMany(ids: readonly string[]): void;
}

export function classifyMime(mimeType: string): ArtifactKind {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return Object.hasOwn(SPECIFIC_MIME_KINDS, mime) ? SPECIFIC_MIME_KINDS[mime]! : "file";
}

function describe(draft: ArtifactDraft, maxFileBytes: number): Omit<Artifact, "id"> {
  if (!draft || typeof draft.name !== "string" || !draft.name.trim() || draft.name.length > 255 ||
      /[\\/]/.test(draft.name) || Array.from(draft.name).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) || draft.name === "." || draft.name === "..") {
    throw new WorkflowError("INVALID_ARTIFACT", "Invalid artifact filename.");
  }
  if (!(draft.blob instanceof Blob)) throw new WorkflowError("INVALID_ARTIFACT", "Artifact data must be a Blob.");
  if (draft.blob.size > maxFileBytes) {
    throw new WorkflowError("RESOURCE_LIMIT", "An artifact exceeds the per-file size limit.");
  }
  const mimeType = draft.blob.type || "application/octet-stream";
  if (!/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i.test(mimeType)) {
    throw new WorkflowError("INVALID_ARTIFACT", "Invalid artifact MIME type.");
  }
  return { name: draft.name, mimeType, kind: classifyMime(mimeType), size: draft.blob.size };
}

export class MemoryArtifactStore implements ArtifactStore {
  private readonly entries = new Map<string, { artifact: Artifact; blob: Blob }>();
  private bytes = 0;
  private readonly limits: ArtifactLimits;

  constructor(limits: ArtifactLimits = DEFAULT_LIMITS) {
    for (const value of [limits.maxFileBytes, limits.maxTotalBytes, limits.maxArtifacts]) {
      if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError("Artifact limits must be positive safe integers.");
    }
    this.limits = Object.freeze({ ...limits });
  }

  get totalBytes(): number { return this.bytes; }
  get count(): number { return this.entries.size; }

  /** All-or-nothing insertion. Logical byte accounting is intentionally conservative. */
  addMany(drafts: readonly ArtifactDraft[]): readonly Artifact[] {
    if (this.entries.size + drafts.length > this.limits.maxArtifacts) {
      throw new WorkflowError("RESOURCE_LIMIT", "Artifact count limit exceeded.");
    }
    const prepared = drafts.map((draft) => ({ blob: draft.blob, metadata: describe(draft, this.limits.maxFileBytes) }));
    const size = prepared.reduce((total, entry) => total + entry.metadata.size, 0);
    if (size > this.limits.maxTotalBytes - this.bytes) {
      throw new WorkflowError("RESOURCE_LIMIT", "Total artifact storage limit exceeded.");
    }
    const records = prepared.map(({ blob, metadata }) => ({
      blob,
      artifact: Object.freeze({ ...metadata, id: crypto.randomUUID() }),
    }));
    for (const record of records) this.entries.set(record.artifact.id, record);
    this.bytes += size;
    return records.map(({ artifact }) => artifact);
  }

  private entry(id: string) {
    const result = this.entries.get(id);
    if (!result) throw new WorkflowError("MISSING_ARTIFACT", "An artifact is no longer available.");
    return result;
  }

  get(id: string): Artifact { return this.entry(id).artifact; }
  read(id: string): Blob { return this.entry(id).blob; }

  deleteMany(ids: readonly string[]): void {
    for (const id of ids) {
      const record = this.entries.get(id);
      if (record) {
        this.bytes -= record.artifact.size;
        this.entries.delete(id);
      }
    }
  }

  clear(): void {
    this.entries.clear();
    this.bytes = 0;
  }
}
