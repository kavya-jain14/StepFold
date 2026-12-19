import { expect, test, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { pdfFixture, inspectPdf } from "../helpers/pdf";

function operation(page: Page, name: string) {
  return page.getByRole("list", { name: "Workflow operations" }).getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: new RegExp(name) }) });
}
async function add(page: Page, names: string[]) {
  for (const name of names) await page.getByRole("button", { name: `Add ${name}`, exact: true }).click();
}
async function run(page: Page) {
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(page.getByRole("status", { name: "Execution status" })).toHaveText("completed", { timeout: 30_000 });
}
async function download(page: Page, name: string) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: `Download ${name}`, exact: true }).click();
  return readFile(await (await pending).path());
}

test("real image resize → PDF → split → merge → reverse → ZIP in browser workers", async ({ page }, info) => {
  await page.goto("/dev/workflow");
  const requests: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http://127.0.0.1:3100/") || request.method() !== "GET") requests.push(request.url());
  });
  const images = await page.evaluate(() => ["image/png", "image/jpeg", "image/webp"].map((mime, index) => {
    const canvas = document.createElement("canvas");
    canvas.width = index === 1 ? 60 : 120;
    canvas.height = index === 1 ? 120 : 60;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#e02030";
    ctx.fillRect(0, 0, canvas.width / 2, canvas.height);
    return canvas.toDataURL(mime);
  }));
  await page.getByLabel("Input files").setInputFiles(images.map((data, index) => ({
    name: ["a.png", "b.jpg", "c.webp"][index]!, mimeType: data.slice(5, data.indexOf(";")), buffer: Buffer.from(data.split(",")[1]!, "base64"),
  })));
  await add(page, ["Resize image", "Images to PDF", "Split PDF", "Merge PDFs", "Reorder PDF pages", "Create ZIP"]);
  await operation(page, "Resize image").getByLabel("Maximum width").fill("40");
  await operation(page, "Resize image").getByLabel("Maximum height").fill("40");
  await operation(page, "Images to PDF").getByLabel("Page size").selectOption("image");
  await operation(page, "Images to PDF").getByLabel("Page margin (points)").fill("0");
  await run(page);
  const entries = unzipSync(await download(page, "stepfold.zip"));
  expect(Object.keys(entries)).toEqual(["merged-reordered.pdf"]);
  const bytes = entries["merged-reordered.pdf"]!;
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([[40, 20], [20, 40], [40, 20]]);
  expect(pdf.getPages().every((p) => p.node.Resources()?.has(pdf.context.obj("XObject")))).toBe(true);
  await writeFile(info.outputPath("image-workflow.pdf"), bytes);
  expect(requests).toEqual([]);
});

test("PDF uploads preserve page content through merge, explicit reorder, split and ZIP", async ({ page }, info) => {
  await page.goto("/dev/workflow");
  const a = await pdfFixture("a.pdf", [100, 200]);
  const b = await pdfFixture("b.pdf", [300]);
  await page.getByLabel("Input files").setInputFiles(await Promise.all([a, b].map(async (input) => ({
    name: input.name, mimeType: input.blob.type, buffer: Buffer.from(await input.blob.arrayBuffer()),
  }))));
  await add(page, ["Merge PDFs", "Reorder PDF pages", "Split PDF", "Create ZIP"]);
  await operation(page, "Reorder PDF pages").getByLabel('Page order ("reverse" or e.g. 3,1,2)').fill("3,1,2");
  await run(page);
  const entries = unzipSync(await download(page, "stepfold.zip"));
  const original = [...await inspectPdf(a.blob), ...await inspectPdf(b.blob)];
  const result = (await Promise.all(Object.values(entries).map((bytes) => inspectPdf(new Blob([new Uint8Array(bytes)]))))).flat();
  expect(result).toEqual([original[2], original[0], original[1]]);
  for (const [name, bytes] of Object.entries(entries)) await writeFile(info.outputPath(name), bytes);
});

test("PDF errors expose the filename and allow correction without stale outputs", async ({ page }) => {
  await page.goto("/dev/workflow");
  await page.getByLabel("Input files").setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a PDF") });
  await add(page, ["Merge PDFs"]);
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(page.getByRole("status", { name: "Execution status" })).toHaveText("failed");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("broken.pdf");
  await expect(page.getByRole("list", { name: "Output artifacts" }).getByRole("listitem")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear inputs", exact: true }).click();
  const input = await pdfFixture("valid.pdf", [100]);
  await page.getByLabel("Input files").setInputFiles({ name: input.name, mimeType: input.blob.type, buffer: Buffer.from(await input.blob.arrayBuffer()) });
  await run(page);
  expect((await PDFDocument.load(await download(page, "merged.pdf"))).getPageCount()).toBe(1);
});

test("cancels PDF worker execution, retains inputs and successfully reruns", async ({ page }) => {
  await page.goto("/dev/workflow");
  const source = await pdfFixture("source.pdf", [100, 200]);
  const buffer = Buffer.from(await source.blob.arrayBuffer());
  await page.getByLabel("Input files").setInputFiles(Array.from({ length: 50 }, (_, i) => ({
    name: `source-${i}.pdf`, mimeType: "application/pdf", buffer,
  })));
  await add(page, ["Merge PDFs"]);
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("status", { name: "Execution status" })).toHaveText("cancelled");
  await expect(page.getByRole("list", { name: "Input artifacts" }).getByRole("listitem")).toHaveCount(50);
  await expect(page.getByRole("list", { name: "Output artifacts" }).getByRole("listitem")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear inputs", exact: true }).click();
  await page.getByLabel("Input files").setInputFiles({ name: source.name, mimeType: "application/pdf", buffer });
  await run(page);
  expect((await PDFDocument.load(await download(page, "merged.pdf"))).getPageCount()).toBe(2);
});
