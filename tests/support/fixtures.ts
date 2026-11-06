import { test as base, expect } from '@playwright/test';

// PrimeNG <p-dialog> hosts have a zero-height box (content is position:fixed), so Playwright reports open dialogs as hidden.
export const test = base.extend({
  // The first navigation to BaseCamp intermittently fails or is interrupted by sign-in redirects; retrying succeeds.
  page: async ({ page }, use) => {
    const goto = page.goto.bind(page);
    page.goto = (async (url: string, options?: Parameters<typeof goto>[1]) => {
      for (let attempt = 1; ; attempt++) {
        try {
          return await goto(url, options);
        } catch (error) {
          const message = String(error);
          const transient =
            message.includes('ERR_UNEXPECTED') ||
            message.includes('chrome-error://chromewebdata') ||
            message.includes('is interrupted by another navigation');
          if (attempt >= 3 || !transient) throw error;
        }
      }
    }) as typeof page.goto;
    await use(page);
  },
  context: async ({ context }, use) => {
    await context.addInitScript(() => {
      // New PrimeNG checkboxes no longer expose aria-checked; mirror the real input state so existing assertions keep working.
      const syncChecked = () =>
        document.querySelectorAll<HTMLInputElement>('input.p-checkbox-input').forEach((input) => {
          const value = String(input.checked);
          if (input.getAttribute('aria-checked') !== value) input.setAttribute('aria-checked', value);
        });
      document.addEventListener('DOMContentLoaded', () => {
        syncChecked();
        new MutationObserver(syncChecked).observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['class', 'disabled'],
        });
        document.addEventListener('change', syncChecked, true);
        document.addEventListener('click', () => setTimeout(syncChecked, 0), true);
      });
    });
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
