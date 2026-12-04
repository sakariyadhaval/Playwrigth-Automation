import { execFileSync } from 'child_process';
import * as path from 'path';
import type { Page } from '@playwright/test';
import * as E from './elements';

const SMARTCARD_SCRIPT = path.join(__dirname, 'smartcard.ps1');

// Inputs go through env vars so the PIN is never shown in the process list.
function runSmartCardScript(action: 'cert' | 'pin', env: Record<string, string>) {
  const output = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SMARTCARD_SCRIPT], {
    env: { ...process.env, PW_SC_ACTION: action, ...env },
    encoding: 'utf8',
  });
  console.log(output.trim());
}

// The certificate picker and PIN prompt are native windows, so they are driven through Windows UI Automation.
async function completeSmartCardPrompts(page: Page) {
  try {
    await page.getByText('Sign in with your certificate').first().waitFor({ state: 'visible', timeout: 60_000 });
  } catch {
    return;
  }
  runSmartCardScript('cert', { PW_SC_CERT: process.env.SMARTCARD_CERT ?? 'Affiliate' });
  const pin = process.env.SMARTCARD_PIN;
  if (!pin || !/^\d+$/.test(pin.trim())) {
    console.log('SMARTCARD_PIN is not set (digits only), so the PIN must be entered manually.');
    return;
  }
  runSmartCardScript('pin', { PW_SC_PIN: pin.trim() });
}

/** Completes the Microsoft Entra ID email + smart-card sign-in when the page was redirected to it. */
export async function signInIfRedirected(page: Page, email = process.env.SMARTCARD_EMAIL ?? 'dhavalkumar.sakariya@va.gov') {
  await page.waitForURL(/login\.microsoftonline\.com|jira\.devops\.va\.gov\/browse/, { timeout: 60_000 }).catch(() => undefined);
  if (!page.url().includes('login.microsoftonline.com')) return;
  // Microsoft can skip the email page and go straight to the certificate prompt.
  const emailInput = page.locator(E.SIGN_IN_EMAIL_INPUT).first();
  if (await emailInput.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false)) {
    await emailInput.fill(email);
    await page.locator(E.SIGN_IN_NEXT_BUTTON).first().click();
  }
  await completeSmartCardPrompts(page);
}
