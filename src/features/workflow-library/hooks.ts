"use client";
import { useEffect, useRef, useState } from "react";
import { createWorkflowRepository, type SavedWorkflowList } from "../../persistence/workflow-repository";
import type { SavedWorkflow } from "../../persistence/workflow-record";
import type { WorkflowSession } from "../workflow/session";
import type { WorkflowDefinition } from "../../core";
import { readWorkflowFile, serializeWorkflow } from "./serialization";

/** Presentation-independent actions. No uploaded files or results are passed to the repository. */
export function useWorkflowLibrary(session: WorkflowSession) {
  const [repository] = useState(() => createWorkflowRepository(session.registry));
  const [listing, setListing] = useState<SavedWorkflowList>({ records: [], unreadable: 0 });
  const [selected, setSelected] = useState<SavedWorkflow | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const generation = useRef(0);
  const mounted = useRef(false);
  const locked = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const token = ++generation.current;
    void repository.list().then((value) => { if (mounted.current && generation.current === token) setListing(value); })
      .catch((cause: unknown) => { if (mounted.current && generation.current === token) setError(cause instanceof Error ? cause.message : "Could not list saved workflows."); })
      .finally(() => { if (mounted.current && generation.current === token) { locked.current = false; setBusy(false); } });
    return () => { mounted.current = false; };
  }, [repository]);

  async function perform<T>(task: () => Promise<T>, apply: (value: T) => void, success: string) {
    if (locked.current) return;
    const phase = session.store.getState().execution.phase;
    if (phase === "running" || phase === "cancelling") { setError("Wait for execution to finish or cancel it first."); return; }
    locked.current = true; setBusy(true); setError(""); setMessage("");
    const token = ++generation.current;
    try { const value = await task(); if (mounted.current && generation.current === token) { apply(value); setMessage(success); } }
    catch (cause) { if (mounted.current && generation.current === token) setError(cause instanceof Error ? cause.message : "Workflow operation failed."); }
    finally { if (mounted.current && generation.current === token) { locked.current = false; setBusy(false); } }
  }
  function remember(record: SavedWorkflow) {
    setSelected(record);
    setListing((current) => ({ ...current, records: [record, ...current.records.filter(({ id }) => id !== record.id)] }));
  }
  function loadDefinition(workflow: WorkflowDefinition) { session.loadWorkflow(workflow); setSelected(null); }
  return {
    ...listing, selected, busy, message, error,
    refresh: () => perform(() => repository.list(), setListing, "Saved workflow list refreshed."),
    saveNew: () => perform(async () => repository.create(session.getWorkflow()), remember, "Workflow configuration saved locally. Files were not saved."),
    update: () => selected && perform(async () => repository.update(selected.id, selected.revision, session.getWorkflow()), remember, "Saved workflow updated."),
    load: (id: string) => perform(() => repository.get(id), (record) => { session.loadWorkflow(record.workflow); remember(record); }, "Saved configuration loaded. Existing input files stay in this session."),
    remove: (record: SavedWorkflow) => perform(() => repository.remove(record.id, record.revision), () => {
      setListing((current) => ({ ...current, records: current.records.filter(({ id }) => id !== record.id) }));
      setSelected((current) => current?.id === record.id ? null : current);
    }, "Saved configuration deleted. Current draft and input files were kept."),
    importFile: (file: Blob) => perform(() => readWorkflowFile(file, session.registry), loadDefinition, "Workflow JSON imported. No operation was executed."),
    loadTemplate: (workflow: WorkflowDefinition) => perform(async () => workflow, loadDefinition, "Template loaded. No operation was executed."),
    exportJson: () => serializeWorkflow(session.getWorkflow(), session.registry),
    detach: () => setSelected(null),
  };
}
export type WorkflowLibrary = ReturnType<typeof useWorkflowLibrary>;
