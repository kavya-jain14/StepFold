import { WORKFLOW_VERSION, type WorkflowDefinition } from "../../core";
import { convertTool, resizeTool, type ConvertConfig, type ResizeConfig } from "../../tools/image/definitions";
import { zipTool, type ZipConfig } from "../../tools/zip/definition";

/** Temporary vertical slice; this definition uses the same general engine as future workflows. */
export function imageZipWorkflow(resize: ResizeConfig, convert: ConvertConfig, zip: ZipConfig): WorkflowDefinition {
  return {
    version: WORKFLOW_VERSION, name: "Resize, convert and ZIP",
    steps: [
      { id: "resize", toolId: resizeTool.id, config: { ...resize } },
      { id: "convert", toolId: convertTool.id, config: { ...convert } },
      { id: "zip", toolId: zipTool.id, config: { ...zip } },
    ],
  };
}
