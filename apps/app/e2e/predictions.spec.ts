/** Predictions and certificates against a local Ethereum with its public test accounts. */
import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "serial" });
test("predict, certify, sell, and buy from another account", async ({ page }) => {
  await page.goto("#/predict");
  const text = `The bridge will reopen before June. ${Date.now()}`;
  await page.getByLabel("What will happen?").fill(text);
  const make = page.getByRole("button", { name: "Make the prediction" });
  await make.click();
  await page.getByRole("button", { name: "Test account 5" }).click();
  await make.click();
  await expect(page).toHaveURL(/#\/p\/31337\/0x/);
  await expect(page.getByText(/^Locked until/)).toBeVisible();
  expect(await page.locator("main").innerText()).not.toContain("bridge");

  await page.getByRole("button", { name: "Make a certificate" }).click();
  await page.getByRole("button", { name: "Sell" }).click();
  await page.getByRole("button", { name: "Put it up for sale" }).click();
  await expect(page.getByText("Enter a price, such as 0.05.")).toBeVisible();
  await page.getByLabel("Price in ETH").fill("0,05");
  await page.getByRole("button", { name: "Put it up for sale" }).click();
  await expect(page.getByText("for sale at 0.05 ETH")).toBeVisible();
  const url = page.url();

  // The author's own copy has the text, saved before anything was sent.
  await page.goto("#/drops");
  await expect(page.getByRole("link", { name: /The bridge will reopen/ })).toBeVisible();

  await page.goto("#/predict");
  await page.getByRole("button", { name: /^0x/ }).click();
  await page.getByRole("menuitem", { name: "Disconnect" }).click();
  await page.getByRole("button", { name: "Connect a wallet" }).click();
  await page.getByRole("button", { name: "Test account 4" }).click();
  await page.goto(url);
  await page.getByRole("button", { name: "Buy", exact: true }).click();
  await page.getByRole("button", { name: "Buy for 0.05 ETH" }).click();
  await expect(page.getByText("Owned by you")).toBeVisible();
});

test("the record counts what was made, and a sealed prediction can't be faked open", async ({ page }) => {
  await page.goto("#/predict");
  await page.locator("main li").first().waitFor();
  await expect(page.getByText("Can't be opened. It wasn't sealed properly.")).toBeVisible({ timeout: 20_000 });
  await page.goto("#/record/0x70997970C51812dc3A010C7d01b50e0d17dc79C8");
  await expect(page.getByText(/These are all \d+ predictions this account has made/)).toBeVisible();
  await expect(page.getByText(/^Prediction 1 of \d+$/)).toBeVisible();
});

test("record an ordinary drop and turn it into a certificate", async ({ page }) => {
  await page.goto("#/");
  await page.getByLabel("Text", { exact: true }).fill(`Sketch ${Date.now()}`);
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.getByRole("button", { name: "Connect a wallet" }).click();
  await page.getByRole("button", { name: "Test account 3" }).click();
  await page.getByRole("button", { name: "Record it" }).click();
  await page.getByRole("button", { name: "Make a certificate" }).click();
  await expect(page.getByText("Owned by you")).toBeVisible();
});
