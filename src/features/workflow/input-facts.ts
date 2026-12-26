"use client";
import { useEffect, useState } from "react";
import type { Artifact } from "../../core";
import type { WorkflowSession } from "./session";
import { inspectImage, isImageMime, MAX_IMAGE_BYTES } from "../../tools/image/formats";

/** Inspect one bounded image at a time; never retain file bytes in React state. */
export function useInputFacts(session: WorkflowSession, inputs: readonly Artifact[]) {
  const [facts, setFacts] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    const next: Record<string, string> = {};
    void (async () => {
      for (const input of inputs) {
        if (cancelled) return;
        if (!isImageMime(input.mimeType)) continue;
        try {
          if (input.size > MAX_IMAGE_BYTES) throw new Error("Exceeds the 32 MiB image limit.");
          const bytes = await session.getArtifactBlob(input.id).arrayBuffer();
          if (cancelled) return;
          const info = inspectImage(new Uint8Array(bytes), input.mimeType);
          next[input.id] = `${info.width} × ${info.height} encoded pixels`;
        } catch (cause) {
          next[input.id] = cause instanceof Error ? cause.message : "Image facts unavailable.";
        }
        if (!cancelled) setFacts({ ...next });
      }
      if (!cancelled) setFacts(next);
    })();
    return () => { cancelled = true; };
  }, [session, inputs]);
  return facts;
}
