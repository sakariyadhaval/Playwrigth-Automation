import { test as base, expect } from '@playwright/test';

// PrimeNG <p-dialog> hosts have a zero-height box (content is position:fixed), so Playwright reports open dialogs as hidden.
export const test = base.extend({
  // The first navigation to BaseCamp intermittently fails with net::ERR_UNEXPECTED during sign-in; retrying succeeds.
  page: async ({ page }, use) => {
    const goto = page.goto.bind(page);
    page.goto = (async (url: string, options?: Parameters<typeof goto>[1]) => {
      for (let attempt = 1; ; attempt++) {
        try {
          return await goto(url, options);
        } catch (error) {
          if (attempt >= 3 || !String(error).includes('ERR_UNEXPECTED')) throw error;
        }
      }
    }) as typeof page.goto;
    await use(page);
  },
  context: async ({ context }, use) => {
    await context.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = 'p-dialog{display:block;min-height:1px}';
        document.head.appendChild(style);
      });
    });
    await use(context);
  },
});

export { expect };
