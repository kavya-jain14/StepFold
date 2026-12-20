import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

function operation(page: Page, name: string) {
  return page.getByRole("list", { name: "Workflow operations" }).getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: new RegExp(name) }) });
}
async function add(page: Page, ...names: string[]) {
  for (const name of names) await page.getByRole("button", { name: `Add ${name}`, exact: true }).click();
}
async function run(page: Page, phase = "completed") {
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(page.getByRole("status", { name: "Execution status" })).toHaveText(phase, { timeout: 30_000 });
}
async function download(page: Page, name: string) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: `Download ${name}`, exact: true }).click();
  return readFile(await (await pending).path());
}
async function fixture(page: Page, noisy = false, mime = "image/png") {
  const data = await page.evaluate(({ noisy, mime }) => {
    const canvas = document.createElement("canvas");
    canvas.width = noisy ? 512 : 80; canvas.height = noisy ? 512 : 40;
    const ctx = canvas.getContext("2d")!;
    if (noisy) {
      const image = ctx.createImageData(512, 512);
      let state = 1234;
      for (let i = 0; i < image.data.length; i += 4) {
        for (let c = 0; c < 3; c++) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; image.data[i + c] = state >>> 24; }
        image.data[i + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
    } else {
      for (const [x, y, color] of [[0, 0, "#ff0000"], [40, 0, "#00ff00"], [0, 20, "#0000ff"]] as const) {
        ctx.fillStyle = color; ctx.fillRect(x, y, 40, 20);
      }
    }
    return canvas.toDataURL(mime);
  }, { noisy, mime });
  return { name: mime === "image/jpeg" ? "photo.jpg" : "photo.png", mimeType: mime, buffer: Buffer.from(data.split(",")[1]!, "base64") };
}
async function inspect(page: Page, bytes: Uint8Array, mime = "image/png") {
  return page.evaluate(async ({ bytes, mime }) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }));
    const canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d")!; ctx.drawImage(bitmap, 0, 0);
    const pixels = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]].map(([x, y]) =>
      [...ctx.getImageData(Math.floor(bitmap.width * x!), Math.floor(bitmap.height * y!), 1, 1).data]);
    const result = { width: bitmap.width, height: bitmap.height, pixels }; bitmap.close(); return result;
  }, { bytes: Array.from(bytes), mime });
}

test("crop, rotate/flip, metadata re-encoding and rename compose into actual PNG ZIP exports", async ({ page }) => {
  await page.goto("/dev/workflow");
  await page.getByLabel("Input files").setInputFiles(await fixture(page));
  await add(page, "Crop image", "Rotate and flip image", "Strip image metadata", "Batch rename", "Create ZIP");
  await operation(page, "Crop image").getByLabel("Left (%)").fill("25");
  await expect(page.getByRole("button", { name: "Run workflow", exact: true })).toBeDisabled();
  await operation(page, "Crop image").getByLabel("Crop width (%)").fill("50");
  await operation(page, "Rotate and flip image").getByLabel("Clockwise rotation (degrees)").selectOption("90");
  await operation(page, "Rotate and flip image").getByLabel("Flip horizontally after rotation").check();
  await operation(page, "Batch rename").getByLabel("Filename pattern ({name}, {n}; extension retained)").fill("result-{n}");
  await run(page);
  const archive = unzipSync(await download(page, "stepfold.zip"));
  expect(Object.keys(archive)).toEqual(["result-001.png"]);
  expect(await inspect(page, archive["result-001.png"]!)).toEqual({ width: 40, height: 40, pixels: [[255, 0, 0, 255], [0, 0, 255, 255], [0, 255, 0, 255], [0, 0, 0, 0]] });
});

test("all quarter turns and both flip axes preserve non-square geometry and alpha", async ({ page }) => {
  await page.goto("/dev/workflow");
  await page.getByLabel("Input files").setInputFiles(await fixture(page));
  await add(page, "Rotate and flip image");
  const controls = operation(page, "Rotate and flip image");
  const colors = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [0, 0, 0, 0]];
  for (const [angle, h, v, expected] of [
    ["90", false, false, [2, 0, 3, 1]], ["180", false, false, [3, 2, 1, 0]],
    ["270", false, false, [1, 3, 0, 2]], ["0", true, false, [1, 0, 3, 2]], ["0", false, true, [2, 3, 0, 1]],
  ] as const) {
    await controls.getByLabel("Clockwise rotation (degrees)").selectOption(angle);
    await controls.getByLabel("Flip horizontally after rotation").setChecked(h);
    await controls.getByLabel("Flip vertically after rotation").setChecked(v);
    await run(page);
    const output = await inspect(page, await download(page, "photo.png"));
    expect([output.width, output.height]).toEqual(angle === "90" || angle === "270" ? [40, 80] : [80, 40]);
    expect(output.pixels).toEqual(expected.map((i) => colors[i]));
  }
});

test("compression uses actual encoders, reaches a feasible target and reports an impossible target", async ({ page }) => {
  await page.goto("/dev/workflow");
  const input = await fixture(page, true);
  await page.getByLabel("Input files").setInputFiles(input);
  await add(page, "Compress image");
  const controls = operation(page, "Compress image");
  for (const format of ["image/webp", "image/jpeg"]) {
    await controls.getByLabel("Compression format").selectOption(format);
    await controls.getByLabel("Target KiB (0 = smallest tested output)").fill("100");
    await run(page);
    const bytes = await download(page, format === "image/jpeg" ? "photo.jpg" : "photo.webp");
    expect(bytes.length).toBeLessThanOrEqual(100 * 1024);
    expect(bytes.length).toBeLessThan(input.buffer.length);
    expect(await inspect(page, bytes, format)).toMatchObject({ width: 512, height: 512 });
  }
  await controls.getByLabel("Target KiB (0 = smallest tested output)").fill("0.001");
  await run(page, "failed");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Smallest result was");
  await expect(page.getByRole("list", { name: "Output artifacts" }).getByRole("listitem")).toHaveCount(0);
});

test("metadata strip removes JPEG comments and EXIF while applying orientation", async ({ page }) => {
  await page.goto("/dev/workflow");
  const source = await fixture(page, false, "image/jpeg");
  const comment = Buffer.from("STEPFOLD-private-comment");
  const header = Buffer.alloc(4); header[0] = 0xff; header[1] = 0xfe; header.writeUInt16BE(comment.length + 2, 2);
  // Real little-endian EXIF IFD: orientation=6 (90 degrees clockwise).
  const exif = Buffer.from("45786966000049492a0008000000010012010300010000000600000000000000", "hex");
  const app1 = Buffer.alloc(4); app1[0] = 0xff; app1[1] = 0xe1; app1.writeUInt16BE(exif.length + 2, 2);
  const input = Buffer.concat([source.buffer.subarray(0, 2), app1, exif, header, comment, source.buffer.subarray(2)]);
  await page.getByLabel("Input files").setInputFiles({ ...source, buffer: input });
  await add(page, "Strip image metadata");
  await run(page);
  const bytes = await download(page, "photo.jpg");
  expect(input.includes(comment)).toBe(true); expect(bytes.includes(comment)).toBe(false);
  expect(bytes.includes(Buffer.from("Exif\0\0"))).toBe(false);
  expect(await inspect(page, bytes, "image/jpeg")).toMatchObject({ width: 40, height: 80 });
});

test("image preview remains local, closes cleanly and does not invalidate downloads", async ({ page }) => {
  await page.goto("/dev/workflow");
  await page.evaluate(() => {
    const tracking = { created: [] as string[], revoked: [] as string[] };
    Object.assign(window, { previewTracking: tracking });
    const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => { const url = create(blob); tracking.created.push(url); return url; };
    URL.revokeObjectURL = (url) => { tracking.revoked.push(url); revoke(url); };
  });
  const external: string[] = [];
  page.on("request", (r) => { if (/^https?:/.test(r.url()) && (!r.url().startsWith("http://127.0.0.1:3100/") || r.method() !== "GET")) external.push(r.url()); });
  const input = await fixture(page);
  await page.getByLabel("Input files").setInputFiles(input);
  await add(page, "Batch rename");
  await run(page);
  await page.getByRole("button", { name: "Preview photo-001.png", exact: true }).click();
  const image = page.getByRole("img", { name: "Selected output preview" });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(80);
  const previewUrl = await image.getAttribute("src");
  expect(await download(page, "photo-001.png")).toEqual(input.buffer);
  await page.getByRole("button", { name: "Close preview", exact: true }).click();
  await expect(image).toHaveCount(0);
  const revoked = () => page.evaluate(() => (window as unknown as { previewTracking: { revoked: string[] } }).previewTracking.revoked);
  await expect.poll(revoked).toContain(previewUrl);
  expect(await download(page, "photo-001.png")).toEqual(input.buffer);
  await page.getByRole("button", { name: "Preview photo-001.png", exact: true }).click();
  await expect(image).toBeVisible();
  const secondUrl = await image.getAttribute("src");
  await operation(page, "Batch rename").getByLabel("Starting number").fill("2");
  await expect(image).toHaveCount(0);
  await expect.poll(revoked).toContain(secondUrl);
  expect(external).toEqual([]);
});

test("rename and ZIP retain exact bytes for mixed types and resolve filename collisions", async ({ page }) => {
  await page.goto("/dev/workflow");
  const files = [
    { name: "one.txt", mimeType: "text/plain", buffer: Buffer.from("first") },
    { name: "two.txt", mimeType: "text/plain", buffer: Buffer.from("second") },
    { name: "table.csv", mimeType: "text/csv", buffer: Buffer.from("a,b\n1,2") },
  ];
  await page.getByLabel("Input files").setInputFiles(files);
  await add(page, "Batch rename", "Create ZIP");
  await operation(page, "Batch rename").getByLabel("Filename pattern ({name}, {n}; extension retained)").fill("same");
  await run(page);
  const entries = unzipSync(await download(page, "stepfold.zip"));
  expect(Object.keys(entries)).toEqual(["same.txt", "same (2).txt", "same.csv"]);
  expect(Object.values(entries).map((bytes) => Buffer.from(bytes))).toEqual(files.map((f) => f.buffer));
});
