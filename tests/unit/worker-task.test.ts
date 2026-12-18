import { afterEach, describe, expect, it, vi } from "vitest";
import { runWorkerTask } from "../../src/workers/task-client";

function fixture() {
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    onerror: null as (() => void) | null,
    onmessageerror: null as (() => void) | null,
    postMessage: vi.fn(),
    terminate: vi.fn(),
  };
  return { worker, factory: () => worker as unknown as Worker };
}

describe("worker execution lifecycle", () => {
  afterEach(() => vi.useRealTimers());
  it("returns real worker messages and terminates once", async () => {
    const { worker, factory } = fixture();
    const progress = vi.fn();
    const result = runWorkerTask<string, string>(factory, "input", new AbortController().signal, progress);
    worker.onmessage?.({ data: { type: "progress", fraction: 0.5 } } as MessageEvent);
    worker.onmessage?.({ data: { type: "result", value: "output" } } as MessageEvent);
    expect(await result).toBe("output");
    expect(worker.postMessage).toHaveBeenCalledWith("input");
    expect(progress).toHaveBeenCalledWith(0.5);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
  it("aborts an in-flight worker and ignores late responses", async () => {
    const { worker, factory } = fixture();
    const controller = new AbortController();
    const result = runWorkerTask(factory, {}, controller.signal);
    controller.abort();
    worker.onmessage?.({ data: { type: "result", value: "late" } } as MessageEvent);
    await expect(result).rejects.toMatchObject({ code: "CANCELLED" });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
  it("does not create a worker when already cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    const factory = vi.fn();
    await expect(runWorkerTask(factory, {}, controller.signal)).rejects.toMatchObject({ code: "CANCELLED" });
    expect(factory).not.toHaveBeenCalled();
  });
  it("terminates a worker that times out", async () => {
    vi.useFakeTimers();
    const { worker, factory } = fixture();
    const result = runWorkerTask(factory, {}, new AbortController().signal, undefined, 100);
    const assertion = expect(result).rejects.toMatchObject({ code: "TOOL_FAILED" });
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
});
