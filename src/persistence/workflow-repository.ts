import type { ToolRegistry } from "../core";
import { validateReusableWorkflow } from "../features/workflow-library/serialization";
import { DATABASE_VERSION, MAX_SAVED_WORKFLOWS, parseSavedWorkflow, WORKFLOW_DATABASE, WORKFLOW_STORE, type SavedWorkflow } from "./workflow-record";

export class WorkflowStorageError extends Error {
  constructor(readonly code: "UNAVAILABLE" | "BLOCKED" | "FAILED" | "CONFLICT" | "NOT_FOUND" | "LIMIT" | "INVALID_RECORD", message: string) {
    super(message); this.name = "WorkflowStorageError";
  }
}
export interface SavedWorkflowList { readonly records: readonly SavedWorkflow[]; readonly unreadable: number }
export interface WorkflowRepository {
  list(): Promise<SavedWorkflowList>;
  get(id: string): Promise<SavedWorkflow>;
  create(workflow: unknown): Promise<SavedWorkflow>;
  update(id: string, revision: number, workflow: unknown): Promise<SavedWorkflow>;
  remove(id: string, revision: number): Promise<void>;
}
const failure = () => new WorkflowStorageError("FAILED", "Browser storage could not complete the operation. Your current workflow is unchanged; export JSON as a backup.");

/** Native IndexedDB; writes resolve only after transaction commit, not request success. */
export function createWorkflowRepository(registry: ToolRegistry, options: { factory?: IDBFactory; databaseName?: string } = {}): WorkflowRepository {
  function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (error: Error) => { if (!settled) { settled = true; clearTimeout(timer); reject(error); } };
      const timer = setTimeout(() => fail(new WorkflowStorageError("BLOCKED", "Local storage is taking too long. Close other STEPFOLD tabs and retry, or export JSON.")), 5000);
      try {
        const factory = options.factory ?? globalThis.indexedDB;
        if (!factory) { fail(new WorkflowStorageError("UNAVAILABLE", "Local storage is unavailable in this browser. Use JSON export/import instead.")); return; }
        const request = factory.open(options.databaseName ?? WORKFLOW_DATABASE, DATABASE_VERSION);
        request.onupgradeneeded = () => {
          if (settled) { request.transaction?.abort(); return; }
          if (!request.result.objectStoreNames.contains(WORKFLOW_STORE)) request.result.createObjectStore(WORKFLOW_STORE, { keyPath: "id" });
        };
        request.onblocked = () => fail(new WorkflowStorageError("BLOCKED", "Local storage is blocked by another tab. Close other STEPFOLD tabs and retry."));
        request.onerror = () => fail(failure());
        request.onsuccess = () => {
          const db = request.result;
          if (settled) { db.close(); return; }
          settled = true; clearTimeout(timer);
          db.onversionchange = () => db.close();
          resolve(db);
        };
      } catch { fail(new WorkflowStorageError("UNAVAILABLE", "Browser storage is unavailable or denied. Use JSON export/import instead.")); }
    });
  }
  async function transact<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, done: (result: T) => void, fail: (error: Error) => void) => void): Promise<T> {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      let transaction: IDBTransaction;
      try { transaction = db.transaction(WORKFLOW_STORE, mode); }
      catch { db.close(); reject(failure()); return; }
      let result: T;
      let hasResult = false;
      let problem: Error | undefined;
      const finish = () => { clearTimeout(timer); db.close(); };
      const fail = (error: Error) => { problem = error; try { transaction.abort(); } catch { finish(); reject(error); } };
      const timer = setTimeout(() => fail(failure()), 10000);
      transaction.oncomplete = () => { finish(); if (problem || !hasResult) reject(problem ?? failure()); else resolve(result); };
      transaction.onabort = () => { finish(); reject(problem ?? failure()); };
      transaction.onerror = () => { problem ??= failure(); };
      try { work(transaction.objectStore(WORKFLOW_STORE), (value) => { result = value; hasResult = true; }, fail); }
      catch (cause) { fail(cause instanceof Error ? cause : failure()); }
    });
  }
  function checked(value: unknown): SavedWorkflow {
    try { return parseSavedWorkflow(value, registry); }
    catch { throw new WorkflowStorageError("INVALID_RECORD", "This saved workflow is invalid or from an unsupported version. It has not been changed or deleted."); }
  }
  function existing(store: IDBObjectStore, id: string, action: (record: SavedWorkflow) => void, fail: (error: Error) => void) {
    const request = store.get(id);
    request.onsuccess = () => {
      try {
        if (request.result === undefined) throw new WorkflowStorageError("NOT_FOUND", "Saved workflow no longer exists. Refresh the saved list.");
        action(checked(request.result));
      } catch (cause) { fail(cause instanceof Error ? cause : failure()); }
    };
  }
  function requireRevision(record: SavedWorkflow, expected: number) {
    if (record.revision !== expected || !Number.isSafeInteger(expected) || expected < 1 || expected >= Number.MAX_SAFE_INTEGER) {
      throw new WorkflowStorageError("CONFLICT", "This saved workflow changed in another tab. Reload it before updating, or save your current draft as a new workflow.");
    }
  }
  return {
    list: () => transact("readonly", (store, done, fail) => {
      const request = store.getAll(undefined, MAX_SAVED_WORKFLOWS + 1);
      request.onsuccess = () => {
        if (request.result.length > MAX_SAVED_WORKFLOWS) { fail(new WorkflowStorageError("LIMIT", "Saved workflow storage exceeds the supported 100 records. Existing data has been preserved.")); return; }
        const records: SavedWorkflow[] = []; let unreadable = 0;
        for (const value of request.result as unknown[]) { try { records.push(checked(value)); } catch { unreadable++; } }
        records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
        done({ records, unreadable });
      };
    }),
    get: (id) => transact("readonly", (store, done, fail) => existing(store, id, done, fail)),
    create(value) {
      const workflow = validateReusableWorkflow(value, registry);
      const now = new Date().toISOString();
      const record: SavedWorkflow = { storageVersion: 1, id: crypto.randomUUID(), revision: 1, createdAt: now, updatedAt: now, workflow };
      return transact("readwrite", (store, done, fail) => {
        const count = store.count();
        count.onsuccess = () => {
          if (count.result >= MAX_SAVED_WORKFLOWS) { fail(new WorkflowStorageError("LIMIT", "You can save up to 100 workflows. Export or delete an existing save before adding another.")); return; }
          store.add(record); done(record);
        };
      });
    },
    update(id, revision, value) {
      const workflow = validateReusableWorkflow(value, registry);
      return transact("readwrite", (store, done, fail) => existing(store, id, (current) => {
        requireRevision(current, revision);
        const record: SavedWorkflow = { ...current, revision: current.revision + 1, updatedAt: new Date(Math.max(Date.now(), Date.parse(current.updatedAt))).toISOString(), workflow };
        store.put(record); done(record);
      }, fail));
    },
    remove: (id, revision) => transact("readwrite", (store, done, fail) => existing(store, id, (record) => {
      requireRevision(record, revision); store.delete(id); done(undefined);
    }, fail)),
  };
}
