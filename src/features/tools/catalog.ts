import type { ToolMetadata, ToolRegistry, WorkflowDefinition } from "../../core";
import { validateReusableWorkflow } from "../workflow-library/serialization";

export function toolCatalog(registry: ToolRegistry): readonly ToolMetadata[] {
  return registry.list().map(({ metadata }) => metadata);
}
export function searchTools(catalog: readonly ToolMetadata[], query: string): readonly ToolMetadata[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return catalog.filter((tool) => {
    const text = `${tool.name} ${tool.description} ${tool.id} ${tool.accepts === "*" ? "files" : tool.accepts.join(" ")}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
export function standaloneWorkflow(registry: ToolRegistry, id: string): WorkflowDefinition {
  const tool = registry.get(id);
  return validateReusableWorkflow({ version: 1, name: tool.metadata.name, steps: [{ id: "operation", toolId: id, config: tool.createDefaultConfig() }] }, registry);
}
