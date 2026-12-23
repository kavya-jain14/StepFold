"use client";

import { useState, type ChangeEvent } from "react";
import Link from "next/link";
import { DndContext, KeyboardSensor, MeasuringStrategy, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Artifact, WorkflowStep } from "../../core";
import { useWorkflowExecution, useWorkflowSession, useWorkflowState } from "../../features/workflow/hooks";
import type { WorkflowSession } from "../../features/workflow/session";
import { canPreviewImage } from "../../features/preview/image-preview";
import { OutputPreview } from "./output-preview";
import { getWorkflowTemplates } from "../../features/templates/templates";
import { useWorkflowLibrary } from "../../features/workflow-library/hooks";
import { LibraryControls } from "./library-controls";
import { ConfigControls } from "./config-controls";

function SortableOperation({ step, index, session, disabled, previous, next, act }: {
  step: Readonly<WorkflowStep>;
  index: number;
  session: WorkflowSession;
  disabled: boolean;
  previous: string | undefined;
  next: string | undefined;
  act: (callback: () => void) => void;
}) {
  const tool = session.registry.get(step.toolId);
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition } = useSortable({ id: step.id, disabled });
  return <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}>
    <h3>{index + 1}. {tool.metadata.name}</h3>
    <p>{tool.metadata.description}</p>
    <button ref={setActivatorNodeRef} type="button" {...attributes} {...listeners} disabled={disabled} aria-label={`Drag ${tool.metadata.name}`}>Drag to reorder</button>{" "}
    <button type="button" disabled={disabled || previous === undefined} onClick={() => previous && act(() => session.moveStep(step.id, previous))} aria-label={`Move ${tool.metadata.name} up`}>Up</button>{" "}
    <button type="button" disabled={disabled || next === undefined} onClick={() => next && act(() => session.moveStep(step.id, next))} aria-label={`Move ${tool.metadata.name} down`}>Down</button>{" "}
    <button type="button" disabled={disabled} onClick={() => act(() => session.removeStep(step.id))} aria-label={`Remove ${tool.metadata.name}`}>Remove</button>
    <ConfigControls tool={tool} config={step.config} disabled={disabled} onChange={(config) => act(() => session.setStepConfig(step.id, config))} />
  </li>;
}

export default function WorkflowEditor() {
  const session = useWorkflowSession();
  const workflow = useWorkflowState(session, (state) => state.workflow);
  const inputs = useWorkflowState(session, (state) => state.inputs);
  const { execution, validation, outputs, busy: executionBusy, canRun, run, cancel } = useWorkflowExecution(session);
  const library = useWorkflowLibrary(session);
  const busy = executionBusy || library.busy;
  const [templates] = useState(() => getWorkflowTemplates(session.registry));
  const [actionError, setActionError] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, scrollBehavior: "auto" }),
  );
  const tools = session.registry.list();

  function act(callback: () => void) {
    setActionError("");
    try { callback(); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : "Workflow action failed."); }
  }
  function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    act(() => session.addInputs(files.map((file) => ({ name: file.name, blob: file }))));
    event.target.value = "";
  }
  function operationName(id: string | number) {
    const step = workflow.steps.find((step) => step.id === id);
    return step ? session.registry.get(step.toolId).metadata.name : "operation";
  }
  function drop({ active, over }: DragEndEvent) {
    if (over && active.id !== over.id) act(() => session.moveStep(String(active.id), String(over.id)));
  }
  function download(output: Artifact) {
    act(() => {
      const link = document.createElement("a");
      link.href = session.getArtifactUrl(output.id);
      link.download = output.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
    });
  }
  return <main>
    <h1>STEPFOLD</h1>
    <h2>Build a workflow</h2>
    <p>Upload files once, then add tools in order. Each tool processes the previous tool’s output. Download the final results.</p>
    <p>Files are processed locally in your browser. Rerunning applies the whole workflow to your original uploads.</p>
    <p><Link href="/tools">Browse individual tools</Link></p>
    <p><label>Workflow name <input value={workflow.name} maxLength={120} disabled={busy} onChange={(event) => act(() => session.setName(event.target.value))} /></label></p>
    <LibraryControls library={library} templates={templates} disabled={busy} onExport={() => act(() => {
      const json = library.exportJson();
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = "stepfold-workflow.json";
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    })} />
    <h2>Inputs</h2>
    <p><label>Input files <input type="file" multiple disabled={busy} onChange={addFiles} /></label></p>
    <ul aria-label="Input artifacts">
      {inputs.map((input) => <li key={input.id}>{input.name} ({input.size} bytes){" "}
        <button type="button" disabled={busy} onClick={() => act(() => session.removeInput(input.id))} aria-label={`Remove input ${input.name}`}>Remove</button>
      </li>)}
    </ul>
    <button type="button" disabled={busy || !inputs.length} onClick={() => act(() => session.clearInputs())}>Clear inputs</button>
    <h2>Operations</h2>
    {tools.map(({ metadata }) => <button type="button" key={metadata.id} disabled={busy} onClick={() => act(() => session.addStep(metadata.id))}>Add {metadata.name}</button>)}
    <DndContext id="workflow" sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      accessibility={{ announcements: {
        onDragStart: ({ active }) => `Picked up ${operationName(active.id)}.`,
        onDragOver: ({ active, over }) => over ? `Moving ${operationName(active.id)} over ${operationName(over.id)}.` : `Moving ${operationName(active.id)}.`,
        onDragEnd: ({ active, over }) => over ? `Dropped ${operationName(active.id)} at ${operationName(over.id)}.` : `Dropped ${operationName(active.id)}.`,
        onDragCancel: ({ active }) => `Cancelled moving ${operationName(active.id)}.`,
      } }}>
      <SortableContext items={workflow.steps.map(({ id }) => id)} strategy={verticalListSortingStrategy}>
        <ol aria-label="Workflow operations">
          {workflow.steps.map((step, index) => <SortableOperation key={step.id} step={step} index={index} session={session}
            disabled={busy} previous={workflow.steps[index - 1]?.id} next={workflow.steps[index + 1]?.id} act={act} />)}
        </ol>
      </SortableContext>
    </DndContext>
    {validation && <p data-testid="workflow-validation">{validation.message}</p>}
    <button type="button" disabled={!canRun || library.busy} onClick={() => { setActionError(""); void run().catch(() => { /* session exposes structured execution error */ }); }}>Run workflow</button>{" "}
    <button type="button" disabled={!busy || execution.phase === "cancelling"} onClick={cancel}>Cancel</button>{" "}
    <button type="button" disabled={busy} onClick={() => act(() => { session.reset(); library.detach(); })}>Reset workflow</button>
    <p role="status" aria-label="Execution status">{execution.phase}</p>
    <progress aria-label="Workflow progress" value={execution.progress} max={1} />
    <ul aria-label="Step execution">
      {execution.steps.map((step) => <li key={step.stepId}>
        {session.registry.get(workflow.steps.find(({ id }) => id === step.stepId)!.toolId).metadata.name}: {step.phase} ({Math.round(step.progress * 100)}%)
      </li>)}
    </ul>
    {(actionError || (execution.issue && execution.phase === "failed")) &&
      <p role="alert">{actionError || execution.issue?.message}</p>}
    <h2>Outputs</h2>
    <ul aria-label="Output artifacts">
      {outputs.map((output) => <li key={output.id}>{output.name} ({output.size} bytes){" "}
        <button type="button" onClick={() => download(output)}>Download {output.name}</button>{" "}
        {canPreviewImage(output.mimeType) && <button type="button" onClick={() => setPreviewId(output.id)}>Preview {output.name}</button>}
        {previewId === output.id && <div>
          <OutputPreview key={output.id} session={session} id={output.id} />
          <button type="button" onClick={() => setPreviewId(null)}>Close preview</button>
        </div>}
      </li>)}
    </ul>
    {outputs.length > 0 && <button type="button" disabled={busy} onClick={() => act(() => session.clearOutputs())}>Clear outputs</button>}
  </main>;
}
