/// <reference lib="webworker" />
import { zipSync, type Zippable } from "fflate";
import { WorkflowError } from "../core/errors";
import { MAX_ZIP_ENTRIES, MAX_ZIP_INPUT_BYTES, MAX_ZIP_OUTPUT_BYTES } from "../tools/zip/limits";
import type { ZipRequest } from "../tools/zip/zip.protocol";
import type { TaskReply } from "./task.protocol";

const worker = self as unknown as DedicatedWorkerGlobalScope;

async function archive({ entries }: ZipRequest): Promise<Blob> {
  if (!entries.length || entries.length > MAX_ZIP_ENTRIES || entries.reduce((total, entry) => total + entry.blob.size, 0) > MAX_ZIP_INPUT_BYTES) {
    throw new WorkflowError("RESOURCE_LIMIT", "ZIP entry count or byte limit exceeded.");
  }
  const files: Zippable = Object.create(null);
  for (const [index, entry] of entries.entries()) {
    if (!entry.name || /[\\/]/.test(entry.name) || entry.name === "." || entry.name === ".." ||
        Object.hasOwn(files, entry.name)) throw new WorkflowError("INVALID_ARTIFACT", "Unsafe or duplicate ZIP entry name.");
    files[entry.name] = new Uint8Array(await entry.blob.arrayBuffer());
    const progress: TaskReply<Blob> = { type: "progress", fraction: 0.8 * (index + 1) / entries.length };
    worker.postMessage(progress);
  }
  // Already compressed image formats gain little from deflate. Store method avoids extra CPU and allocation.
  const result = zipSync(files, { level: 0 });
  if (result.byteLength > MAX_ZIP_OUTPUT_BYTES) throw new WorkflowError("RESOURCE_LIMIT", "ZIP archive exceeds 64 MiB.");
  return new Blob([new Uint8Array(result)], { type: "application/zip" });
}

worker.onmessage = async ({ data }: MessageEvent<ZipRequest>) => {
  let reply: TaskReply<Blob>;
  try { reply = { type: "result", value: await archive(data) }; }
  catch (error) {
    reply = {
      type: "error", code: error instanceof WorkflowError ? error.code : "TOOL_FAILED",
      message: error instanceof WorkflowError ? error.message : "ZIP generation failed.",
    };
  }
  worker.postMessage(reply);
};
