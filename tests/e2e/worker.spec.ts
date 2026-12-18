import { expect, test } from "@playwright/test";

test("production bundle executes a real module worker using transferred bytes", async ({ page }) => {
  await page.goto("/dev/worker");
  await page.getByRole("button", { name: "Verify worker" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("development shell explicitly does not advertise unavailable tools", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "STEPFOLD" })).toBeVisible();
  await expect(page.getByText("Public tools are not available yet.", { exact: false })).toBeVisible();
});
