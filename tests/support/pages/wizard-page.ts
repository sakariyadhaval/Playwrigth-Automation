import { Page } from '@playwright/test';
import * as E from '../elements';

// Kept apart from workgroup-pages.ts so fixtures.ts can import it without a circular dependency.
export class WizardPage {
  constructor(readonly page: Page) {}

  next = () => this.page.locator(E.NEXT_BUTTON).first();
}
