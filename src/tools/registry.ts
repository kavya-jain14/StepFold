import { createToolRegistry } from "../core";
import { convertTool, resizeTool } from "./image/definitions";
import { zipTool } from "./zip/definition";

/** Browser composition root. Only implemented tools are registered. */
export function createBrowserToolRegistry() {
  const registry = createToolRegistry();
  registry.register(resizeTool);
  registry.register(convertTool);
  registry.register(zipTool);
  return registry;
}
