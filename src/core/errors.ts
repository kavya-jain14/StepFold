export type ErrorCode =
  | "INVALID_WORKFLOW" | "UNKNOWN_TOOL" | "INVALID_CONFIG"
  | "INVALID_ARTIFACT" | "MISSING_ARTIFACT" | "RESOURCE_LIMIT"
  | "INCOMPATIBLE_INPUT" | "INVALID_OUTPUT" | "TOOL_FAILED" | "CANCELLED" | "WORKFLOW_BUSY";

export class WorkflowError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly stepId?: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "WorkflowError";
  }
}

/** Tools should call this between bounded units of work. */
export function checkCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new WorkflowError("CANCELLED", "Workflow was cancelled.");
}
