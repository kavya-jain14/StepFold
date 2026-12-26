import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function image(page: Page, noisy = false) {
  const base64 = await page.evaluate((noise) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = noise ? 512 : 20;
    const ctx = canvas.getContext("2d")!;
    const pixels = ctx.createImageData(canvas.width, canvas.height);
    let state = 123;
    for (let i = 0; i < pixels.data.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        pixels.data[i + c] = noise ? state >>> 24 : 120;
      }
      pixels.data[i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/png").split(",")[1]!;
  }, noisy);
  return { name: "photo.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}
const status = (page: Page) => page.getByRole("status", { name: "Execution status" });
const prepare = (page: Page) => page.getByRole("button", { name: "Prepare size-target workflow" }).click();

test("upload, choose a target, review and download verified bytes without opening the builder", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("searchbox", { name: "Find a tool" })).toBeHidden();
  await page.getByLabel("Input files").setInputFiles(await image(page, true));
  await expect(page.getByRole("list", { name: "Input artifacts" })).toContainText("512 × 512 encoded pixels");
  await page.getByLabel("Maximum size per image (KB)").fill("50");
  await prepare(page);
  await expect(page.getByRole("region", { name: "Prepared plan" })).toContainText("50,000 bytes per image");
  await expect(status(page)).toHaveText("idle");
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(status(page)).toHaveText("completed");
  await expect(page.getByRole("list", { name: "Output artifacts" })).toContainText("Size target met");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download photo.jpg", exact: true }).click();
  const bytes = await readFile(await (await pending).path());
  expect(bytes.byteLength).toBeLessThanOrEqual(50_000);
  expect([...bytes.subarray(0, 2)]).toEqual([255, 216]);
  await page.getByText("Customize steps", { exact: true }).click();
  await page.getByRole("button", { name: "Add Convert image", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Compression is followed" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Prepared plan" })).not.toContainText("Current limit");
  await expect(page.getByRole("list", { name: "Output artifacts" }).getByRole("listitem")).toHaveCount(0);
});

test("unreachable target fails honestly and explicit resizing permits recovery", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Input files").setInputFiles(await image(page, true));
  await page.getByLabel("Maximum size per image (KB)").fill("1");
  await prepare(page);
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(status(page)).toHaveText("failed");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("photo.png: Could not reach");
  await expect(page.getByRole("list", { name: "Output artifacts" }).getByRole("listitem")).toHaveCount(0);
  await page.getByLabel("Also resize to help reach the limit").check();
  await page.getByLabel("Maximum long edge (px)").fill("32");
  await prepare(page);
  await expect(page.getByRole("list", { name: "Prepared steps" }).getByRole("listitem")).toHaveText(["Resize image", "Compress image"]);
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(status(page)).toHaveText("completed");
  await expect(page.getByRole("list", { name: "Output artifacts" })).toContainText("Size target met");
});

test("tiny inputs and batches can meet a target without requiring an additional reduction", async ({ page }) => {
  await page.goto("/");
  const file = await image(page);
  await page.getByLabel("Input files").setInputFiles([file, { ...file, name: "second.png" }]);
  await prepare(page);
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(status(page)).toHaveText("completed");
  await expect(page.getByRole("list", { name: "Output artifacts" }).getByText("Size target met", { exact: false })).toHaveCount(2);
});

test("mixed uploads and type-changing chains show only compatible tools", async ({ page }) => {
  await page.goto("/");
  const file = await image(page);
  await page.getByLabel("Input files").setInputFiles([file, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") }]);
  await expect(page.getByRole("button", { name: "Prepare size-target workflow" })).toHaveCount(0);
  await page.getByText("Customize steps", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Add Resize image", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove input notes.txt", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add Resize image", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add Images to PDF", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add Resize image", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add Merge PDFs", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add Create ZIP", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add Merge PDFs", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add Batch rename", exact: true })).toBeVisible();
});
