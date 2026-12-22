"use client";
import { useState } from "react";
import type { WorkflowSession } from "../../features/workflow/session";
import { useImagePreview } from "../../features/preview/hooks";

export function OutputPreview({ session, id }: { session: WorkflowSession; id: string }) {
  const preview = useImagePreview(session, id);
  const [failed, setFailed] = useState(false);
  if (failed || preview?.error) return <p role="alert">{preview?.error || "The browser could not decode this preview. The file is still available to download."}</p>;
  if (!preview?.url) return <p role="status">Loading preview…</p>;
  // Native image is intentional: object URLs must never pass through a server optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={preview.url} alt="Selected output preview" width={Math.min(preview.width, 480)} onError={() => setFailed(true)} />;
}

