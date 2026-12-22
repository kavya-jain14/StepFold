import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { pdfFixture } from "../helpers/pdf";

const libraryStatus = (page: Page) => page.getByRole("status", { name: "Workflow library status" });
const alerts = (page: Page) => page.getByRole("main").getByRole("alert");
async function ready(page: Page) {
  await page.goto("/dev/workflow");
  await expect(page.getByRole("button", { name: "Save new workflow", exact: true })).toBeEnabled();
}
async function recipe(page: Page, name = "Reusable files") {
  await page.getByRole("button", { name: "Use Numbered files ZIP", exact: true }).click();
  await expect(libraryStatus(page)).toContainText("Template loaded");
  await page.getByLabel("Workflow name", { exact: true }).fill(name);
}
async function save(page: Page) {
  await page.getByRole("button", { name: "Save new workflow", exact: true }).click();
  await expect(libraryStatus(page)).toContainText("saved locally");
}
async function download(page: Page, button: string) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: button, exact: true }).click();
  return readFile(await (await pending).path());
}
async function records(page: Page) {
  return page.evaluate(() => new Promise<Array<{ id: string; revision: number; workflow: { name: string } }>>((resolve, reject) => {
    const open = indexedDB.open("stepfold-workflows", 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction("workflows");
      const request = tx.objectStore("workflows").getAll();
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
}

test("saves configuration without files, survives reload and reuses the workflow for a real ZIP", async ({ page }) => {
  await ready(page); await recipe(page);
  const input = { name: "private-notes.txt", mimeType: "text/plain", buffer: Buffer.from("sensitive fixture contents") };
  await page.getByLabel("Input files").setInputFiles(input);
  await save(page);
  const stored = await records(page);
  expect(stored).toHaveLength(1);
  expect(Object.keys(stored[0]!).sort()).toEqual(["createdAt", "id", "revision", "storageVersion", "updatedAt", "workflow"]);
  expect(JSON.stringify(stored)).not.toContain(input.name);
  expect(JSON.stringify(stored)).not.toContain(input.buffer.toString());
  const json = JSON.parse((await download(page, "Export workflow JSON")).toString());
  expect(Object.keys(json).sort()).toEqual(["name", "steps", "version"]);
  expect(json.name).toBe("Reusable files");
  await page.reload();
  await expect(page.getByRole("button", { name: "Load saved Reusable files", exact: true })).toBeEnabled();
  await expect(page.getByRole("list", { name: "Input artifacts" }).getByRole("listitem")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Output artifacts" }).getByRole("listitem")).toHaveCount(0);
  await page.getByRole("button", { name: "Load saved Reusable files", exact: true }).click();
  await expect(page.getByLabel("Workflow name", { exact: true })).toHaveValue("Reusable files");
  await expect(page.getByRole("button", { name: "Run workflow", exact: true })).toBeDisabled();
  await page.getByLabel("Input files").setInputFiles(input);
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(page.getByRole("status", { name: "Execution status" })).toHaveText("completed");
  const entries = unzipSync(await download(page, "Download stepfold.zip"));
  expect(Buffer.from(entries["private-notes-001.txt"]!)).toEqual(input.buffer);
  // Import is explicit and clears old results, but neither runs nor discards uploaded files.
  await page.getByLabel("Import workflow JSON").setInputFiles({ name: "workflow.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(json)) });
  await expect(libraryStatus(page)).toContainText("JSON imported");
  await expect(page.getByRole("status", { name: "Execution status" })).toHaveText("idle");
  await expect(page.getByRole("list", { name: "Input artifacts" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Output artifacts" }).getByRole("listitem")).toHaveCount(0);
});

test("stale tabs cannot overwrite or delete a newer save", async ({ page, context }) => {
  await ready(page); await recipe(page); await save(page);
  const other = await context.newPage(); await ready(other);
  await other.getByRole("button", { name: "Load saved Reusable files", exact: true }).click();
  await expect(libraryStatus(other)).toContainText("configuration loaded");
  await page.getByLabel("Workflow name", { exact: true }).fill("Newer save");
  await page.getByRole("button", { name: "Update loaded workflow", exact: true }).click();
  await expect(libraryStatus(page)).toContainText("updated");
  await other.getByLabel("Workflow name", { exact: true }).fill("Unsaved draft");
  await other.getByRole("button", { name: "Update loaded workflow", exact: true }).click();
  await expect(alerts(other)).toContainText("changed in another tab");
  await expect(other.getByLabel("Workflow name", { exact: true })).toHaveValue("Unsaved draft");
  await other.getByRole("button", { name: "Delete saved Reusable files", exact: true }).click();
  await expect(alerts(other)).toContainText("changed in another tab");
  expect((await records(page))[0]).toMatchObject({ revision: 2, workflow: { name: "Newer save" } });
  await other.getByRole("button", { name: "Refresh saved workflows", exact: true }).click();
  await other.getByRole("button", { name: "Delete saved Newer save", exact: true }).click();
  await expect(libraryStatus(other)).toContainText("deleted");
  expect(await records(page)).toHaveLength(0);
  await expect(other.getByLabel("Workflow name", { exact: true })).toHaveValue("Unsaved draft");
});

test("rejects invalid imports atomically and preserves unreadable stored records", async ({ page }) => {
  await ready(page); await recipe(page); await save(page);
  await page.getByLabel("Input files").setInputFiles({ name: "keep.txt", mimeType: "text/plain", buffer: Buffer.from("keep") });
  for (const value of ['{bad', JSON.stringify({ version: 2, name: "Future", steps: [] }), JSON.stringify({ version: 1, name: "Unknown", steps: [{ id: "x", toolId: "code", config: {} }] })]) {
    await page.getByLabel("Import workflow JSON").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from(value) });
    await expect(alerts(page)).toBeVisible();
    await expect(page.getByLabel("Workflow name", { exact: true })).toHaveValue("Reusable files");
    await expect(page.getByRole("list", { name: "Input artifacts" }).getByRole("listitem")).toHaveCount(1);
  }
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("stepfold-workflows", 1);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction("workflows", "readwrite");
      tx.objectStore("workflows").add({ id: "future-record", storageVersion: 99, data: "preserve-me" });
      tx.oncomplete = () => { db.close(); resolve(); }; tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
  await page.getByRole("button", { name: "Refresh saved workflows", exact: true }).click();
  await expect(alerts(page)).toContainText("1 saved record(s) could not be read");
  expect(await records(page)).toHaveLength(2);
  await expect(page.getByRole("button", { name: "Load saved Reusable files", exact: true })).toBeVisible();
});

test("transaction abort after a successful add request is reported as a failed save", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { abortWorkflowSaves: true });
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args: Parameters<IDBObjectStore["add"]>) {
      const request = add.apply(this, args);
      if (this.name === "workflows" && (window as unknown as { abortWorkflowSaves: boolean }).abortWorkflowSaves) {
        request.addEventListener("success", () => this.transaction.abort());
      }
      return request;
    };
  });
  await ready(page); await recipe(page);
  await page.getByRole("button", { name: "Save new workflow", exact: true }).click();
  await expect(alerts(page)).toContainText("could not complete");
  expect(await records(page)).toHaveLength(0);
  await expect(page.getByLabel("Workflow name", { exact: true })).toHaveValue("Reusable files");
  await page.evaluate(() => Object.assign(window, { abortWorkflowSaves: false }));
  await save(page); expect(await records(page)).toHaveLength(1);
});

test("JSON import/export remains usable when browser storage is unavailable", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "indexedDB", { value: undefined }));
  await ready(page);
  await expect(alerts(page)).toContainText("unavailable");
  await recipe(page);
  const exported = await download(page, "Export workflow JSON");
  await page.getByRole("button", { name: "Save new workflow", exact: true }).click();
  await expect(alerts(page)).toContainText("unavailable");
  await page.getByLabel("Import workflow JSON").setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: exported });
  await expect(libraryStatus(page)).toContainText("JSON imported");
  await expect(page.getByLabel("Workflow name", { exact: true })).toHaveValue("Reusable files");
});

test("concurrent creates cannot exceed the 100-save limit", async ({ page, context }) => {
  await ready(page); await recipe(page); await save(page);
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("stepfold-workflows", 1);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction("workflows", "readwrite"), store = tx.objectStore("workflows");
      const read = store.getAll(); read.onsuccess = () => {
        const source = read.result[0];
        for (let i = 0; i < 98; i++) store.add({ ...source, id: crypto.randomUUID(), workflow: { ...source.workflow, name: `Saved ${i}` } });
      };
      tx.oncomplete = () => { db.close(); resolve(); }; tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
  const other = await context.newPage(); await ready(other); await recipe(other, "Concurrent");
  await Promise.all([page.getByRole("button", { name: "Save new workflow", exact: true }).click(), other.getByRole("button", { name: "Save new workflow", exact: true }).click()]);
  await expect.poll(async () => (await records(page)).length).toBe(100);
  await expect.poll(async () => (await alerts(page).allTextContents()).join(" ") + (await alerts(other).allTextContents()).join(" ")).toContain("up to 100 workflows");
});


test("image and PDF templates execute real pipelines and export readable files", async ({ page }) => {
  await ready(page);
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 100; canvas.height = 50;
    const ctx = canvas.getContext("2d")!; ctx.fillStyle = "#e02020"; ctx.fillRect(0, 0, 100, 50);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  const image = { name: "photo.png", mimeType: "image/png", buffer: Buffer.from(encoded, "base64") };
  for (const template of ["Web images ZIP", "Images to PDF ZIP"]) {
    await page.getByRole("button", { name: `Use ${template}`, exact: true }).click();
    await expect(libraryStatus(page)).toContainText("Template loaded");
    await page.getByRole("button", { name: "Clear inputs", exact: true }).isEnabled().then(async (enabled) => {
      if (enabled) await page.getByRole("button", { name: "Clear inputs", exact: true }).click();
    });
    await page.getByLabel("Input files").setInputFiles(image);
    await page.getByRole("button", { name: "Run workflow", exact: true }).click();
    await expect(page.getByRole("status", { name: "Execution status" })).toHaveText("completed");
    const entries = unzipSync(await download(page, "Download stepfold.zip"));
    if (template === "Web images ZIP") {
      expect(Object.keys(entries)).toEqual(["photo.webp"]);
      expect(Buffer.from(entries["photo.webp"]!).subarray(8, 12).toString()).toBe("WEBP");
    } else {
      const pdf = await PDFDocument.load(entries["images.pdf"]!);
      expect(pdf.getPageCount()).toBe(1);
      expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.28, 1);
    }
  }
  await page.getByRole("button", { name: "Use PDF pages ZIP", exact: true }).click();
  await expect(libraryStatus(page)).toContainText("Template loaded");
  await page.getByRole("button", { name: "Clear inputs", exact: true }).click();
  const pdf = await pdfFixture("source.pdf", [100, 200]);
  await page.getByLabel("Input files").setInputFiles({ name: pdf.name, mimeType: pdf.blob.type, buffer: Buffer.from(await pdf.blob.arrayBuffer()) });
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(page.getByRole("status", { name: "Execution status" })).toHaveText("completed");
  const entries = unzipSync(await download(page, "Download stepfold.zip"));
  expect(Object.keys(entries)).toEqual(["source-page-1.pdf", "source-page-2.pdf"]);
  expect((await PDFDocument.load(entries["source-page-2.pdf"]!)).getPage(0).getWidth()).toBe(200);
});
