import type { DigestRequest, DigestResponse } from "./digest.protocol";

/** Tests module worker bundling, transferable buffers, and result handling. */
export function verifyWorker(): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./digest.worker.ts", import.meta.url), { type: "module" });
    const cleanup = () => {
      clearTimeout(timeout);
      worker.terminate();
    };
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Worker timed out."));
    }, 5_000);
    worker.onmessage = ({ data }: MessageEvent<DigestResponse>) => {
      cleanup();
      if (data.ok) resolve(data.hex);
      else reject(new Error(data.message));
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error("Worker failed to initialize or execute."));
    };
    worker.onmessageerror = () => {
      cleanup();
      reject(new Error("Worker response could not be decoded."));
    };
    const bytes = new TextEncoder().encode("abc").buffer;
    const request: DigestRequest = { bytes };
    try {
      worker.postMessage(request, [bytes]);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
