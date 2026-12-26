"use client";
import type { WorkflowLibrary } from "../../features/workflow-library/hooks";
import type { WorkflowTemplate } from "../../features/templates/templates";

export function LibraryControls({ library, templates, disabled, onExport }: {
  library: WorkflowLibrary; templates: readonly WorkflowTemplate[]; disabled: boolean; onExport(): void;
}) {
  return <section aria-label="Workflow library">
    <h2>Workflow configurations</h2>
    <p>Only the workflow name and operation configurations are saved. Input and output files are not saved. Browser storage is local to this site and browser profile and may be cleared; export JSON for a backup.</p>
    <p>Loading, importing or selecting a template replaces the current configuration and clears results. Existing uploaded inputs remain in this session.</p>
    <button type="button" disabled={disabled} onClick={() => void library.saveNew()}>Save new workflow</button>{" "}
    <button type="button" disabled={disabled || !library.selected} onClick={() => void library.update()}>Update loaded workflow</button>{" "}
    <button type="button" disabled={disabled} onClick={() => void library.refresh()}>Refresh saved workflows</button>{" "}
    <button type="button" disabled={disabled} onClick={onExport}>Export workflow JSON</button>
    <p><label>Import workflow JSON <input type="file" accept=".json,application/json" disabled={disabled} onChange={(event) => {
      const file = event.target.files?.[0]; event.target.value = "";
      if (file) void library.importFile(file);
    }} /></label></p>
    {library.selected && <p>Editing saved configuration: {library.selected.workflow.name} (revision {library.selected.revision})</p>}
    <ul aria-label="Saved workflows">
      {library.records.map((record) => <li key={record.id}>{record.workflow.name}{" "}
        <button type="button" disabled={disabled} onClick={() => void library.load(record.id)} aria-label={`Load saved ${record.workflow.name}`}>Load</button>{" "}
        <button type="button" disabled={disabled} onClick={() => void library.remove(record)} aria-label={`Delete saved ${record.workflow.name}`}>Delete saved configuration</button>
      </li>)}
    </ul>
    {library.unreadable > 0 && <p role="alert">{library.unreadable} saved record(s) could not be read. They have been preserved, not deleted.</p>}
    {library.error && <p role="alert">{library.error}</p>}
    <p role="status" aria-label="Workflow library status">{library.busy ? "Working…" : library.message}</p>
    <h2 id="templates">Templates</h2>
    <ul aria-label="Workflow templates">{templates.map((template) => <li key={template.id}>
      <button type="button" disabled={disabled} onClick={() => void library.loadTemplate(template.workflow)}>Use {template.name}</button>
      <p>{template.description}</p>
    </li>)}</ul>
  </section>;
}
