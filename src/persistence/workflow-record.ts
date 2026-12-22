import { z } from "zod";
import { assertWorkflowJson, type ToolRegistry, type WorkflowDefinition } from "../core";
import { validateReusableWorkflow } from "../features/workflow-library/serialization";

export const WORKFLOW_DATABASE = "stepfold-workflows";
export const WORKFLOW_STORE = "workflows";
export const DATABASE_VERSION = 1;
export const MAX_SAVED_WORKFLOWS = 100;
export interface SavedWorkflow {
  readonly storageVersion: 1;
  readonly id: string;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly workflow: WorkflowDefinition;
}
const envelope = z.strictObject({
  storageVersion: z.literal(1), id: z.uuid(), revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(), workflow: z.unknown(),
});
export function parseSavedWorkflow(value: unknown, registry: ToolRegistry): SavedWorkflow {
  // Validate the envelope without recursively parsing untrusted workflow content in Zod.
  const record = envelope.parse(value);
  assertWorkflowJson(record.workflow);
  const workflow = validateReusableWorkflow(record.workflow, registry);
  if (Date.parse(record.updatedAt) < Date.parse(record.createdAt)) throw new Error("Invalid saved workflow timestamps.");
  return { ...record, workflow };
}
