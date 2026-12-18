"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { MemoryArtifactStore, WorkflowEngine, WorkflowError, type ExecutionEvent } from "../../../core";
import { imageZipWorkflow } from "../../../features/pipeline/image-zip";
import { createBrowserToolRegistry } from "../../../tools/registry";
import { convertSchema, resizeSchema, validateImageBatch } from "../../../tools/image/definitions";
import { IMAGE_MIMES, MAX_RESIZE_SIDE } from "../../../tools/image/formats";
import { zipSchema } from "../../../tools/zip/definition";

interface Download { readonly url: string; readonly name: string; readonly size: number }

export default function PipelineSmoke() {
  const [status, setStatus] = useState("Select images.");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [download, setDownload] = useState<Download | null>(null);
  const controller = useRef<AbortController | null>(null);
  const outputUrl = useRef<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
      if (outputUrl.current) URL.revokeObjectURL(outputUrl.current);
      outputUrl.current = null;
    };
  }, []);

  function clearOutput() {
    if (outputUrl.current) URL.revokeObjectURL(outputUrl.current);
    outputUrl.current = null;
    setDownload(null);
  }

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controller.current) return;
    clearOutput();
    setError("");
    setProgress(0);
    setStatus("Validating inputs.");
    setRunning(true);
    const abort = new AbortController();
    controller.current = abort;
    const store = new MemoryArtifactStore();
    try {
      const data = new FormData(event.currentTarget);
      const files = data.getAll("images").filter((value): value is File => value instanceof File && Boolean(value.name));
      validateImageBatch(files.map((file) => ({ name: file.name, mimeType: file.type, size: file.size })));
      const resize = resizeSchema.parse({
        maxWidth: Number(data.get("width")), maxHeight: Number(data.get("height")),
        allowUpscale: data.get("upscale") === "on",
      });
      const convert = convertSchema.parse({ format: data.get("format"), quality: Number(data.get("quality")) });
      const zip = zipSchema.parse({ filename: data.get("filename") });
      const inputs = store.addMany(files.map((file) => ({ name: file.name, blob: file })));
      const registry = createBrowserToolRegistry();
      const definition = imageZipWorkflow(resize, convert, zip);
      const engine = new WorkflowEngine(registry, store);
      function update(event: ExecutionEvent) {
        if (!mounted.current) return;
        if (event.type === "step-start" || event.type === "step-progress" || event.type === "step-complete") {
          const step = definition.steps[event.index]!;
          setStatus(registry.get(step.toolId).metadata.name);
          setProgress((event.index + event.progress) / event.totalSteps);
        }
      }
      const result = await engine.execute({ workflow: definition, inputIds: inputs.map(({ id }) => id), signal: abort.signal, onEvent: update });
      if (!mounted.current || abort.signal.aborted) return;
      const archive = result.outputs[0]!;
      const url = URL.createObjectURL(store.read(archive.id));
      outputUrl.current = url;
      setDownload({ url, name: archive.name, size: archive.size });
      setProgress(1);
      setStatus("Complete.");
    } catch (cause) {
      if (!mounted.current) return;
      if (cause instanceof WorkflowError && cause.code === "CANCELLED") {
        setStatus("Cancelled.");
      } else {
        setStatus("Failed.");
        setError(cause instanceof Error ? cause.message : "Unexpected processing error.");
      }
    } finally {
      store.clear();
      controller.current = null;
      if (mounted.current) setRunning(false);
    }
  }

  function reset() {
    clearOutput();
    setError("");
    setProgress(0);
    setStatus("Select images.");
  }

  return <main>
    <h1>Development pipeline check</h1>
    <form onSubmit={run} onReset={reset} onChange={reset}>
      <fieldset disabled={running}>
        <legend>Local image processing</legend>
        <p><label>Images <input name="images" type="file" multiple accept={IMAGE_MIMES.join(",")} required /></label></p>
        <p><label>Maximum width <input name="width" type="number" min={1} max={MAX_RESIZE_SIDE} defaultValue={800} required /></label></p>
        <p><label>Maximum height <input name="height" type="number" min={1} max={MAX_RESIZE_SIDE} defaultValue={800} required /></label></p>
        <p><label><input name="upscale" type="checkbox" /> Allow upscaling</label></p>
        <p><label>Output format <select name="format" defaultValue="image/webp">
          <option value="image/png">PNG</option><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option>
        </select></label></p>
        <p><label>Encoding quality (JPEG/WebP) <input name="quality" type="number" min={0.1} max={1} step={0.05} defaultValue={0.9} required /></label></p>
        <p><label>Archive filename <input name="filename" defaultValue="stepfold.zip" maxLength={120} required /></label></p>
        <button type="submit">Run pipeline</button>{" "}
        <button type="reset">Reset</button>
      </fieldset>
      <button type="button" disabled={!running} onClick={() => controller.current?.abort()}>Cancel</button>
    </form>
    <p role="status">{status}</p>
    <progress aria-label="Workflow progress" value={progress} max={1} />
    {error && <p role="alert">{error}</p>}
    {download && <p><a href={download.url} download={download.name}>Download ZIP</a> ({download.size} bytes)</p>}
  </main>;
}
