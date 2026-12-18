"use client";

import { useState } from "react";
import { verifyWorker } from "../../../workers/digest-client";

export default function WorkerSmoke() {
  const [result, setResult] = useState("");
  const [running, setRunning] = useState(false);
  async function run() {
    setRunning(true);
    setResult("Running");
    try {
      setResult(await verifyWorker());
    } catch (error) {
      setResult(error instanceof Error ? error.message : "Unexpected worker error.");
    } finally {
      setRunning(false);
    }
  }
  return <main>
    <h1>Development worker check</h1>
    <button type="button" disabled={running} onClick={run}>Verify worker</button>
    <p role="status">{result}</p>
  </main>;
}
