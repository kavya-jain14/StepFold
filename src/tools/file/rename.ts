import { z } from "zod";
import type { ToolDefinition } from "../../core";
import { checkCancelled, WorkflowError } from "../../core/errors";
import { uniqueZipNames } from "../zip/names";

export const renameSchema = z.strictObject({
  pattern: z.string().trim().min(1).max(120).refine((value) => {
    const literal = value.replace(/\{(?:name|n)\}/g, "");
    return !/[{}\\/]/.test(literal) && !Array.from(literal).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
  }, "Only {name} and {n} placeholders are supported; no paths or control characters.").describe("Filename pattern ({name}, {n}; extension retained)"),
  start: z.number().int().min(0).max(999999).default(1).describe("Starting number"),
  digits: z.number().int().min(1).max(6).default(3).describe("Minimum number digits"),
});
export type RenameConfig = z.infer<typeof renameSchema>;

export function renameFiles(names: readonly string[], raw: RenameConfig): readonly string[] {
  const config = renameSchema.parse(raw);
  return uniqueZipNames(names.map((name, index) => {
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";
    const serial = String(config.start + index).padStart(config.digits, "0");
    return config.pattern.replace(/\{(name|n)\}/g, (_, token: string) => token === "name" ? stem : serial) + extension;
  }));
}
export const renameTool: ToolDefinition<RenameConfig> = {
  id: "file-rename", name: "Batch rename", description: "Rename files with {name} and {n}, keeping their contents and extensions. Names are made portable and collisions receive numeric suffixes.",
  accepts: "*", produces: "preserve", schema: renameSchema,
  defaultConfig: { pattern: "{name}-{n}", start: 1, digits: 3 },
  async execute(inputs, config, context) {
    checkCancelled(context.signal);
    if (!inputs.length || inputs.length > 50) throw new WorkflowError("RESOURCE_LIMIT", "Batch rename supports 1–50 files.");
    const names = renameFiles(inputs.map(({ name }) => name), config);
    return inputs.map((input, index) => {
      checkCancelled(context.signal);
      const blob = context.read(input.id);
      context.reportProgress((index + 1) / inputs.length);
      return { name: names[index]!, blob };
    });
  },
};
