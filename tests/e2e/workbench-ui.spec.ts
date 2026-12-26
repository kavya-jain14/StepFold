import { expect, test } from "@playwright/test";

test("tool shelf search, keyboard ordering and navigation preserve the workflow", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Customize steps", { exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Find a tool" });
  await search.fill("resize");
  await expect(page.getByRole("button", { name: "Add Convert image", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add Resize image", exact: true }).click();
  await expect(page.getByRole("status", { name: "Tool selection" })).toHaveText("Resize image added as step 1.");
  await search.fill("convert");
  await page.getByRole("button", { name: "Add Convert image", exact: true }).click();
  const operations = page.getByRole("list", { name: "Workflow operations" });
  await expect(operations).toContainText("From step 1’s output");
  const up = page.getByRole("button", { name: "Move Convert image up", exact: true });
  await up.focus();
  await page.keyboard.press("Enter");
  await expect(operations.getByRole("heading")).toHaveText(["1. Convert image", "2. Resize image"]);
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Saved" }).click();
  await expect(page.getByRole("heading", { name: "Workflow configurations" })).toBeInViewport();
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Build" }).click();
  await expect(operations.getByRole("heading")).toHaveText(["1. Convert image", "2. Resize image"]);
});

test("mobile file drop and tool shelf fit without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByText("Customize steps", { exact: true }).click();
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(["hello"], "notes.txt", { type: "text/plain" }));
    return data;
  });
  await expect(page.getByRole("button", { name: "Save new workflow", exact: true })).toBeEnabled();
  await page.locator(".file-drop").dispatchEvent("drop", { dataTransfer: transfer });
  await expect(page.getByRole("list", { name: "Input artifacts" })).toContainText("notes.txt");
  await page.getByRole("searchbox", { name: "Find a tool" }).fill("zip");
  await page.getByRole("button", { name: "Add Create ZIP", exact: true }).click();
  await expect(page.getByRole("button", { name: "Run workflow", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await transfer.dispose();
});
