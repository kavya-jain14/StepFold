/// <reference lib="webworker" />
import type { ArtifactDraft } from "../core";
import { WorkflowError } from "../core/errors";
import { processImage } from "../tools/image/processing";
import { processPdf } from "../tools/pdf/processing";
import type { PdfRequest } from "../tools/pdf/config";
import type { TaskReply } from "./task.protocol";

const worker = self as unknown as DedicatedWorkerGlobalScope;
worker.onmessage = async ({ data }: MessageEvent<PdfRequest>) => {
  let reply: TaskReply<readonly ArtifactDraft[]>;
  try {
    const value = await processPdf(data, {
      // The owner terminates this worker on user cancellation/timeout, interrupting pdf-lib too.
      signal: new AbortController().signal,
      reportProgress(fraction) { worker.postMessage({ type: "progress", fraction } satisfies TaskReply<never>); },
      normalizeImage: (blob) => processImage({
        blob, operation: { type: "convert", format: blob.type === "image/jpeg" ? "image/jpeg" : "image/png", quality: 0.92 },
      }),
    });
    reply = { type: "result", value };
  } catch (error) {
    reply = { type: "error", code: error instanceof WorkflowError ? error.code : "TOOL_FAILED",
      message: error instanceof WorkflowError ? error.message : "PDF processing failed." };
  }
  worker.postMessage(reply);
};
