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
import { searchTools } from "../../features/tools/catalog";
import { compatibleNextTools, compressionOrderWarning, finalImageTarget } from "../../features/workflow/outcomes";
import { useInputFacts } from "../../features/workflow/input-facts";
import { ImageOutcome } from "./image-outcome";

function toolMark(id: string) {
  if (id === "create-zip") return "▣";
  if (id.includes("resize")) return "⤢";
  if (id.includes("convert")) return "⇄";
  if (id.includes("rename")) return "Aa";
  if (id.startsWith("pdf")) return "▤";
  return "✳";
}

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
  return <li className="workflow-step" data-tool={step.toolId} ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}>
    <div className="step-heading">
    <span className="step-mark" aria-hidden="true">{toolMark(step.toolId)}</span>
    <div>
    <p className="eyebrow">{index === 0 ? "From your original files" : `From step ${index}’s output`}</p>
    <h3>{index + 1}. {tool.metadata.name}</h3>
    </div>
    </div>
    <p>{tool.metadata.description}</p>
    <div className="step-actions">
    <button ref={setActivatorNodeRef} type="button" {...attributes} {...listeners} disabled={disabled} aria-label={`Drag ${tool.metadata.name}`}>Drag to reorder</button>{" "}
    <button type="button" disabled={disabled || previous === undefined} onClick={() => previous && act(() => session.moveStep(step.id, previous))} aria-label={`Move ${tool.metadata.name} up`}>Up</button>{" "}
    <button type="button" disabled={disabled || next === undefined} onClick={() => next && act(() => session.moveStep(step.id, next))} aria-label={`Move ${tool.metadata.name} down`}>Down</button>{" "}
    <button type="button" disabled={disabled} onClick={() => act(() => session.removeStep(step.id))} aria-label={`Remove ${tool.metadata.name}`}>Remove</button>
    </div>
    <ConfigControls tool={tool} config={step.config} disabled={disabled} onChange={(config) => act(() => session.setStepConfig(step.id, config))} />
  </li>;
}

export default function WorkflowEditor({ customizeInitiallyOpen = false }: { customizeInitiallyOpen?: boolean }) {
  const session = useWorkflowSession();
  const workflow = useWorkflowState(session, (state) => state.workflow);
  const inputs = useWorkflowState(session, (state) => state.inputs);
  const { execution, validation, outputs, busy: executionBusy, canRun, run, cancel } = useWorkflowExecution(session);
  const library = useWorkflowLibrary(session);
  const busy = executionBusy || library.busy;
  const [templates] = useState(() => getWorkflowTemplates(session.registry));
  const [actionError, setActionError] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [toolQuery, setToolQuery] = useState("");
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [addedTool, setAddedTool] = useState("");
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, scrollBehavior: "auto" }),
  );
  const visibleTools = searchTools(compatibleNextTools(session.registry, workflow.steps, inputs), toolQuery);
  const inputFacts = useInputFacts(session, inputs);
  const targetBytes = finalImageTarget(workflow.steps);
  const orderWarning = compressionOrderWarning(workflow.steps);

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
  return <main className="workbench">
    <a className="skip-link" href="#workspace">Skip to workflow</a>
    <header className="brand-row"><Link href="/" className="wordmark" aria-label="STEPFOLD">step<span>fold</span><span aria-hidden="true">↴</span></Link><p className="eyebrow">Your files. Your sequence.<br />Processed in your browser.</p></header>
    <section className="intro" aria-labelledby="intro-title">
      <h1 id="intro-title">One upload. Several tools.<br /><em>One finished file.</em></h1>
      <p>Drop your files. Choose the result you need. We’ll prepare the steps for you, starting with images that need to fit a size limit.</p>
      <ol className="how-it-works"><li><b>1</b> Choose your files</li><li><b>2</b> Tell us your goal</li><li><b>3</b> Review, run & download</li></ol>
    </section>
    <section id="workspace" aria-labelledby="workspace-title">
    <div className="section-heading"><h2 id="workspace-title">Build a workflow</h2><label className="workflow-name">Workflow name <input value={workflow.name} maxLength={120} disabled={busy} onChange={(event) => act(() => session.setName(event.target.value))} /></label></div>
    <div className="workspace-columns">
    <aside className="input-area" aria-label="Your files">
    <h3>Your starting files</h3>
    <div className={`file-drop ${draggingFiles ? "drag-over" : ""}`} onDragOver={(event) => { event.preventDefault(); if (!busy) setDraggingFiles(true); }} onDragLeave={() => setDraggingFiles(false)} onDrop={(event) => {
      event.preventDefault(); setDraggingFiles(false);
      if (!busy) act(() => session.addInputs(Array.from(event.dataTransfer.files).map((file) => ({ name: file.name, blob: file }))));
    }}>
    <span className="upload-mark" aria-hidden="true">↥</span>
    <strong>Drop files here</strong><p>or choose from your device</p>
    <label className="upload-label">Input files <input type="file" multiple disabled={busy} onChange={addFiles} /></label>
    </div>
    <p className="fine-print">Originals stay unchanged. Files are not uploaded to a server.</p>
    <ul className="file-list" aria-label="Input artifacts">
      {inputs.map((input) => <li key={input.id}><span>{input.name}<small>{new Intl.NumberFormat().format(input.size)} bytes · {input.mimeType}</small>{inputFacts[input.id] && <small>{inputFacts[input.id]}</small>}</span>{" "}
        <button type="button" disabled={busy} onClick={() => act(() => session.removeInput(input.id))} aria-label={`Remove input ${input.name}`}>Remove</button>
      </li>)}
    </ul>
    <button type="button" disabled={busy || !inputs.length} onClick={() => act(() => session.clearInputs())}>Clear inputs</button>
    </aside>
    <div className="sequence-area">
    <ImageOutcome inputs={inputs} disabled={busy} hasSteps={workflow.steps.length > 0} onApply={(definition) => act(() => { session.loadWorkflow(definition); library.detach(); setAddedTool(""); })} />
    {workflow.steps.length > 0 && <section className="plan-summary" aria-label="Prepared plan">
      <h3>Your prepared plan</h3>
      <ol aria-label="Prepared steps">{workflow.steps.map((step) => <li key={step.id}>{session.registry.get(step.toolId).metadata.name}</li>)}</ol>
      <p>{targetBytes !== null ? `Current limit: ${new Intl.NumberFormat().format(targetBytes)} bytes per image. Actual output sizes are checked after Run.` : "Custom workflow. Review the settings under Customize steps before running."}</p>
      <p className="fine-print">Each step receives the previous step’s output. Size is a target, not an estimate or a promise of visual quality.</p>
    </section>}
    {orderWarning && <p className="order-warning" role="status">Compression is followed by another processing step. Later encoding or packaging can change the final size. Move compression after image edits to enforce an image size target at the end.</p>}
    <details className="customize-steps" open={customizeInitiallyOpen || undefined}>
    <summary>Customize steps</summary>
    <div className="sequence-label"><h3>Your sequence</h3><span className="eyebrow">Output → next input</span></div>
    {!workflow.steps.length && <div className="empty-sequence"><span aria-hidden="true">↳</span><div><strong>What should happen to your files?</strong><p>Pick your first tool from the shelf below. Add more to build a sequence.</p></div></div>}
    <DndContext id="workflow" sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      accessibility={{ announcements: {
        onDragStart: ({ active }) => `Picked up ${operationName(active.id)}.`,
        onDragOver: ({ active, over }) => over ? `Moving ${operationName(active.id)} over ${operationName(over.id)}.` : `Moving ${operationName(active.id)}.`,
        onDragEnd: ({ active, over }) => over ? `Dropped ${operationName(active.id)} at ${operationName(over.id)}.` : `Dropped ${operationName(active.id)}.`,
        onDragCancel: ({ active }) => `Cancelled moving ${operationName(active.id)}.`,
      } }}>
      <SortableContext items={workflow.steps.map(({ id }) => id)} strategy={verticalListSortingStrategy}>
        <ol className="workflow-steps" aria-label="Workflow operations">
          {workflow.steps.map((step, index) => <SortableOperation key={step.id} step={step} index={index} session={session}
            disabled={busy} previous={workflow.steps[index - 1]?.id} next={workflow.steps[index + 1]?.id} act={act} />)}
        </ol>
      </SortableContext>
    </DndContext>
    <section className="tool-shelf" aria-labelledby="tool-shelf-title">
    <div className="section-heading"><div><h3 id="tool-shelf-title">What should happen next?</h3><p>{inputs.length || workflow.steps.length ? "Only tools compatible with the current output type are shown." : "Upload files to filter tools by type."} We’ll append your choice.</p></div><label className="tool-search">Find a tool<input type="search" value={toolQuery} onChange={(event) => setToolQuery(event.target.value)} placeholder="Try resize, PDF, ZIP…" /></label></div>
    <div className="tool-options">{visibleTools.map((metadata) => <button type="button" className="tool-pick" key={metadata.id} data-tool={metadata.id} aria-label={`Add ${metadata.name}`} disabled={busy} onClick={() => act(() => { session.addStep(metadata.id); setAddedTool(`${metadata.name} added as step ${workflow.steps.length + 1}.`); })}>
      <span className="pick-mark" aria-hidden="true">{toolMark(metadata.id)}</span><span><strong>{metadata.name}</strong><small>{metadata.description}</small><span className="pick-action">Add to workflow ↗</span></span>
    </button>)}</div>
    {!visibleTools.length && <p>No compatible tools match. Clear the search, or fix an incompatible earlier step by reordering or removing it.</p>}
    <p className="shelf-feedback" role="status" aria-label="Tool selection">{addedTool}</p>
    </section>
    </details>
    </div></div>
    <div className="run-area">
    <div>
    {validation && <p data-testid="workflow-validation">{validation.message}</p>}
    <p className="fine-print">Rerunning applies the full sequence to your original uploads. Editing clears previous results.</p>
    </div><div className="run-actions">
    <button type="button" className="primary-action" disabled={!canRun || library.busy} onClick={() => { setActionError(""); void run().catch(() => { /* session exposes structured execution error */ }); }}>Run workflow</button>{" "}
    <button type="button" disabled={!executionBusy || execution.phase === "cancelling"} onClick={cancel}>Cancel</button>{" "}
    <button type="button" disabled={busy} onClick={() => act(() => { session.reset(); library.detach(); setAddedTool(""); })}>Reset workflow</button>
    </div></div>
    <div className="execution-area">
    <p role="status" aria-label="Execution status">{execution.phase}</p>
    <progress aria-label="Workflow progress" value={execution.progress} max={1} />
    <ul className="step-execution" aria-label="Step execution">
      {execution.steps.map((step) => <li key={step.stepId} data-phase={step.phase}>
        {session.registry.get(workflow.steps.find(({ id }) => id === step.stepId)!.toolId).metadata.name}: {step.phase} ({Math.round(step.progress * 100)}%)
      </li>)}
    </ul>
    </div>
    {(actionError || (execution.issue && execution.phase === "failed")) &&
      <p role="alert">{actionError || execution.issue?.message}</p>}
    </section>
    <section className="results-area" id="results" aria-labelledby="results-title">
    <div className="section-heading"><h2 id="results-title">The finish line</h2><span className="eyebrow">Final outputs</span></div>
    {!outputs.length && <p>{executionBusy ? "Your files are moving through the sequence…" : "Run your workflow to preview and download the finished files here."}</p>}
    <ul className="output-list" aria-label="Output artifacts">
      {outputs.map((output) => <li key={output.id}>{output.name} ({output.size} bytes){" "}
        {targetBytes !== null && <p className="target-result">{output.kind === "image" && output.size <= targetBytes ? "Size target met" : "Size target not met"} · actual {output.size.toLocaleString()} / limit {targetBytes.toLocaleString()} bytes</p>}
        <button type="button" onClick={() => download(output)}>Download {output.name}</button>{" "}
        {canPreviewImage(output.mimeType) && <button type="button" onClick={() => setPreviewId(output.id)}>Preview {output.name}</button>}
        {previewId === output.id && <div>
          <OutputPreview key={output.id} session={session} id={output.id} />
          <button type="button" onClick={() => setPreviewId(null)}>Close preview</button>
        </div>}
      </li>)}
    </ul>
    {outputs.length > 0 && <button type="button" disabled={busy} onClick={() => act(() => session.clearOutputs())}>Clear outputs</button>}
    </section>
    <div id="library" className="library-area">
    <LibraryControls library={library} templates={templates} disabled={busy} onExport={() => act(() => {
      const json = library.exportJson();
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = "stepfold-workflow.json";
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    })} />
    </div>
    <nav className="fan-nav" aria-label="Main navigation"><a href="#workspace">↳ Build</a><a href="#library">▱ Saved</a><a href="#templates">✳ Templates</a><Link href="/tools" aria-label="Browse individual tools">↗ Tools</Link></nav>
  </main>;
}
