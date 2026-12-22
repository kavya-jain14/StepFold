"use client";
import { useState } from "react";
import type { Artifact, WorkflowDefinition } from "../../../core";
import { useWorkflowExecution, useWorkflowSession, useWorkflowState } from "../../../features/workflow/hooks";
import { canPreviewImage } from "../../../features/preview/image-preview";
import { ConfigControls } from "../../../components/functional/config-controls";
import { OutputPreview } from "../../../components/functional/output-preview";

export function ToolRunner({ initialWorkflow }: { initialWorkflow: WorkflowDefinition }) {
  const session = useWorkflowSession(initialWorkflow);
  const workflow = useWorkflowState(session, (state) => state.workflow);
  const inputs = useWorkflowState(session, (state) => state.inputs);
  const { outputs, execution, busy, canRun, validation, run, cancel } = useWorkflowExecution(session);
  const [error, setError] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const step = workflow.steps[0];
  function act(action: () => void) { setError(""); try { action(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Tool action failed."); } }
  function download(artifact: Artifact) {
    act(() => {
      const link = document.createElement("a"); link.href = session.getArtifactUrl(artifact.id); link.download = artifact.name;
      document.body.appendChild(link); try { link.click(); } finally { link.remove(); }
    });
  }
  if (!step) return <p role="status">Loading tool…</p>;
  return <section aria-label="Tool execution">
    <p><label>Input files <input type="file" multiple disabled={busy} onChange={(event) => {
      const files = Array.from(event.target.files ?? []); event.target.value = "";
      act(() => session.addInputs(files.map((file) => ({ name: file.name, blob: file }))));
    }} /></label></p>
    <ul aria-label="Input artifacts">{inputs.map((input) => <li key={input.id}>{input.name}{" "}
      <button type="button" disabled={busy} onClick={() => act(() => session.removeInput(input.id))}>Remove input {input.name}</button>
    </li>)}</ul>
    <button type="button" disabled={busy || !inputs.length} onClick={() => act(() => session.clearInputs())}>Clear inputs</button>
    <ConfigControls tool={session.registry.get(step.toolId)} config={step.config} disabled={busy} onChange={(config) => act(() => session.setStepConfig(step.id, config))} />
    {validation && <p>{validation.message}</p>}
    <button type="button" disabled={!canRun} onClick={() => { setError(""); void run().catch(() => {}); }}>Run tool</button>{" "}
    <button type="button" disabled={!busy || execution.phase === "cancelling"} onClick={cancel}>Cancel</button>
    <p role="status" aria-label="Execution status">{execution.phase}</p>
    <progress aria-label="Tool progress" max={1} value={execution.progress} />
    {(error || execution.phase === "failed") && <p role="alert">{error || execution.issue?.message}</p>}
    <ul aria-label="Output artifacts">{outputs.map((output) => <li key={output.id}>{output.name} ({output.size} bytes){" "}
      <button type="button" onClick={() => download(output)}>Download {output.name}</button>{" "}
      {canPreviewImage(output.mimeType) && <button type="button" onClick={() => setPreviewId(output.id)}>Preview {output.name}</button>}
      {previewId === output.id && <div><OutputPreview key={output.id} session={session} id={output.id} /><button type="button" onClick={() => setPreviewId(null)}>Close preview</button></div>}
    </li>)}</ul>
    {outputs.length > 0 && <button type="button" disabled={busy} onClick={() => act(() => session.clearOutputs())}>Clear outputs</button>}
  </section>;
}
