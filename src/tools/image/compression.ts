import { WorkflowError } from "../../core/errors";
import type { CompressConfig } from "./operations";

/** Sample a bounded quality range: encoders do not guarantee monotonic size or exact targets. */
export async function compressImage(
  sourceBytes: number, config: CompressConfig, encode: (quality: number) => Promise<Blob>,
  reportProgress: (fraction: number) => void = () => {},
): Promise<Blob> {
  const target = config.targetKiB * 1024;
  let smallest: Blob | undefined;
  const attempts = 9;
  for (let i = 0; i < attempts; i++) {
    const quality = config.quality - (config.quality - 0.1) * i / (attempts - 1);
    const result = await encode(quality);
    if (!result.size || result.type !== config.format) throw new WorkflowError("INVALID_OUTPUT", "The browser did not encode the requested compression format.");
    if (!smallest || result.size < smallest.size) smallest = result;
    reportProgress((i + 1) / attempts);
    // Target workflows promise a byte ceiling; ordinary compression also promises a reduction.
    if (target > 0 && result.size <= target && (config.targetOnly || result.size < sourceBytes)) return result;
    if (config.quality === 0.1) break;
  }
  if (target > 0 && smallest!.size > target) {
    throw new WorkflowError("TOOL_FAILED", `Could not reach ${target} bytes at the tested qualities. Smallest result was ${smallest!.size} bytes; dimensions were kept unchanged.`);
  }
  if (!config.targetOnly && smallest!.size >= sourceBytes) throw new WorkflowError("TOOL_FAILED", `No smaller output found. Smallest result was ${smallest!.size} bytes; original is ${sourceBytes} bytes. Try another format or resize first.`);
  return smallest!;
}
