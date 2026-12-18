import { z } from "zod";
import { WorkflowError } from "./errors";
import { TOOL_ID, type PreparedTool, type ToolRegistry, type JsonValue } from "./registry";
import type { ArtifactKind } from "./artifacts";

export const WORKFLOW_VERSION = 1;
export const MAX_WORKFLOW_JSON_LENGTH = 128 * 1024;
export const MAX_STEPS = 50;

const stepSchema = z.strictObject({
  id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  toolId: z.string().regex(TOOL_ID),
  config: z.json(),
});

const workflowSchema = z.strictObject({
  version: z.literal(WORKFLOW_VERSION),
  name: z.string().trim().min(1).max(120),
  steps: z.array(stepSchema).max(MAX_STEPS),
}).superRefine((workflow, context) => {
  const ids = new Set<string>();
  for (const [index, step] of workflow.steps.entries()) {
    if (ids.has(step.id)) context.addIssue({ code: "custom", path: ["steps", index, "id"], message: "Duplicate step ID." });
    ids.add(step.id);
  }
});

export type WorkflowDefinition = z.infer<typeof workflowSchema>;
export type WorkflowStep = WorkflowDefinition["steps"][number];

export interface PlannedStep {
  readonly id: string;
  readonly tool: PreparedTool;
}

/** Bound depth and structure before recursive schema parsing. Reject non-JSON objects, accessors and cycles. */
export function assertWorkflowJson(value: unknown): asserts value is JsonValue {
  let nodes = 0;
  let characters = 0;
  function walk(item: unknown, depth: number): void {
    if (++nodes > 20_000 || depth > 32) throw new WorkflowError("INVALID_WORKFLOW", "Workflow is too complex.");
    if (typeof item === "string") {
      characters += item.length;
      if (characters > MAX_WORKFLOW_JSON_LENGTH) throw new WorkflowError("INVALID_WORKFLOW", "Workflow definition is too large.");
      return;
    }
    if (item === null || typeof item === "boolean") return;
    if (typeof item === "number" && Number.isFinite(item)) return;
    if (typeof item !== "object" || item === null ||
        (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null)) {
      throw new WorkflowError("INVALID_WORKFLOW", "Workflow must contain only JSON data.");
    }
    const descriptors = Object.getOwnPropertyDescriptors(item);
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (Array.isArray(item) && key === "length") continue;
      characters += key.length;
      if (characters > MAX_WORKFLOW_JSON_LENGTH) throw new WorkflowError("INVALID_WORKFLOW", "Workflow definition is too large.");
      if (!descriptor.enumerable || !("value" in descriptor) || ["__proto__", "constructor", "prototype"].includes(key)) {
        throw new WorkflowError("INVALID_WORKFLOW", "Workflow contains an unsupported property.");
      }
      if (Array.isArray(item) && !/^(0|[1-9]\d*)$/.test(key)) throw new WorkflowError("INVALID_WORKFLOW", "Invalid array property.");
      walk(descriptor.value, depth + 1);
    }
    if (Object.getOwnPropertySymbols(item).length > 0 ||
        (Array.isArray(item) && Object.keys(item).length !== item.length)) {
      throw new WorkflowError("INVALID_WORKFLOW", "Workflow contains invalid JSON data.");
    }
  }
  walk(value, 0);
  if (JSON.stringify(value).length > MAX_WORKFLOW_JSON_LENGTH) {
    throw new WorkflowError("INVALID_WORKFLOW", "Workflow definition is too large.");
  }
}

export function validateWorkflow(value: unknown, registry: ToolRegistry): WorkflowDefinition {
  return validateAndPrepare(value, registry).definition;
}

function validateAndPrepare(value: unknown, registry: ToolRegistry) {
  assertWorkflowJson(value);
  const parsed = workflowSchema.safeParse(value);
  if (!parsed.success) {
    throw new WorkflowError("INVALID_WORKFLOW", parsed.error.issues.map((issue) =>
      `${issue.path.join(".") || "workflow"}: ${issue.message}`).join("; "));
  }
  const steps: PlannedStep[] = parsed.data.steps.map((step) => {
    try {
      return { id: step.id, tool: registry.get(step.toolId).prepare(step.config) };
    } catch (error) {
      if (error instanceof WorkflowError) throw new WorkflowError(error.code, error.message, step.id, { cause: error });
      throw new WorkflowError("INVALID_CONFIG", "Tool configuration could not be validated.", step.id, { cause: error });
    }
  });
  return { definition: parsed.data, steps };
}

export function importWorkflow(json: string, registry: ToolRegistry): WorkflowDefinition {
  if (json.length > MAX_WORKFLOW_JSON_LENGTH) throw new WorkflowError("INVALID_WORKFLOW", "Workflow definition is too large.");
  let value: unknown;
  try { value = JSON.parse(json); }
  catch (cause) { throw new WorkflowError("INVALID_WORKFLOW", "Workflow is not valid JSON.", undefined, { cause }); }
  return validateWorkflow(value, registry);
}

export function exportWorkflow(value: unknown, registry: ToolRegistry): string {
  return JSON.stringify(validateWorkflow(value, registry));
}

/** Conservative preflight: all possible predecessor kinds must be accepted. */
export function planWorkflow(value: unknown, registry: ToolRegistry, inputKinds: readonly ArtifactKind[]): readonly PlannedStep[] {
  const { steps } = validateAndPrepare(value, registry);
  if (steps.length === 0) throw new WorkflowError("INVALID_WORKFLOW", "Add at least one operation before executing.");
  let kinds = new Set(inputKinds);
  for (const step of steps) {
    const { accepts, produces, name } = step.tool.metadata;
    if (accepts !== "*" && [...kinds].some((kind) => !accepts.includes(kind))) {
      throw new WorkflowError("INCOMPATIBLE_INPUT", `${name} cannot accept all input artifact types.`, step.id);
    }
    if (produces !== "preserve") kinds = new Set(produces);
  }
  return steps;
}
