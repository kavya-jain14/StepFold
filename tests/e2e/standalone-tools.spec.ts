import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("registry tool pages render metadata without JavaScript, stay noindex and reject unknown tools", async ({ request }) => {
  // Discover links from server HTML rather than importing browser-only worker adapters into Node.
  const catalog = await (await request.get("/tools")).text();
  const links = [...catalog.matchAll(/<a[^>]*href="(\/tools\/[a-z-]+)"[^>]*>([^<]+)<\/a>/g)];
  expect(links).toHaveLength(12);
  for (const [, path, name] of links) {
    const response = await request.get(path!);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain(`<h1>${name}</h1>`);
    expect(html).toContain(`<title>${name} — STEPFOLD</title>`);
    expect(html).toContain('name="description"');
    expect(html).toContain('content="noindex, nofollow"');
  }
  expect((await request.get("/tools/not-implemented")).status()).toBe(404);
});

test("search finds implemented tools and standalone resize exports real processed bytes", async ({ page }) => {
  await page.goto("/tools");
  await expect(page.getByRole("status")).toHaveText("12 tools found");
  await page.getByLabel("Search tools").fill("resize image");
  await expect(page.getByRole("status")).toHaveText("1 tools found");
  await page.getByRole("link", { name: "Resize image", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Resize image", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Run tool", exact: true })).toBeDisabled();
  const unexpectedRequests: string[] = [];
  page.on("request", (r) => { if (/^https?:/.test(r.url()) && (!r.url().startsWith("http://127.0.0.1:3100/") || r.method() !== "GET")) unexpectedRequests.push(r.url()); });
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 100; canvas.height = 50;
    const ctx = canvas.getContext("2d")!; ctx.fillStyle = "#ff0000"; ctx.fillRect(0, 0, 100, 50);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  await page.getByLabel("Input files").setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: Buffer.from(encoded, "base64") });
  await page.getByLabel("Maximum width").fill("40");
  await page.getByRole("button", { name: "Run tool", exact: true }).click();
  await expect(page.getByRole("status", { name: "Execution status" })).toHaveText("completed");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download sample.png", exact: true }).click();
  const bytes = await readFile(await (await pending).path());
  expect(bytes.readUInt32BE(16)).toBe(40); expect(bytes.readUInt32BE(20)).toBe(20);
  await page.getByRole("button", { name: "Preview sample.png", exact: true }).click();
  await expect(page.getByRole("img", { name: "Selected output preview" })).toBeVisible();
  await page.getByLabel("Maximum width").fill("30");
  await expect(page.getByRole("img", { name: "Selected output preview" })).toHaveCount(0);
  expect(unexpectedRequests).toEqual([]);
});
