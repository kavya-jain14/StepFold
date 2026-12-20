"use client";
import { useEffect, useState } from "react";
import type { WorkflowSession } from "../workflow/session";
import { useWorkflowState } from "../workflow/hooks";
import { createImagePreview } from "./image-preview";

type PreviewState = { readonly id: string; readonly url: string; readonly width: number; readonly error: null }
  | { readonly id: string; readonly url: null; readonly width: 0; readonly error: string };

/** Select at most one output; release its preview on edit, rerun, selection change or unmount. */
export function useImagePreview(session: WorkflowSession, id: string | null) {
  const output = useWorkflowState(session, (state) => state.outputs.find((item) => item.id === id));
  const [state, setState] = useState<PreviewState | null>(null);
  useEffect(() => {
    if (!output) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => createImagePreview(session.getArtifactBlob(output.id), controller.signal)).then((preview) => {
      if (controller.signal.aborted) { preview.dispose(); return; }
      setState({ id: output.id, url: preview.url, width: preview.width, error: null });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setState({ id: output.id, url: null, width: 0, error: cause instanceof Error ? cause.message : "Preview failed." });
    });
    return () => controller.abort();
  }, [session, output]);
  return output && state?.id === output.id ? state : null;
}
