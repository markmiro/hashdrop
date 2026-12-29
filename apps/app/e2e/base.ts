import { expect, type Page, test as base } from "@playwright/test";

/** Any uncaught error on the page fails the test, including Huet refusing a class. */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await use(page);
    expect(errors).toEqual([]);
  },
});
export { expect, type Page };
