import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

async function png(page: Page, name = "photo.png", width = 120, height = 60) {
  const data = await page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#3c77a1";
    context.fillRect(0, 0, width, height);
    return canvas.toDataURL("image/png");
  }, { width, height });
  return { name, mimeType: "image/png", buffer: Buffer.from(data.split(",")[1]!, "base64") };
}

function operations(page: Page) { return page.getByRole("list", { name: "Workflow operations" }); }
function operation(page: Page, name: string) { return operations(page).getByRole("listitem").filter({ has: page.getByRole("heading", { name: new RegExp(name) }) }); }
function add(page: Page, tool: string) { return page.getByRole("button", { name: `Add ${tool}`, exact: true }).click(); }
function status(page: Page) { return page.getByRole("status", { name: "Execution status" }); }

async function download(page: Page, name: string) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: `Download ${name}`, exact: true }).click();
  const item = await pending;
  expect(item.suggestedFilename()).toBe(name);
  return readFile(await item.path());
}

test("constructs and keyboard-reorders a dynamic pipeline, validates configuration and downloads resized PNG", async ({ page }) => {
  await page.goto("/dev/workflow");
  await page.getByLabel("Workflow name").fill("Batch photos");
  await page.getByLabel("Input files").setInputFiles(await png(page));
  await add(page, "Resize image");
  await add(page, "Create ZIP");
  await add(page, "Convert image");
  await expect(page.getByTestId("workflow-validation")).toContainText("cannot accept");
  await expect(page.getByRole("button", { name: "Run workflow" })).toBeDisabled();

  const handle = operation(page, "Create ZIP").getByRole("button", { name: "Drag Create ZIP" });
  await handle.focus();
  await page.keyboard.press("Space");
  await expect(handle).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("status").filter({ hasText: "Moving Create ZIP over Convert image" })).toHaveCount(1);
  await page.keyboard.press("Space");
  await expect(operations(page).getByRole("heading")).toHaveText(["1. Resize image", "2. Convert image", "3. Create ZIP"]);
  await expect(page.getByRole("button", { name: "Run workflow" })).toBeEnabled();

  const resize = operation(page, "Resize image");
  await resize.getByLabel("Maximum width").fill("0");
  await expect(page.getByTestId("workflow-validation")).toContainText("Invalid configuration");
  await expect(page.getByRole("button", { name: "Run workflow" })).toBeDisabled();
  await resize.getByLabel("Maximum width").fill("40");
  await resize.getByLabel("Maximum height").fill("40");
  await operation(page, "Convert image").getByLabel("Output format").selectOption("image/png");
  await operation(page, "Create ZIP").getByLabel("Archive filename").fill("dynamic.zip");
  await page.getByRole("button", { name: "Run workflow" }).click();
  await expect(status(page)).toHaveText("completed", { timeout: 30_000 });
  const bytes = await download(page, "dynamic.zip");
  const entries = unzipSync(bytes);
  expect(Object.keys(entries)).toEqual(["photo.png"]);
  const encoded = Buffer.from(entries["photo.png"]!);
  expect([...encoded.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(encoded.readUInt32BE(16)).toBe(40);
  expect(encoded.readUInt32BE(20)).toBe(20);
  await expect(page.getByRole("list", { name: "Input artifacts" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Step execution" }).getByRole("listitem")).toHaveText([
    "Resize image: completed (100%)", "Convert image: completed (100%)", "Create ZIP: completed (100%)",
  ]);
  await operation(page, "Create ZIP").getByLabel("Archive filename").fill("rerun.zip");
  await expect(page.getByRole("button", { name: "Download dynamic.zip" })).toHaveCount(0);
  await page.getByRole("button", { name: "Run workflow" }).click();
  await expect(status(page)).toHaveText("completed");
  expect(Object.keys(unzipSync(await download(page, "rerun.zip")))).toEqual(["photo.png"]);
});

test("pointer drag and accessible buttons reorder operations without losing their configuration", async ({ page }) => {
  await page.goto("/dev/workflow");
  await add(page, "Resize image");
  await add(page, "Convert image");
  await add(page, "Create ZIP");
  await operation(page, "Convert image").getByLabel("Output format").selectOption("image/jpeg");
  const handle = operation(page, "Convert image").getByRole("button", { name: "Drag Convert image" });
  const destination = operation(page, "Resize image").getByRole("button", { name: "Drag Resize image" });
  await handle.scrollIntoViewIfNeeded();
  const start = (await handle.boundingBox())!;
  const end = (await destination.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 - 10, { steps: 2 });
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 12 });
  // dnd-kit PointerSensor keeps its document click suppressor for 50 ms after drop.
  // Let that intentional ghost-click guard detach before testing a separate button click.
  await page.mouse.up();
  await page.waitForTimeout(100);
  await expect(operations(page).getByRole("heading")).toHaveText(["1. Convert image", "2. Resize image", "3. Create ZIP"]);
  await expect(operation(page, "Convert image").getByLabel("Output format")).toHaveValue("image/jpeg");
  await operation(page, "Resize image").getByRole("button", { name: "Move Resize image up" }).click();
  await expect(operations(page).getByRole("heading")).toHaveText(["1. Resize image", "2. Convert image", "3. Create ZIP"]);
  await operation(page, "Convert image").getByRole("button", { name: "Remove Convert image" }).click();
  await expect(operations(page).getByRole("heading")).toHaveText(["1. Resize image", "2. Create ZIP"]);
});

test("ZIP-only workflow accepts multiple file categories and preserves actual uploaded bytes", async ({ page }) => {
  await page.goto("/dev/workflow");
  const photo = await png(page);
  const csv = { name: "table.csv", mimeType: "text/csv", buffer: Buffer.from("name,value\nA,42\n") };
  await page.getByLabel("Input files").setInputFiles([photo, csv]);
  await add(page, "Create ZIP");
  await page.getByRole("button", { name: "Run workflow" }).click();
  await expect(status(page)).toHaveText("completed", { timeout: 30_000 });
  const entries = unzipSync(await download(page, "stepfold.zip"));
  expect(Buffer.from(entries["photo.png"]!)).toEqual(photo.buffer);
  expect(Buffer.from(entries["table.csv"]!)).toEqual(csv.buffer);
  await page.getByRole("button", { name: "Remove input table.csv" }).click();
  await expect(page.getByRole("button", { name: "Download stepfold.zip" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Input artifacts" }).getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Reset workflow" }).click();
  await expect(operations(page).getByRole("listitem")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Input artifacts" }).getByRole("listitem")).toHaveCount(0);
});

test("cancels a dynamically configured real batch, keeps inputs, and allows rerun", async ({ page }) => {
  await page.goto("/dev/workflow");
  const input = await png(page, "batch.png", 600, 400);
  await page.getByLabel("Input files").setInputFiles(Array.from({ length: 35 }, (_, index) => ({ ...input, name: `batch-${index}.png` })));
  await add(page, "Resize image");
  await add(page, "Convert image");
  await add(page, "Create ZIP");
  await page.getByRole("button", { name: "Run workflow" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(status(page)).toHaveText("cancelled");
  await expect(page.getByRole("list", { name: "Input artifacts" }).getByRole("listitem")).toHaveCount(35);
  await expect(page.getByRole("list", { name: "Output artifacts" }).getByRole("listitem")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear inputs" }).click();
  await page.getByLabel("Input files").setInputFiles(input);
  await page.getByRole("button", { name: "Run workflow" }).click();
  await expect(status(page)).toHaveText("completed", { timeout: 30_000 });
  expect(Object.keys(unzipSync(await download(page, "stepfold.zip")))).toEqual(["batch.webp"]);
});
