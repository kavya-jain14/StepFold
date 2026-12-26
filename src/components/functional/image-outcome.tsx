"use client";
import { useState } from "react";
import type { Artifact, WorkflowDefinition } from "../../core";
import { imageGoalSchema, imageTargetWorkflow } from "../../features/workflow/outcomes";
import { isImageMime } from "../../tools/image/formats";
import { validateImageBatch } from "../../tools/image/definitions";

export function ImageOutcome({ inputs, disabled, hasSteps, onApply }: {
  inputs: readonly Artifact[]; disabled: boolean; hasSteps: boolean; onApply(workflow: WorkflowDefinition): void;
}) {
  const [target, setTarget] = useState("50");
  const [format, setFormat] = useState("image/jpeg");
  const [resize, setResize] = useState(false);
  const [side, setSide] = useState("800");
  const parsed = imageGoalSchema.safeParse({ targetKB: Number(target), format, resize, maxSide: Number(side) });
  let unavailable = "";
  if (!inputs.length) unavailable = "Drop your files to see available outcomes.";
  else if (inputs.some(({ mimeType }) => !isImageMime(mimeType))) unavailable = "Image size targets support static PNG, JPEG and WebP only. Use Customize steps for other files or mixed batches.";
  else {
    try { validateImageBatch(inputs); }
    catch (cause) { unavailable = cause instanceof Error ? cause.message : "These images cannot be processed."; }
  }
  return <section className="image-outcome" aria-labelledby="outcome-title">
    <p className="eyebrow">Choose your result</p>
    <h3 id="outcome-title">Make each image fit a size limit</h3>
    {unavailable ? <p>{unavailable}</p> : <>
      <div className="outcome-presets" aria-label="Image size presets">
        {[50, 200, 1000].map((kb) => <button type="button" key={kb} disabled={disabled} aria-pressed={target === String(kb)} onClick={() => setTarget(String(kb))}>{kb === 50 ? "Form photo · 50 KB" : kb === 200 ? "Small image · 200 KB" : "Email image · 1 MB"}</button>)}
      </div>
      <div className="outcome-fields">
        <label>Maximum size per image (KB)<input type="number" min="1" max="32768" step="any" value={target} disabled={disabled} onChange={(event) => setTarget(event.target.value)} /></label>
        <label>Result format<select value={format} disabled={disabled} onChange={(event) => setFormat(event.target.value)}><option value="image/jpeg">JPEG · widely accepted</option><option value="image/webp">WebP · supports transparency</option></select></label>
        <label className="resize-choice"><input type="checkbox" checked={resize} disabled={disabled} onChange={(event) => setResize(event.target.checked)} /> Also resize to help reach the limit</label>
        {resize && <label>Maximum long edge (px)<input type="number" min="1" max="4096" value={side} disabled={disabled} onChange={(event) => setSide(event.target.value)} /></label>}
      </div>
      <p className="fine-print">1 KB = 1,000 bytes. The limit applies to each file, not the total batch. Presets are size suggestions, not a guarantee of a particular site’s requirements.</p>
      <p>Quality may decrease as the target gets smaller. Exact size is unknown until encoding. {format === "image/jpeg" ? "JPEG replaces transparency with white." : "WebP preserves transparency; check whether your destination accepts it."} Image processing removes source metadata.</p>
      <p>We’ll {resize ? `fit within ${side || "…"} × ${side || "…"} pixels without upscaling, then ` : ""}encode at up to nine quality levels and keep the highest tested quality that fits. If none fits, we’ll report a failure; try a smaller long edge or a larger size limit.</p>
      {!parsed.success && <p role="alert">Enter a size from 1 to 32,768 KB and a whole-number long edge from 1 to 4,096 pixels.</p>}
      <button type="button" className="primary-action" disabled={disabled || !parsed.success} onClick={() => { if (parsed.success) onApply(imageTargetWorkflow(parsed.data)); }}>Prepare size-target workflow</button>
      <p className="fine-print">{hasSteps ? "Preparing replaces the current steps and clears results; original uploads stay available." : "Review the prepared steps before running. Nothing runs automatically."} Changing these options takes effect only when you prepare again.</p>
    </>}
  </section>;
}
