import type { ErrorCode } from "../core/errors";

export type TaskReply<Result> =
  | { readonly type: "progress"; readonly fraction: number }
  | { readonly type: "result"; readonly value: Result }
  | { readonly type: "error"; readonly code: ErrorCode; readonly message: string };
