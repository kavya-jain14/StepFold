/// <reference lib="webworker" />
import { WorkflowError } from "../core/errors";
import { processImage } from "../tools/image/processing";
import type { ImageRequest } from "../tools/image/image.protocol";
import type { TaskReply } from "./task.protocol";

const worker = self as unknown as DedicatedWorkerGlobalScope;

worker.onmessage = async ({ data }: MessageEvent<ImageRequest>) => {
  let reply: TaskReply<Blob>;
  try { reply = { type: "result", value: await processImage(data, (fraction) => worker.postMessage({ type: "progress", fraction } satisfies TaskReply<never>)) }; }
  catch (error) {
    reply = {
      type: "error", code: error instanceof WorkflowError ? error.code : "TOOL_FAILED",
      message: error instanceof WorkflowError ? error.message : "Image processing failed.",
    };
  }
  worker.postMessage(reply);
};
