import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

type Mime = "image/png" | "image/jpeg" | "image/webp";

async function imageFixture(page: Page, name: string, width: number, height: number, mimeType: Mime, transparent = false) {
  const data = await page.evaluate(({ width, height, mimeType, transparent }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#d02020";
    ctx.fillRect(transparent ? width / 2 : 0, 0, transparent ? width / 2 : width, height);
    return canvas.toDataURL(mimeType, 0.95);
  }, { width, height, mimeType, transparent });
  expect(data.startsWith(`data:${mimeType};base64,`)).toBe(true);
  return { name, mimeType, buffer: Buffer.from(data.split(",")[1]!, "base64") };
}

async function decodedImage(page: Page, bytes: Uint8Array, mime: Mime) {
  return page.evaluate(async ({ bytes, mime }) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    const left = [...ctx.getImageData(Math.floor(bitmap.width / 4), Math.floor(bitmap.height / 2), 1, 1).data];
    const right = [...ctx.getImageData(Math.floor(bitmap.width * 0.75), Math.floor(bitmap.height / 2), 1, 1).data];
    const dimensions = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return { ...dimensions, left, right };
  }, { bytes: Array.from(bytes), mime });
}

async function downloadArchive(page: Page) {
  const promise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download ZIP" }).click();
  const download = await promise;
  const path = await download.path();
  const bytes = await readFile(path);
  // ZIP local file header, then inspect every actual entry.
  expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
  return { name: download.suggestedFilename(), entries: unzipSync(bytes) };
}

test("resizes PNG and JPEG, converts both to JPEG, handles filename collisions and exports real ZIP bytes", async ({ page }) => {
  await page.goto("/dev/pipeline");
  const png = await imageFixture(page, "photo.png", 120, 60, "image/png", true);
  const jpg = await imageFixture(page, "photo.jpg", 60, 120, "image/jpeg");
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) requests.push(`${request.method()} ${new URL(request.url()).origin}`);
  });
  await page.getByLabel("Images").setInputFiles([png, jpg]);
  await page.getByLabel("Maximum width").fill("40");
  await page.getByLabel("Maximum height").fill("40");
  await page.getByLabel("Output format").selectOption("image/jpeg");
  await page.getByLabel("Archive filename").fill("photos.zip");
  await page.getByRole("button", { name: "Run pipeline" }).click();
  await expect(page.getByRole("status")).toHaveText("Complete.", { timeout: 30_000 });
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "1");
  const archive = await downloadArchive(page);
  expect(archive.name).toBe("photos.zip");
  expect(Object.keys(archive.entries)).toEqual(["photo.jpg", "photo (2).jpg"]);
  const first = archive.entries["photo.jpg"]!;
  const second = archive.entries["photo (2).jpg"]!;
  expect([...first.slice(0, 2)]).toEqual([0xff, 0xd8]);
  const firstImage = await decodedImage(page, first, "image/jpeg");
  expect(firstImage).toMatchObject({ width: 40, height: 20 });
  expect(firstImage.left.slice(0, 3).every((channel) => channel > 235)).toBe(true);
  expect(firstImage.right[0]).toBeGreaterThan(170);
  expect(firstImage.right[1]).toBeLessThan(80);
  expect(await decodedImage(page, second, "image/jpeg")).toMatchObject({ width: 20, height: 40 });
  expect(requests.every((request) => request === "GET http://127.0.0.1:3100")).toBe(true);
});

test("processes WebP inputs and preserves transparency when converted to PNG", async ({ page }) => {
  await page.goto("/dev/pipeline");
  const input = await imageFixture(page, "transparent.webp", 80, 40, "image/webp", true);
  await page.getByLabel("Images").setInputFiles(input);
  await page.getByLabel("Maximum width").fill("30");
  await page.getByLabel("Maximum height").fill("30");
  await page.getByLabel("Output format").selectOption("image/png");
  await page.getByRole("button", { name: "Run pipeline" }).click();
  await expect(page.getByRole("status")).toHaveText("Complete.", { timeout: 30_000 });
  const { entries } = await downloadArchive(page);
  const result = entries["transparent.png"]!;
  expect([...result.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const image = await decodedImage(page, result, "image/png");
  expect(image).toMatchObject({ width: 30, height: 15 });
  expect(image.left[3]).toBe(0);
  expect(image.right[3]).toBe(255);
});

test("exports genuine WebP and does not upscale by default", async ({ page }) => {
  await page.goto("/dev/pipeline");
  await page.getByLabel("Images").setInputFiles(await imageFixture(page, "tiny.png", 20, 10, "image/png"));
  await page.getByRole("button", { name: "Run pipeline" }).click();
  await expect(page.getByRole("status")).toHaveText("Complete.", { timeout: 30_000 });
  const { entries } = await downloadArchive(page);
  const result = entries["tiny.webp"]!;
  expect(Buffer.from(result.slice(8, 12)).toString("ascii")).toBe("WEBP");
  expect(await decodedImage(page, result, "image/webp")).toMatchObject({ width: 20, height: 10 });
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByRole("link", { name: "Download ZIP" })).toHaveCount(0);
});

test("rejects corrupt and oversized image headers rather than creating an archive", async ({ page }) => {
  await page.goto("/dev/pipeline");
  await page.getByLabel("Images").setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await page.getByRole("button", { name: "Run pipeline" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("fake.png");
  await expect(page.getByRole("status")).toHaveText("Failed.");
  await expect(page.getByRole("link", { name: "Download ZIP" })).toHaveCount(0);
  const oversized = await imageFixture(page, "too-large.png", 20, 10, "image/png");
  oversized.buffer.writeUInt32BE(9000, 16);
  await page.getByLabel("Images").setInputFiles(oversized);
  await page.getByRole("button", { name: "Run pipeline" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("decoding limit");
  await expect(page.getByRole("link", { name: "Download ZIP" })).toHaveCount(0);
});

test("cancels a live batch and allows a fresh successful run", async ({ page }) => {
  await page.goto("/dev/pipeline");
  const input = await imageFixture(page, "batch.png", 600, 400, "image/png");
  await page.getByLabel("Images").setInputFiles(Array.from({ length: 35 }, (_, index) => ({ ...input, name: `batch-${index}.png` })));
  await page.getByRole("button", { name: "Run pipeline" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("status")).toHaveText("Cancelled.");
  await expect(page.getByRole("link", { name: "Download ZIP" })).toHaveCount(0);
  await page.getByLabel("Images").setInputFiles(input);
  await page.getByRole("button", { name: "Run pipeline" }).click();
  await expect(page.getByRole("status")).toHaveText("Complete.", { timeout: 30_000 });
  expect(Object.keys((await downloadArchive(page)).entries)).toEqual(["batch.webp"]);
});
