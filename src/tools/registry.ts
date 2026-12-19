import { createToolRegistry } from "../core";
import { convertTool, resizeTool } from "./image/definitions";
import { imagesToPdfTool, mergePdfTool, splitPdfTool, reorderPdfTool } from "./pdf/definitions";
import { zipTool } from "./zip/definition";

/** Browser composition root. Only implemented tools are registered. */
export function createBrowserToolRegistry() {
  const registry = createToolRegistry();
  registry.register(resizeTool);
  registry.register(convertTool);
  registry.register(zipTool);
  registry.register(imagesToPdfTool);
  registry.register(mergePdfTool);
  registry.register(splitPdfTool);
  registry.register(reorderPdfTool);
  return registry;
}
