import { exportWorkflow, importWorkflow, planWorkflow, validateWorkflow, WorkflowError, type ToolRegistry, type WorkflowDefinition } from "../../core";

export const MAX_WORKFLOW_FILE_BYTES = 512 * 1024;
export function validateReusableWorkflow(value: unknown, registry: ToolRegistry): WorkflowDefinition {
  const workflow = validateWorkflow(value, registry);
  if (workflow.steps.length) planWorkflow(workflow, registry, []);
  return workflow;
}
export function serializeWorkflow(value: unknown, registry: ToolRegistry): string {
  return exportWorkflow(validateReusableWorkflow(value, registry), registry);
}
export async function readWorkflowFile(file: Blob, registry: ToolRegistry): Promise<WorkflowDefinition> {
  if (!file.size || file.size > MAX_WORKFLOW_FILE_BYTES) throw new WorkflowError("INVALID_WORKFLOW", "Workflow JSON must be nonempty and no larger than 512 KiB.");
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
  catch (cause) { throw new WorkflowError("INVALID_WORKFLOW", "Workflow JSON could not be read as UTF-8.", undefined, { cause }); }
  return validateReusableWorkflow(importWorkflow(text, registry), registry);
}
