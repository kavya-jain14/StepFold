// Smoke-test protocol only; not a registered product tool.
export interface DigestRequest {
  bytes: ArrayBuffer;
}

export type DigestResponse =
  | { ok: true; hex: string }
  | { ok: false; message: string };
