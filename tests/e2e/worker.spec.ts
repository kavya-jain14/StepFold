import { expect, test } from "@playwright/test";

test("production bundle executes a real module worker using transferred bytes", async ({ page }) => {
  await page.goto("/dev/worker");
  await page.getByRole("button", { name: "Verify worker" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("homepage opens the workflow editor with individual tools secondary", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "One upload. Several tools. One finished file." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Build a workflow" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Run workflow" })).toBeDisabled();
  await page.getByRole("link", { name: "Browse individual tools" }).click();
  await page.getByRole("link", { name: "Build a multi-tool workflow" }).click();
  await expect(page.getByLabel("Input files")).toBeVisible();
});
