/// <reference lib="webworker" />
import type { DigestRequest, DigestResponse } from "./digest.protocol";

const worker = self as unknown as DedicatedWorkerGlobalScope;

worker.onmessage = async ({ data }: MessageEvent<DigestRequest>) => {
  let response: DigestResponse;
  try {
    const hash = await crypto.subtle.digest("SHA-256", data.bytes);
    response = {
      ok: true,
      hex: Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    };
  } catch {
    response = { ok: false, message: "Worker could not calculate the digest." };
  }
  worker.postMessage(response);
};
