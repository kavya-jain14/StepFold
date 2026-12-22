"use client";

import { useEffect, useState } from "react";
import type { WorkflowDefinition } from "../../core";
import { useStore } from "zustand";
import { createBrowserToolRegistry } from "../../tools/registry";
import { createWorkflowSession, type WorkflowSession, type WorkflowSnapshot } from "./session";

/** One local session per mounted editor. No global singleton and no persisted user files. */
export function useWorkflowSession(initialWorkflow?: WorkflowDefinition): WorkflowSession {
  const [session] = useState(() => createWorkflowSession({ registry: createBrowserToolRegistry() }));
  useEffect(() => {
    if (initialWorkflow) session.loadWorkflow(initialWorkflow);
    return () => session.reset();
  }, [session, initialWorkflow]);
  return session;
}

export function useWorkflowState<T>(session: WorkflowSession, selector: (snapshot: WorkflowSnapshot) => T): T {
  return useStore(session.store, selector);
}

export function useWorkflowExecution(session: WorkflowSession) {
  const execution = useWorkflowState(session, (state) => state.execution);
  const validation = useWorkflowState(session, (state) => state.validation);
  const outputs = useWorkflowState(session, (state) => state.outputs);
  const busy = execution.phase === "running" || execution.phase === "cancelling";
  return { execution, validation, outputs, busy, canRun: !busy && validation === null, run: session.run, cancel: session.cancel };
}
