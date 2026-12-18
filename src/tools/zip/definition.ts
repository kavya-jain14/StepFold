import { z } from "zod";
import type { ToolDefinition } from "../../core";
import { WorkflowError } from "../../core/errors";
import { runWorkerTask } from "../../workers/task-client";
import { MAX_ZIP_ENTRIES, MAX_ZIP_INPUT_BYTES, MAX_ZIP_OUTPUT_BYTES } from "./limits";
import { uniqueZipNames } from "./names";
import type { ZipRequest } from "./zip.protocol";

export const zipSchema = z.strictObject({
  filename: z.string().trim().min(5).max(120)
    .refine((name) => name.toLowerCase().endsWith(".zip") && name === uniqueZipNames([name])[0], "Use a safe, portable .zip filename.")
    .default("stepfold.zip").describe("Archive filename"),
});
export type ZipConfig = z.infer<typeof zipSchema>;

export const zipTool: ToolDefinition<ZipConfig> = {
  id: "create-zip", name: "Create ZIP", description: "Bundle files into a single downloadable ZIP archive.",
  accepts: "*", produces: ["zip"], schema: zipSchema,
  defaultConfig: { filename: "stepfold.zip" },
  async execute(inputs, config, context) {
    if (!inputs.length || inputs.length > MAX_ZIP_ENTRIES || inputs.reduce((total, input) => total + input.size, 0) > MAX_ZIP_INPUT_BYTES) {
      throw new WorkflowError("RESOURCE_LIMIT", "ZIP supports up to 50 files and 48 MiB of input data.");
    }
    const names = uniqueZipNames(inputs.map((input) => input.name));
    const entries = inputs.map((input, index) => ({ name: names[index]!, blob: context.read(input.id) }));
    const result = await runWorkerTask<ZipRequest, Blob>(
      () => new Worker(new URL("../../workers/zip.worker.ts", import.meta.url), { type: "module" }),
      { entries }, context.signal, context.reportProgress,
    );
    if (!(result instanceof Blob) || result.type !== "application/zip" || !result.size || result.size > MAX_ZIP_OUTPUT_BYTES) {
      throw new WorkflowError("INVALID_OUTPUT", "ZIP worker returned an invalid archive.");
    }
    context.reportProgress(1);
    return [{ name: config.filename, blob: result }];
  },
};
