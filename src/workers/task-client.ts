import { checkCancelled, WorkflowError } from "../core/errors";
import type { TaskReply } from "./task.protocol";

/** Each task owns a worker. Abort, failure, timeout and success all release it. */
export function runWorkerTask<Request, Result>(
  createWorker: () => Worker,
  request: Request,
  signal: AbortSignal,
  onProgress?: (fraction: number) => void,
  timeoutMs = 60_000,
): Promise<Result> {
  return new Promise((resolve, reject) => {
    checkCancelled(signal);
    const worker = createWorker();
    let finished = false;
    const finish = (callback: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      worker.terminate();
      callback();
    };
    const abort = () => finish(() => reject(new WorkflowError("CANCELLED", "Workflow was cancelled.")));
    const timer = setTimeout(() => finish(() => reject(new WorkflowError("TOOL_FAILED", "Processing timed out."))), timeoutMs);
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<TaskReply<Result>>) => {
      if (finished) return;
      switch (data?.type) {
        case "progress":
          try { onProgress?.(data.fraction); } catch { /* progress observer is non-critical */ }
          break;
        case "result":
          finish(() => resolve(data.value));
          break;
        case "error":
          finish(() => reject(new WorkflowError(data.code, data.message)));
          break;
        default:
          finish(() => reject(new WorkflowError("TOOL_FAILED", "Unexpected worker response.")));
      }
    };
    worker.onerror = () => finish(() => reject(new WorkflowError("TOOL_FAILED", "Browser processing worker failed.")));
    worker.onmessageerror = () => finish(() => reject(new WorkflowError("TOOL_FAILED", "Worker response could not be decoded.")));
    try {
      checkCancelled(signal);
      worker.postMessage(request);
    } catch (error) {
      finish(() => reject(error));
    }
  });
}
