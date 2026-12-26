import { z } from "zod";
import type { Artifact, ArtifactKind, ToolMetadata, ToolRegistry, WorkflowDefinition, WorkflowStep } from "../../core";
import { isImageMime } from "../../tools/image/formats";

export const imageGoalSchema = z.strictObject({
  targetKB: z.number().min(1).max(32768),
  format: z.enum(["image/jpeg", "image/webp"]),
  resize: z.boolean(),
  maxSide: z.number().int().min(1).max(4096),
});
export type ImageGoal = z.infer<typeof imageGoalSchema>;

/** Deterministic plan composed entirely of existing, locally executable tools. */
export function imageTargetWorkflow(value: ImageGoal): WorkflowDefinition {
  const goal = imageGoalSchema.parse(value);
  return {
    version: 1, name: `Images at most ${goal.targetKB} KB`,
    steps: [
      ...(goal.resize ? [{ id: "fit", toolId: "image-resize", config: { maxWidth: goal.maxSide, maxHeight: goal.maxSide, allowUpscale: false, quality: 0.9 } }] : []),
      { id: "target", toolId: "image-compress", config: { format: goal.format, quality: 0.9, targetKiB: goal.targetKB * 1000 / 1024, targetOnly: true } },
    ],
  };
}

/** Validate type flow independently of configuration drafts, which may still be edited. */
export function compatibleNextTools(registry: ToolRegistry, steps: readonly Readonly<WorkflowStep>[], inputs: readonly Artifact[]): readonly ToolMetadata[] {
  let kinds = new Set<ArtifactKind>(inputs.map(({ kind }) => kind));
  let supportedImages = inputs.every(({ kind, mimeType }) => kind !== "image" || isImageMime(mimeType));
  const accepts = (tool: ToolMetadata) => tool.accepts === "*" ||
    ([...kinds].every((kind) => tool.accepts !== "*" && tool.accepts.includes(kind)) &&
      (!kinds.has("image") || !tool.accepts.includes("image") || supportedImages));
  for (const step of steps) {
    const tool = registry.get(step.toolId).metadata;
    if (!accepts(tool)) return [];
    if (tool.produces !== "preserve") {
      kinds = new Set(tool.produces);
      supportedImages = true;
    }
  }
  return registry.list().map(({ metadata }) => metadata).filter(accepts);
}

export function finalImageTarget(steps: readonly Readonly<WorkflowStep>[]): number | null {
  const last = steps.at(-1);
  if (last?.toolId !== "image-compress") return null;
  const config = last.config;
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  return typeof config.targetKiB === "number" && Number.isFinite(config.targetKiB) && config.targetKiB > 0 ? config.targetKiB * 1024 : null;
}

export function compressionOrderWarning(steps: readonly Readonly<WorkflowStep>[]): boolean {
  const compression = steps.findIndex(({ toolId }) => toolId === "image-compress");
  return compression !== -1 && steps.slice(compression + 1).some(({ toolId }) => toolId !== "file-rename");
}
