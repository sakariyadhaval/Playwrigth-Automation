import type { Page } from '@playwright/test';
import { sharedBrowserTest as test, expect } from './support/fixtures';
import { appPath, appRoute, appUrl, config } from './support/config';
import * as E from './support/elements';
import { nextWorkgroupSequence } from './support/helpers';

const CUSTOMER_COLUMNS = [
  'Customer Name',
  'Email Address',
  'AD Account',
  'Customer Type',
  'Is Contractor',
  'Phone',
  'Auth Expiration Date',
];

test('manage-customers.spec -> Manage Customers: verify the page layout, search controls, and customer list', async ({ page }) => {
  await page.goto(process.env.BASE_URL ?? config.baseUrl);
  await expect(page).toHaveTitle(config.expectedTitle);
  await expect(page.locator(E.HOME_BODY), 'BaseCamp home page body is displayed').toBeVisible();

  const homeUrl = page.url();
  await page.getByText('Manage Customers', { exact: true }).first().click();
  await expect(page).not.toHaveURL(homeUrl);
  expect(page.url(), 'Manage Customers page is displayed').toContain(appPath('/customers'));

  await expect(
    page.getByRole('heading', { name: 'Manage Customers' }),
    'Manage Customers heading is displayed',
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add Customer' }), 'Add Customer button is displayed').toBeVisible();

  await expect(page.getByText('Search for Customers where'), 'Search criteria label is displayed').toBeVisible();
  await expect(
    page.getByRole('combobox', { name: '-- Select search criteria --' }),
    'Search criteria dropdown is displayed',
  ).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: /Enter text for searching/ }),
    'Search text box is displayed',
  ).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Show Deleted Customers' }), 'Show Deleted Customers checkbox is unchecked by default')
    .not.toBeChecked();

  const table = page.locator('table').first();
  for (const column of CUSTOMER_COLUMNS) {
    await expect(
      table.locator('th', { hasText: column }).first(),
      `Customer table has the '${column}' column`,
    ).toBeVisible();
  }

  const rows = table.locator('tbody tr');
  await expect(rows.first(), 'Customer table lists customers').toBeVisible();
  expect(await rows.count(), 'Customer table lists more than one customer').toBeGreaterThan(1);
  await expect(
    rows.first().getByRole('button', { name: 'Select' }),
    'Each customer row has a Select button',
  ).toBeVisible();
});

test('Manage Customers: search with each criteria using values from the first listed customer', async ({ page }) => {
  test.setTimeout(5 * 60 * 1000);
  await page.goto(appUrl('/customers'));

  const rows = page.locator('table tbody tr');
  await expect(rows.first(), 'Customer table lists customers').toBeVisible();
  const cell = (row: number, col: number) => rows.nth(row).locator(`td:nth-child(${col})`);
  const text = async (row: number, col: number) => (await cell(row, col).innerText()).trim();

  const fullName = await text(0, 1);
  const [lastName, firstName] = fullName.split(',').map((part) => part.trim());
  const email = await text(0, 2);
  const adAccount = await text(0, 3);
  const customerType = await text(0, 4);
  expect(
    [lastName, firstName, email, adAccount, customerType].every(Boolean),
    `First customer '${fullName}' has name, email, AD account and type to search with`,
  ).toBe(true);

  const searchBox = page.getByRole('textbox', { name: /Enter text for searching/ });
  const columns = async (col: number) =>
    (await rows.locator(`td:nth-child(${col})`).allInnerTexts()).map((t) => t.trim().toLowerCase());

  const search = async (criteria: string, value: string) => {
    const option = page.locator(`li[role='option'][aria-label='${criteria}']`);
    await page.locator('p-select').first().click();
    if (!(await option.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false))) {
      await page.locator('p-select').first().click();
    }
    await option.click();
    await searchBox.fill(value);
    await searchBox.press('Enter');
  };

  await test.step(`AD Account starts with '${adAccount}'`, async () => {
    await search('AD Account starts with', adAccount);
    await expect
      .poll(async () => {
        const values = await columns(3);
        return values.length > 0 && values.every((v) => v.startsWith(adAccount.toLowerCase()));
      }, { message: 'Every result AD Account starts with the searched value' })
      .toBe(true);
    await expect(rows.filter({ hasText: email }).first(), 'The first customer is in the results').toBeVisible();
  });

  await test.step(`Email Address starts with '${email}'`, async () => {
    await search('Email Address starts with', email);
    await expect
      .poll(async () => {
        const values = await columns(2);
        return values.length > 0 && values.every((v) => v.startsWith(email.toLowerCase()));
      }, { message: 'Every result Email Address starts with the searched value' })
      .toBe(true);
    await expect(rows.filter({ hasText: adAccount }).first(), 'The first customer is in the results').toBeVisible();
  });

  await test.step(`First Name starts with '${firstName}'`, async () => {
    await search('First Name starts with', firstName);
    await expect
      .poll(async () => {
        const values = await columns(1);
        return (
          values.length > 0 &&
          values.every((v) => (v.split(',')[1] ?? '').trim().startsWith(firstName.toLowerCase()))
        );
      }, { message: 'Every result First Name starts with the searched value' })
      .toBe(true);
    await expect(rows.filter({ hasText: email }).first(), 'The first customer is in the results').toBeVisible();
  });

  await test.step(`Last Name starts with '${lastName}'`, async () => {
    await search('Last Name starts with', lastName);
    await expect
      .poll(async () => {
        const values = await columns(1);
        return values.length > 0 && values.every((v) => v.startsWith(lastName.toLowerCase()));
      }, { message: 'Every result Last Name starts with the searched value' })
      .toBe(true);
    await expect(rows.filter({ hasText: email }).first(), 'The first customer is in the results').toBeVisible();
  });

  await test.step(`Customer Type contains '${customerType}'`, async () => {
    await search('Customer Type contains', customerType);
    await expect
      .poll(async () => {
        const values = await columns(4);
        return values.length > 0 && values.every((v) => v.includes(customerType.toLowerCase()));
      }, { message: 'Every result Customer Type contains the searched value' })
      .toBe(true);
  });

  await test.step('A search with no matches lists no customers', async () => {
    await search('Last Name starts with', 'zzzzzqqq');
    await expect(rows, 'No customers match the search').toHaveCount(0);
  });
});

async function openFirstCustomer(page: Page) {
  const customersUrl = appUrl('/customers');
  await page.goto(customersUrl);

  const rows = page.locator('table tbody tr');
  await expect(rows.first(), 'Customer table lists customers').toBeVisible();
  const text = async (col: number) => (await rows.first().locator(`td:nth-child(${col})`).innerText()).trim();
  const [lastName, firstName] = (await text(1)).split(',').map((part) => part.trim());
  const email = await text(2);
  const adAccount = await text(3);
  const customerType = await text(4);
  const phone = await text(6);

  await test.step('Select opens the customer', async () => {
    await rows.first().getByRole('button', { name: 'Select' }).click();
    await expect(page, 'Customer edit page is displayed').toHaveURL(appRoute(/\/customers\/edit\/\d+/));
    await expect(
      page.getByRole('heading', { name: `Manage Customer - ${firstName} ${lastName}` }),
      'Heading shows the selected customer',
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back to Customer Search' }), 'Back button is displayed').toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete Customer' }), 'Delete Customer button is displayed').toBeVisible();
  });

  await test.step('Customer Details match the listed customer', async () => {
    await expect(page.getByText('Customer Details', { exact: true }).first(), 'Customer Details tab is displayed').toBeVisible();
    for (const label of ['Customer ID', 'AD Account', 'Sta3n', 'First Name', 'Last Name', 'Email Address', 'Phone', 'Customer Type', 'Comments']) {
      await expect(
        page.getByText(label, { exact: true }).filter({ visible: true }).first(),
        `${label} label is displayed`,
      ).toBeVisible();
    }
    await expect(page.getByText(adAccount, { exact: true }), 'AD Account matches the list').toBeVisible();
    await expect(page.getByRole('textbox', { name: 'First Name' }), 'First Name matches the list').toHaveValue(firstName);
    await expect(page.getByRole('textbox', { name: 'Last Name' }), 'Last Name matches the list').toHaveValue(lastName);
    await expect(page.getByRole('textbox', { name: 'Email Address' }), 'Email matches the list').toHaveValue(email);
    await expect(page.getByRole('textbox', { name: 'Phone' }), 'Phone matches the list').toHaveValue(phone);
    await expect(page.locator('select option:checked'), 'Customer Type matches the list').toHaveText(customerType);
    await expect(page.getByRole('radio', { name: 'Yes' }), 'Is Contractor Yes option is displayed').toBeVisible();
    await expect(page.getByRole('radio', { name: 'No' }), 'Is Contractor No option is displayed').toBeVisible();
    await expect(page.getByRole('button', { name: 'Validate AD Account' }), 'Validate AD Account button is displayed').toBeVisible();
    await expect(page.getByText('Replace AD Account'), 'Replace AD Account link is displayed').toBeVisible();
  });

  await test.step('Authorizations tab', async () => {
    await page.getByText('Authorizations', { exact: true }).first().click();
    await expect(page, 'Authorizations URL is displayed').toHaveURL(/\/authorizations$/);
    await expect(page.getByText('Are you using CDW Data?'), 'CDW Data question is displayed').toBeVisible();
    await expect(page.getByText(/Expiration Date/).first(), 'Authorization Expiration Date column is displayed').toBeVisible();
    await expect(page.getByText('Basic Read Access (CDW_FULL)'), 'CDW_FULL authorization is listed').toBeVisible();
    await expect(page.getByText('Other Authorizations'), 'Other Authorizations section is displayed').toBeVisible();
  });

  await test.step('Workgroups tab', async () => {
    await page.getByText('Workgroups', { exact: true }).first().click();
    await expect(page, 'Workgroups URL is displayed').toHaveURL(/\/workgroups$/);
    await expect(page.locator('th', { hasText: 'Name' }).first(), 'Workgroup Name column is displayed').toBeVisible();
    await expect(page.locator('th', { hasText: 'Is POC' }).first(), 'Is POC column is displayed').toBeVisible();
  });

  await test.step('History tab', async () => {
    await page.getByText('History', { exact: true }).first().click();
    await expect(page, 'History URL is displayed').toHaveURL(/\/history$/);
    await expect(page.getByText('Account History'), 'Account History section is displayed').toBeVisible();
    await expect(page.getByText('Membership History'), 'Membership History section is displayed').toBeVisible();
    await expect(page.locator('th', { hasText: 'Account ID' }).first(), 'Account ID column is displayed').toBeVisible();
  });

  await test.step('Software tab', async () => {
    await page.getByText('Software', { exact: true }).first().click();
    await expect(page.getByText('Software Membership').first(), 'Software Membership section is displayed').toBeVisible();
    await expect(page.locator('th', { hasText: 'Software Type' }).first(), 'Software Type column is displayed').toBeVisible();
    await expect(page.getByText('Add Software Membership'), 'Add Software Membership is displayed').toBeVisible();
  });

  await test.step('Back to Customer Search returns to the list', async () => {
    await page.getByRole('button', { name: 'Back to Customer Search' }).click();
    await expect(page, 'Manage Customers list is displayed').toHaveURL(appRoute(/\/customers$/));
    await expect(rows.first(), 'Customer table lists customers again').toBeVisible();
  });
}

async function openRandomCustomer(page: Page) {
  const customersUrl = appUrl('/customers');
  await page.goto(customersUrl);

  const rows = page.locator('table tbody tr');
  await expect(rows.first(), 'Customer table lists customers').toBeVisible();
  const listed = await rows.evaluateAll((trs) =>
    trs.map((tr, index) => {
      const cells = Array.from(tr.querySelectorAll('td')).map((td) => (td.textContent ?? '').trim());
      return { index, email: cells[1], adAccount: cells[2], customerType: cells[3] };
    }),
  );
  const eligible = listed.filter((c) => c.email && c.adAccount && c.customerType);
  expect(eligible.length, 'At least one listed customer has an email, AD account and type').toBeGreaterThan(0);
  const picked = eligible[Math.floor(Math.random() * eligible.length)];
  test.info().annotations.push({ type: 'customer', description: `${picked.email} (row ${picked.index + 1})` });

  const details = { firstName: '', lastName: '', email: '', phone: '', customerType: '' };
  await test.step(`Select row ${picked.index + 1} and collect its details`, async () => {
    await rows.nth(picked.index).getByRole('button', { name: 'Select' }).click();
    await expect(page, 'Customer edit page is displayed').toHaveURL(appRoute(/\/customers\/edit\/\d+/));
    await expect(page.getByText(picked.adAccount, { exact: true }), 'AD Account matches the list').toBeVisible();
    const firstName = page.getByRole('textbox', { name: 'First Name' });
    await expect(firstName).not.toHaveValue('');
    details.firstName = await firstName.inputValue();
    details.lastName = await page.getByRole('textbox', { name: 'Last Name' }).inputValue();
    details.email = await page.getByRole('textbox', { name: 'Email Address' }).inputValue();
    details.phone = await page.getByRole('textbox', { name: 'Phone' }).inputValue();
    details.customerType = (await page.locator('select option:checked').innerText()).trim();
    expect(details.email, 'Details email matches the list').toBe(picked.email);
    expect(details.customerType, 'Details customer type matches the list').toBe(picked.customerType);
    await page.getByRole('button', { name: 'Back to Customer Search' }).click();
    await expect(page, 'Manage Customers list is displayed').toHaveURL(appRoute(/\/customers$/));
    await expect(rows.first()).toBeVisible();
  });

  const searchBox = page.getByRole('textbox', { name: /Enter text for searching/ });
  const columns = async (col: number) =>
    (await rows.locator(`td:nth-child(${col})`).allInnerTexts()).map((t) => t.trim().toLowerCase());
  const search = async (criteria: string, value: string) => {
    const option = page.locator(`li[role='option'][aria-label='${criteria}']`);
    await page.locator('p-select').first().click();
    if (!(await option.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false))) {
      await page.locator('p-select').first().click();
    }
    await option.click();
    await searchBox.fill(value);
    await searchBox.press('Enter');
  };
  // Name searches can match more customers than one page lists, so the customer is only required when results fit.
  const expectPicked = async (mustBeListed: boolean) => {
    if (mustBeListed || (await rows.count()) < 50) {
      await expect(rows.filter({ hasText: picked.email }).first(), 'The selected customer is in the results').toBeVisible();
    }
  };

  await test.step(`AD Account starts with '${picked.adAccount}'`, async () => {
    await search('AD Account starts with', picked.adAccount);
    await expect
      .poll(async () => {
        const values = await columns(3);
        return values.length > 0 && values.every((v) => v.startsWith(picked.adAccount.toLowerCase()));
      }, { message: 'Every result AD Account starts with the searched value' })
      .toBe(true);
    await expectPicked(true);
  });

  await test.step(`Email Address starts with '${details.email}'`, async () => {
    await search('Email Address starts with', details.email);
    await expect
      .poll(async () => {
        const values = await columns(2);
        return values.length > 0 && values.every((v) => v.startsWith(details.email.toLowerCase()));
      }, { message: 'Every result Email Address starts with the searched value' })
      .toBe(true);
    await expectPicked(true);
  });

  await test.step(`First Name starts with '${details.firstName}'`, async () => {
    await search('First Name starts with', details.firstName);
    await expect
      .poll(async () => {
        const values = await columns(1);
        return (
          values.length > 0 &&
          values.every((v) => (v.split(',')[1] ?? '').trim().startsWith(details.firstName.toLowerCase()))
        );
      }, { message: 'Every result First Name starts with the searched value' })
      .toBe(true);
    await expectPicked(false);
  });

  await test.step(`Last Name starts with '${details.lastName}'`, async () => {
    await search('Last Name starts with', details.lastName);
    await expect
      .poll(async () => {
        const values = await columns(1);
        return values.length > 0 && values.every((v) => v.startsWith(details.lastName.toLowerCase()));
      }, { message: 'Every result Last Name starts with the searched value' })
      .toBe(true);
    await expectPicked(false);
  });

  await test.step(`Customer Type contains '${details.customerType}'`, async () => {
    await search('Customer Type contains', details.customerType);
    await expect
      .poll(async () => {
        const values = await columns(4);
        return values.length > 0 && values.every((v) => v.includes(details.customerType.toLowerCase()));
      }, { message: 'Every result Customer Type contains the searched value' })
      .toBe(true);
  });
}

test('Manage Customers: open the first customer and verify its details and tabs, then open a random customer, collect its details, and search with them', async ({ page }) => {
  test.setTimeout(8 * 60 * 1000);
  await test.step('Open the first customer and verify its details and tabs', () => openFirstCustomer(page));
  await test.step('Open a random customer, collect its details, and search with them', () => openRandomCustomer(page));
});

const lower = (v: string) => v.toLowerCase();
const dateKey = (v: string) => {
  const m = v.replace(/[\u202f\u00a0]/g, ' ').match(/^(\d+)\/(\d+)\/(\d+),\s*(\d+):(\d+)\s*(AM|PM)$/i);
  if (!m) return Number.NaN;
  const hour = (Number(m[4]) % 12) + (m[6].toUpperCase() === 'PM' ? 12 : 0);
  return new Date(2000 + Number(m[3]), Number(m[1]) - 1, Number(m[2]), hour, Number(m[5])).getTime();
};

// The server's text collation differs from both char-code and ICU order for punctuation ("a@x" before "a1@x", "Abdul, S" before "Abdul-B"),
// so a neighbouring pair counts as ordered when either comparison accepts it.
const collator = new Intl.Collator('en');
const inOrder = (prev: string | number, next: string | number, direction: string) => {
  const sign = direction === 'ascending' ? 1 : -1;
  if (typeof prev !== 'string' || typeof next !== 'string') return sign * (Number(next) - Number(prev)) >= 0;
  const ordinal = prev < next ? -1 : prev > next ? 1 : 0;
  return sign * ordinal <= 0 || sign * collator.compare(prev, next) <= 0;
};

// Blank values sort before every value when ascending and after every value when descending.
function isSorted<T extends string | number>(values: string[], direction: string, key: (v: string) => T): boolean {
  const blanks = values.map((v) => v === '');
  const firstValue = blanks.indexOf(false);
  const lastBlank = blanks.lastIndexOf(true);
  if (firstValue >= 0 && lastBlank >= 0) {
    if (direction === 'ascending' && lastBlank > firstValue) return false;
    if (direction === 'descending' && lastBlank < blanks.lastIndexOf(false)) return false;
  }
  const keys = values.filter((v) => v !== '').map(key);
  if (keys.some((k) => Number.isNaN(k))) return false;
  return keys.every((k, i) => i === 0 || inOrder(keys[i - 1], k, direction));
}

const SORT_COLUMNS: { name: string; col: number; key?: (v: string) => string | number; unique?: boolean }[] = [
  { name: 'Customer Name', col: 1, key: lower, unique: true },
  { name: 'Email Address', col: 2, key: lower, unique: true },
  { name: 'AD Account', col: 3, key: lower, unique: true },
  { name: 'Customer Type', col: 4, key: lower },
  { name: 'Is Contractor', col: 5 },
  { name: 'Phone', col: 6, key: lower },
  { name: 'Auth Expiration Date', col: 7, key: dateKey },
];

async function verifySorting(page: Page) {
  await page.goto(appUrl('/customers'));
  const rows = page.locator('table tbody tr');
  await expect(rows.first(), 'Customer table lists customers').toBeVisible();
  const column = async (col: number) =>
    (await rows.locator(`td:nth-child(${col})`).allInnerTexts()).map((t) => t.trim());

  for (const { name, col, key, unique } of SORT_COLUMNS) {
    await test.step(`Sort by ${name}`, async () => {
      const header = page.locator('table thead th').nth(col - 1);
      await expect(header, `${name} column header is displayed`).toContainText(name);
      const seen: string[][] = [];
      for (let click = 1; click <= 3; click++) {
        const before = await header.getAttribute('aria-sort');
        const expected = before === 'ascending' ? 'descending' : 'ascending';
        await header.click();
        await expect
          .poll(async () => {
            if ((await header.getAttribute('aria-sort')) !== expected) return false;
            const values = await column(col);
            return values.length > 0 && (!key || isSorted(values, expected, key));
          }, { message: `Click ${click} on ${name} sorts ${expected}` })
          .toBe(true);
        seen.push(await column(col));
      }
      if (unique) {
        expect(seen[2], `${name} sorted the same way again gives the same first page`).toEqual(seen[0]);
      }
      for (const other of SORT_COLUMNS.filter((c) => c.col !== col)) {
        await expect(
          page.locator('table thead th').nth(other.col - 1),
          `${other.name} is not marked sorted while ${name} is sorted`,
        ).not.toHaveAttribute('aria-sort', /ascending|descending/);
      }
    });
  }
}

async function verifyPagination(page: Page) {
  await page.goto(appUrl('/customers'));
  const rows = page.locator('table tbody tr');
  await expect(rows.first(), 'Customer table lists customers').toBeVisible();

  const pager = page.locator('p-paginator');
  const report = pager.locator('.p-paginator-current');
  const firstPage = pager.getByRole('button', { name: 'First Page' });
  const prevPage = pager.getByRole('button', { name: 'Previous Page' });
  const nextPage = pager.getByRole('button', { name: 'Next Page' });
  const lastPage = pager.getByRole('button', { name: 'Last Page' });
  const names = async () => (await rows.locator('td:nth-child(1)').allInnerTexts()).map((t) => t.trim());

  const match = (await report.innerText()).trim().match(/^1 of (\d+)$/);
  expect(match, 'Pager reports page 1 of the total pages').not.toBeNull();
  const totalPages = Number(match![1]);
  expect(totalPages, 'Customers span several pages').toBeGreaterThan(5);
  const page1 = await names();

  await test.step('Page 1: first and previous are disabled, next and last are enabled', async () => {
    expect(page1.length, 'First page lists 50 customers').toBe(50);
    await expect(pager.locator('.p-paginator-page-selected'), 'Page 1 is selected').toHaveText('1');
    await expect(pager.locator('p-select .p-select-label'), 'Rows per page is 50').toHaveText('50');
    await expect(firstPage, 'First Page is disabled on page 1').toHaveClass(/p-disabled/);
    await expect(prevPage, 'Previous Page is disabled on page 1').toBeDisabled();
    await expect(nextPage, 'Next Page is enabled on page 1').toBeEnabled();
    await expect(lastPage, 'Last Page is enabled on page 1').toBeEnabled();
  });

  await test.step('Next goes forward to page 2', async () => {
    await nextPage.click();
    await expect(report, 'Pager reports page 2').toHaveText(`2 of ${totalPages}`);
    await expect(pager.locator('.p-paginator-page-selected'), 'Page 2 is selected').toHaveText('2');
    await expect.poll(async () => (await names())[0], { message: 'Page 2 lists different customers' }).not.toBe(page1[0]);
    const page2 = await names();
    expect(page2.length, 'Page 2 lists 50 customers').toBe(50);
    expect(page2.filter((n) => page1.includes(n)), 'No customer is repeated from page 1').toEqual([]);
    expect(page2.map(lower)[0] >= page1.map(lower)[49], 'Page 2 continues the alphabetical order').toBe(true);
    await expect(firstPage, 'First Page is enabled on page 2').not.toHaveClass(/p-disabled/);
    await expect(prevPage, 'Previous Page is enabled on page 2').toBeEnabled();
  });

  await test.step('Previous goes back to page 1', async () => {
    await prevPage.click();
    await expect(report, 'Pager reports page 1').toHaveText(`1 of ${totalPages}`);
    await expect.poll(names, { message: 'Page 1 lists the original customers again' }).toEqual(page1);
  });

  await test.step('A page number jumps to that page', async () => {
    await pager.locator(E.buttonText('3')).click();
    await expect(report, 'Pager reports page 3').toHaveText(`3 of ${totalPages}`);
    await expect(pager.locator('.p-paginator-page-selected'), 'Page 3 is selected').toHaveText('3');
    await expect.poll(async () => (await names())[0], { message: 'Page 3 lists different customers' }).not.toBe(page1[0]);
  });

  await test.step('Last goes to the final page', async () => {
    await lastPage.click();
    await expect(report, 'Pager reports the last page').toHaveText(`${totalPages} of ${totalPages}`);
    await expect.poll(async () => (await names())[0], { message: 'Last page lists different customers' }).not.toBe(page1[0]);
    const lastRows = await names();
    expect(lastRows.length, 'Last page lists at least one customer').toBeGreaterThan(0);
    expect(lastRows.length, 'Last page lists no more than 50 customers').toBeLessThanOrEqual(50);
    await expect(nextPage, 'Next Page is disabled on the last page').toBeDisabled();
    await expect(lastPage, 'Last Page is disabled on the last page').toHaveClass(/p-disabled/);
    await expect(prevPage, 'Previous Page is enabled on the last page').toBeEnabled();
  });

  await test.step('Previous from the last page goes to the page before it', async () => {
    await prevPage.click();
    await expect(report, 'Pager reports the page before the last').toHaveText(`${totalPages - 1} of ${totalPages}`);
  });

  await test.step('First returns to page 1', async () => {
    await firstPage.click();
    await expect(report, 'Pager reports page 1').toHaveText(`1 of ${totalPages}`);
    await expect.poll(names, { message: 'Page 1 lists the original customers again' }).toEqual(page1);
    await expect(firstPage, 'First Page is disabled on page 1').toHaveClass(/p-disabled/);
  });
}

async function addAndDeleteCustomer(page: Page) {
  await test.step('Pre-clean: delete the test customer if it already exists', async () => {
    const testAccount = 'vhamaster\\VHACDWBaseCampTest3';
    await page.goto(appUrl('/customers'));
    await expect(page.locator('table tbody tr').first(), 'Customer table lists customers').toBeVisible();

    const option = page.locator("li[role='option'][aria-label='AD Account starts with']");
    const dropdown = page.locator('p-select').first();
    await dropdown.click();
    if (!(await option.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false))) {
      await dropdown.click();
    }
    await option.click();
    const box = page.getByRole('textbox', { name: /Enter text for searching/ });
    await box.fill(testAccount);
    await box.press('Enter');

    // Wait for the filter to apply: every listed row matches, or nothing is listed.
    await expect
      .poll(async () => {
        const accounts = (await page.locator('table tbody tr td:nth-child(3)').allInnerTexts()).map((t) => t.trim().toLowerCase());
        return accounts.every((a) => a.startsWith(testAccount.toLowerCase()));
      }, { message: 'Search results are filtered by the test AD Account' })
      .toBe(true);

    const select = page.getByRole('button', { name: 'Select' });
    while ((await select.count()) > 0) {
      await select.first().click();
      await expect(page).toHaveURL(appRoute(/\/customers\/edit\/\d+/));
      await page.getByRole('button', { name: 'Delete Customer' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Yes' }).click();
      await expect(page.getByText(/was successfully deleted/), 'Existing test customer is deleted').toBeVisible();
      await expect(page).toHaveURL(appRoute(/\/customers\/?$/));
      await expect(page.locator('table tbody tr td:nth-child(3)').filter({ hasText: /vhamaster/i }).first()).toBeHidden();
    }
  });

  await page.goto(process.env.BASE_URL ?? config.baseUrl);
  await expect(page).toHaveTitle(config.expectedTitle);
  await expect(page.locator(E.HOME_BODY), 'BaseCamp home page body is displayed').toBeVisible();

  const homeUrl = page.url();
  await page.getByText('Manage Customers', { exact: true }).first().click();
  await expect(page).not.toHaveURL(homeUrl);
  expect(page.url(), 'Manage Customers page is displayed').toContain(appPath('/customers'));

  const customersUrl = page.url();
  await page.getByRole('button', { name: 'Add Customer' }).click();
  await expect(page).toHaveURL(appRoute(/\/customers\/new/));
  expect(page.url(), 'Add Customer opens a new page').not.toBe(customersUrl);

  await expect(page.getByRole('heading', { name: 'New Customer' }), 'New Customer heading is displayed').toBeVisible();
  await expect(page.getByRole('button', { name: /Back to Customer Search/ }), 'Back to Customer Search is displayed').toBeVisible();

  const fieldLabels = ['AD Account', 'First Name', 'Email Address', 'Customer Type', 'Comments', 'Sta3n', 'Last Name', 'Phone', 'Is Contractor?'];
  for (const label of fieldLabels) {
    await expect(page.getByText(label, { exact: true }).locator('visible=true').first(), `${label} label is displayed`).toBeVisible();
  }
  await expect(page.getByRole('radio', { name: 'Yes' }), 'Is Contractor Yes option is displayed').toBeVisible();
  await expect(page.getByRole('radio', { name: 'No' }), 'Is Contractor defaults to No').toBeChecked();
  await expect(page.getByRole('button', { name: 'Submit' }), 'Submit button is displayed').toBeVisible();

  await page.getByRole('button', { name: 'Submit' }).click();

  const errors = [
    'Please enter a valid AD Account.',
    'Please enter a valid first name.',
    'Please enter a valid last name.',
    'Please enter a valid email address.',
    'Please select a valid customer type.',
  ];
  for (const message of errors) {
    await expect(page.getByText(message), `Error '${message}' is displayed`).toBeVisible();
  }
  await expect(page.getByText(/Please (enter|select) a valid/), 'Only the five mandatory fields show errors').toHaveCount(errors.length);
  expect(page.url(), 'Page stays on New Customer after invalid submit').toContain(appPath('/customers/new'));

  await page.getByRole('textbox', { name: 'AD Account' }).fill('vhamaster\\VHACDWBaseCampTest3');
  await page.keyboard.press('Tab');

  await expect(page.getByRole('textbox', { name: 'First Name' }), 'First Name is auto-populated').toHaveValue('VHACDWBaseCamp');
  await expect(page.getByRole('textbox', { name: 'Last Name' }), 'Last Name is auto-populated').toHaveValue('Test3');
  await expect(page.getByRole('textbox', { name: 'Email Address' }), 'Email Address is auto-populated').toHaveValue('VHACDWBaseCampTest3@va.gov');
  await expect(page.getByRole('textbox', { name: 'Sta3n' }), 'Sta3n stays empty').toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Phone' }), 'Phone stays empty').toHaveValue('');
  await expect(page.getByText(/Please enter a valid/), 'Text field errors are cleared after auto-populate').toHaveCount(0);
  await expect(page.getByText('Please select a valid customer type.'), 'Customer Type error remains until a type is selected').toBeVisible();

  const customerTypes = ['Healthcare Operations', 'Internal', 'Other', 'Research', 'SDP Operations'];
  const typeOptions = (await page.getByRole('combobox', { name: 'Customer Type' }).locator('option').allTextContents())
    .map((t) => t.trim())
    .filter(Boolean);
  expect(typeOptions, 'Customer Type dropdown lists all customer types').toEqual(customerTypes);
  for (const type of customerTypes) {
    expect(typeOptions, `'${type}' is displayed in the Customer Type dropdown`).toContain(type);
  }

  const customerTypeSelect = page.getByRole('combobox', { name: 'Customer Type' });
  await customerTypeSelect.selectOption('SDP Operations');
  await expect(customerTypeSelect.locator('option:checked'), 'SDP Operations is selected').toHaveText('SDP Operations');
  await expect(page.getByText('Please select a valid customer type.'), 'Customer Type error is cleared after selection').toHaveCount(0);

  const phone = `1${Math.floor(100000000 + Math.random() * 900000000)}`;
  await page.getByRole('textbox', { name: 'Phone' }).fill(phone);
  await expect(page.getByRole('textbox', { name: 'Phone' }), 'Phone number is entered').toHaveValue(phone);
  await page.getByRole('textbox', { name: 'Comments' }).fill('Automation Testing');
  await expect(page.getByRole('textbox', { name: 'Comments' }), 'Comments are entered').toHaveValue('Automation Testing');

  await expect(page.getByRole('button', { name: 'Next' }), 'Next button is displayed').toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();

  await test.step('CDW Data Yes suggests changing SDP Operations to Healthcare Operations', async () => {
    await expect(page.getByText('Are you using CDW Data?'), 'Authorizations page is displayed').toBeVisible();
    await expect(page.getByText('Is Contractor?', { exact: true }), 'Customer Details step is no longer displayed').toBeHidden();
    await expect(page.getByRole('radio', { name: 'No' }).first(), 'CDW Data defaults to No for SDP Operations').toBeChecked();
    await expect(page.getByRole('radio', { name: 'Yes' }).first(), 'CDW Data Yes is not selected by default for SDP Operations').not.toBeChecked();
    await page.getByRole('radio', { name: 'Yes' }).first().check();

    const suggestion = page.getByRole('dialog', { name: 'Customer Type Suggestion' });
    await expect(suggestion, 'Customer Type Suggestion dialog is displayed').toBeVisible();
    await expect(suggestion.getByText('Customer Type Suggestion', { exact: true }), 'Dialog title is Customer Type Suggestion').toBeVisible();
    await expect(
      suggestion.getByText(
        'The Customer Type will be changed to Healthcare Operations due to the CDW Authorization Selections. Do you want to continue?',
      ),
      'Dialog explains the Customer Type will change to Healthcare Operations',
    ).toBeVisible();
    await expect(suggestion.getByRole('button', { name: 'Yes' }), 'Dialog Yes button is displayed').toBeVisible();
    await expect(suggestion.getByRole('button', { name: 'No' }), 'Dialog No button is displayed').toBeVisible();

    await suggestion.getByRole('button', { name: 'Yes' }).click();
    await expect(suggestion, 'Customer Type Suggestion dialog is closed').toBeHidden();

    await page.getByRole('button', { name: 'Previous' }).click();
    await expect(customerTypeSelect.locator('option:checked'), 'Customer Type is changed to Healthcare Operations').toHaveText('Healthcare Operations');
    await expect(page.getByRole('textbox', { name: 'Phone' }), 'Phone number is kept').toHaveValue(phone);
    await expect(page.getByRole('textbox', { name: 'Comments' }), 'Comments are kept').toHaveValue('Automation Testing');
    await page.getByRole('button', { name: 'Next' }).click();
  });

  await expect(page.getByText('Customer Details', { exact: true }), 'Customer Details step is displayed').toBeVisible();
  await expect(page.getByText('Authorizations', { exact: true }).first(), 'Authorizations step is displayed').toBeVisible();
  await expect(page.getByText('Are you using CDW Data?'), 'CDW Data question is displayed').toBeVisible();
  await expect(page.getByText('Is Contractor?', { exact: true }), 'Customer Details step is no longer displayed').toBeHidden();
  await expect(page.getByRole('radio', { name: 'Yes' }).first(), 'CDW Data Yes stays selected after returning from Customer Details').toBeChecked();
  await expect(page.getByRole('radio', { name: 'No' }).first(), 'CDW Data No is not selected').not.toBeChecked();

  await expect(page.getByText('Other Authorizations', { exact: true }), 'Other Authorizations section is displayed').toBeVisible();
  for (const header of ['Authorization', 'Expiration Date', 'ePAS Number']) {
    await expect(page.getByText(header, { exact: true }).first(), `${header} column is displayed`).toBeVisible();
  }
  await expect(page.getByText('VBA Datasets'), 'VBA Datasets authorization is listed').toBeVisible();
  await expect(page.getByRole('link', { name: 'Details' }).last(), 'VBA Datasets Details link is displayed').toBeVisible();
  await expect(page.getByRole('checkbox').last(), 'No Other Authorization is selected by default').not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Previous' }), 'Previous button is displayed').toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit' }), 'Submit button is displayed').toBeVisible();

  const cdwYes = page.getByRole('radio', { name: 'Yes' }).first();
  const cdwNo = page.getByRole('radio', { name: 'No' }).first();

  await cdwNo.check();
  await expect(cdwNo, 'CDW Data No is selected').toBeChecked();
  await expect(page.getByText('Will Patient identifying data ever be written to project containers?'), 'Patient identifying data question is displayed').toBeVisible();
  await expect(page.getByRole('radio', { name: 'Yes' }).nth(1), 'Patient identifying data Yes option is displayed').toBeVisible();
  await expect(page.getByRole('radio', { name: 'No' }).nth(1), 'Patient identifying data No option is displayed').toBeVisible();
  await expect(page.getByText(/NDS authorizes the individual to use CDW resources/), 'NDS authorization note is displayed').toBeVisible();
  await expect(page.getByText('Select Authorizations'), 'Select Authorizations table is not displayed for No').toHaveCount(0);

  await cdwYes.check();
  await expect(cdwYes, 'CDW Data Yes is selected').toBeChecked();
  await expect(page.getByText('Select Authorizations', { exact: true }), 'Select Authorizations section is displayed').toBeVisible();
  await expect(page.getByText('Will Patient identifying data ever be written to project containers?'), 'Patient identifying data question is hidden for Yes').toHaveCount(0);

  const cdwAuthorizations = [
    'Basic Read Access (CDW_FULL)',
    'Privileged Read Patient Access (CDW_SPATIENT)',
    'Staff Real SSN Access (CDW_SSTAFF)',
    'CDW NDS Workload Dataset Access (CDW_NDSWorkload)',
    'MCA (DSS) Access (CDW_DSS)',
    'Medical SAS Files (CDW_SASData)',
    'Human Resource (CDW_HR)',
    'Staff Time and Attendance (CDW_StaffTime)',
    'Staff Time and Attendance with PII (CDW_StaffTimeSecure)',
  ];
  for (const authorization of cdwAuthorizations) {
    await expect(page.getByText(authorization, { exact: true }), `'${authorization}' is displayed in Select Authorizations`).toBeVisible();
  }
  const checkboxes = page.getByRole('checkbox');
  await expect(checkboxes.first(), 'Basic Read Access (CDW_FULL) is selected by default').toBeChecked();
  for (let i = 1; i < cdwAuthorizations.length; i++) {
    await expect(checkboxes.nth(i), `'${cdwAuthorizations[i]}' is not selected by default`).not.toBeChecked();
  }
  await expect(checkboxes.last(), 'VBA Datasets is not selected by default').not.toBeChecked();

  // A row's inputs are its Expiration Date and ePAS Number, found from the nearest ancestor of the checkbox that holds them.
  const rowInputs = (row: number) =>
    checkboxes.nth(row).locator("xpath=ancestor::*[.//input[not(@type='checkbox')]][1]").locator("input:not([type='checkbox'])");
  const assertRowEnabled = async (row: number, name: string, enabled: boolean) => {
    const inputs = rowInputs(row);
    await expect(inputs, `${name} has Expiration Date and ePAS Number fields`).toHaveCount(2);
    const state = enabled ? 'enabled' : 'disabled';
    for (const [index, field] of ['Expiration Date', 'ePAS Number'].entries()) {
      const input = inputs.nth(index);
      await (enabled ? expect(input, `${name} ${field} is ${state}`).toBeEnabled() : expect(input, `${name} ${field} is ${state}`).toBeDisabled());
    }
  };

  await assertRowEnabled(0, cdwAuthorizations[0], true);
  for (let i = 1; i < cdwAuthorizations.length; i++) {
    await assertRowEnabled(i, cdwAuthorizations[i], false);
  }
  await assertRowEnabled(cdwAuthorizations.length, 'VBA Datasets', false);

  await checkboxes.nth(1).check();
  await assertRowEnabled(1, cdwAuthorizations[1], true);
  await checkboxes.nth(1).uncheck();
  await assertRowEnabled(1, cdwAuthorizations[1], false);

  await checkboxes.last().check();
  await assertRowEnabled(cdwAuthorizations.length, 'VBA Datasets', true);
  await checkboxes.last().uncheck();
  await assertRowEnabled(cdwAuthorizations.length, 'VBA Datasets', false);

  await test.step('Authorization dependencies: Staff Time and Attendance with PII and Human Resource both require Staff Real SSN Access', async () => {
    const indexOf = (name: string) => cdwAuthorizations.indexOf(name);
    const ssn = indexOf('Staff Real SSN Access (CDW_SSTAFF)');
    const staffTimeSecure = indexOf('Staff Time and Attendance with PII (CDW_StaffTimeSecure)');
    const hr = indexOf('Human Resource (CDW_HR)');
    const basic = indexOf('Basic Read Access (CDW_FULL)');
    const nameOf = (i: number) => (i < cdwAuthorizations.length ? cdwAuthorizations[i] : 'VBA Datasets');
    const totalRows = cdwAuthorizations.length + 1;

    // Every authorization must be exactly as expected (selected with enabled fields, or unselected with disabled fields), so side effects on other rows are caught too.
    const assertSelection = async (selected: number[], when: string) => {
      for (let i = 0; i < totalRows; i++) {
        const isSelected = selected.includes(i);
        await (isSelected
          ? expect(checkboxes.nth(i), `${when}: ${nameOf(i)} is selected`).toBeChecked()
          : expect(checkboxes.nth(i), `${when}: ${nameOf(i)} is not selected`).not.toBeChecked());
        await assertRowEnabled(i, `${when}: ${nameOf(i)}`, isSelected);
      }
    };

    await assertSelection([basic], 'Initially');

    await checkboxes.nth(staffTimeSecure).check();
    await assertSelection([basic, ssn, staffTimeSecure], `After selecting ${cdwAuthorizations[staffTimeSecure]}, ${cdwAuthorizations[ssn]} is selected automatically`);

    await checkboxes.nth(staffTimeSecure).uncheck();
    await assertSelection([basic, ssn], `After unselecting ${cdwAuthorizations[staffTimeSecure]}`);

    await checkboxes.nth(ssn).uncheck();
    await assertSelection([basic], `After unselecting ${cdwAuthorizations[ssn]}`);

    await checkboxes.nth(hr).check();
    await assertSelection([basic, ssn, hr], `After selecting ${cdwAuthorizations[hr]}, ${cdwAuthorizations[ssn]} is selected automatically`);

    await test.step('CDW NDS Workload Dataset Access requires Staff Real SSN Access and Privileged Read Patient Access', async () => {
      const spatient = indexOf('Privileged Read Patient Access (CDW_SPATIENT)');
      const ndsWorkload = indexOf('CDW NDS Workload Dataset Access (CDW_NDSWorkload)');

      await checkboxes.nth(hr).uncheck();
      await checkboxes.nth(ssn).uncheck();
      await assertSelection([basic], `After unselecting everything except ${cdwAuthorizations[basic]}`);

      await checkboxes.nth(ndsWorkload).check();
      await assertSelection(
        [basic, spatient, ssn, ndsWorkload],
        `After selecting ${cdwAuthorizations[ndsWorkload]}, ${cdwAuthorizations[ssn]} and ${cdwAuthorizations[spatient]} are selected automatically`,
      );
    });
  });

  const totalAuthorizations = cdwAuthorizations.length + 1;
  for (let i = 0; i < totalAuthorizations; i++) {
    await checkboxes.nth(i).check();
    await expect(checkboxes.nth(i), `${i < cdwAuthorizations.length ? cdwAuthorizations[i] : 'VBA Datasets'} is selected`).toBeChecked();
  }
  await page.getByRole('button', { name: 'Submit' }).click();

  // Manage Customer page: Customer Details tab with the saved values
  await expect(page).toHaveURL(appRoute(/\/customers\/edit\/\d+/));
  await expect(page.getByRole('heading', { name: 'Manage Customer - VHACDWBaseCamp Test3' }), 'Manage Customer heading shows the new customer').toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to Customer Search' }), 'Back to Customer Search is displayed').toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete Customer' }), 'Delete Customer button is displayed').toBeVisible();
  for (const tab of ['Customer Details', 'Authorizations', 'Workgroups', 'History', 'Software']) {
    await expect(page.getByText(tab, { exact: true }).first(), `${tab} tab is displayed on the left`).toBeVisible();
  }
  await expect(page.getByText('vhamaster\\VHACDWBaseCampTest3'), 'AD Account is saved').toBeVisible();
  await expect(page.getByText('Replace AD Account'), 'Replace AD Account link is displayed').toBeVisible();
  await expect(page.getByRole('button', { name: 'Validate AD Account' }), 'Validate AD Account button is displayed').toBeVisible();
  await expect(page.getByRole('textbox', { name: 'First Name' }), 'First Name is saved').toHaveValue('VHACDWBaseCamp');
  await expect(page.getByRole('textbox', { name: 'Last Name' }), 'Last Name is saved').toHaveValue('Test3');
  await expect(page.getByRole('textbox', { name: 'Email Address' }), 'Email Address is saved').toHaveValue('VHACDWBaseCampTest3@va.gov');
  await expect(page.getByRole('textbox', { name: 'Phone' }), 'Phone is saved').toHaveValue(phone);
  await expect(page.getByRole('combobox', { name: 'Customer Type' }).locator('option:checked'), 'Customer Type is saved').toHaveText('Healthcare Operations');
  await expect(page.getByRole('textbox', { name: 'Comments' }), 'Comments are saved').toHaveValue('Automation Testing');

  const expectHeaders = async (headers: string[], table: string) => {
    for (const header of headers) {
      await expect(page.getByRole('columnheader', { name: header }).first(), `${header} column is displayed in ${table}`).toBeVisible();
    }
  };

  // Authorizations tab: saved authorizations
  await page.getByText('Authorizations', { exact: true }).first().click();
  await expect(page).toHaveURL(/\/customers\/edit\/\d+\/authorizations/);
  await expect(page.getByRole('radio', { name: 'Yes' }), 'CDW Data Yes is saved').toBeChecked();
  for (const authorization of cdwAuthorizations) {
    await expect(page.getByText(authorization, { exact: true }), `'${authorization}' is displayed in saved authorizations`).toBeVisible();
  }
  await expect(page.getByText('VBA Datasets'), 'VBA Datasets is displayed in saved authorizations').toBeVisible();
  const savedCheckboxes = page.getByRole('checkbox');
  await expect(savedCheckboxes, 'All authorizations are listed').toHaveCount(totalAuthorizations);
  for (let i = 0; i < totalAuthorizations; i++) {
    await expect(savedCheckboxes.nth(i), `${i < cdwAuthorizations.length ? cdwAuthorizations[i] : 'VBA Datasets'} is saved as selected`).toBeChecked();
  }

  // Workgroups tab: customer is in no workgroup, so only headers are shown
  await page.getByText('Workgroups', { exact: true }).first().click();
  await expect(page).toHaveURL(/\/customers\/edit\/\d+\/workgroups/);
  await expect(page.getByRole('heading', { name: 'Workgroups' }), 'Workgroups heading is displayed').toBeVisible();
  await expectHeaders(['Name', 'Is POC'], 'Workgroups table');
  await expect(page.locator('table tbody tr:not(:has(td[colspan]))'), 'Workgroups table has no rows').toHaveCount(0);

  // History tab: Account History and Membership History
  await page.getByText('History', { exact: true }).first().click();
  await expect(page).toHaveURL(/\/customers\/edit\/\d+\/history/);
  await expect(page.getByRole('heading', { name: 'History' }), 'History heading is displayed').toBeVisible();
  await expect(page.getByRole('tab', { name: 'Account History' }), 'Account History tab is displayed').toBeVisible();
  await expect(page.getByRole('tab', { name: 'Membership History' }), 'Membership History tab is displayed').toBeVisible();
  await expectHeaders(['PAccount ID', 'Current Through', 'Name', 'Phone'], 'Account History table');

  await page.getByRole('tab', { name: 'Membership History' }).click();
  await expect(page).toHaveURL(/\/customers\/edit\/\d+\/history\/membership/);
  await expectHeaders(
    ['PMembership ID', 'PAccount ID', 'PGroup Name', 'PGroup Type', 'Staff', 'Added Date', 'Removed Date', 'Source System Tracking Number'],
    'Membership History table',
  );

  // Software tab
  await page.getByText('Software', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Software Membership' }), 'Software Membership heading is displayed').toBeVisible();
  await expect(page.getByRole('button', { name: 'Add Software Membership' }), 'Add Software Membership button is displayed').toBeVisible();
  await expectHeaders(['Software Type', 'Added Date', 'Expiration Date', 'Software Category'], 'Software Membership table');

  // Back to Customer Search: find the new customer by AD Account
  await page.getByRole('button', { name: 'Back to Customer Search' }).click();
  await expect(page).toHaveURL(appRoute(/\/customers$/));
  await expect(page.getByRole('heading', { name: 'Manage Customers' }), 'Manage Customers heading is displayed').toBeVisible();

  const adAccount = 'vhamaster\\VHACDWBaseCampTest3';
  const searchOption = page.locator("li[role='option'][aria-label='AD Account starts with']");
  const criteriaDropdown = page.locator('p-select').first();
  const searchBox = page.getByRole('textbox', { name: /Enter text for searching/ });
  const searchByAdAccount = async () => {
    await criteriaDropdown.click();
    if (!(await searchOption.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false))) {
      await criteriaDropdown.click();
    }
    await searchOption.click();
    await searchBox.fill(adAccount);
    await searchBox.press('Enter');
  };
  await searchByAdAccount();

  const resultRows = page.locator('table tbody tr');
  // Enter can fire before the app registers the typed value, so repeat it until the list is filtered.
  await expect(async () => {
    await searchBox.press('Enter');
    await expect(resultRows).toHaveCount(1, { timeout: 5_000 });
  }, 'Search returns only the added customer').toPass({ timeout: 45_000 });
  const customerRow = resultRows.first();
  const resultCell = (col: number) => customerRow.locator(`td:nth-child(${col})`);
  await expect(resultCell(1), 'Customer Name is displayed').toHaveText('Test3, VHACDWBaseCamp');
  await expect(resultCell(2), 'Email Address is displayed').toHaveText('VHACDWBaseCampTest3@va.gov');
  await expect(resultCell(3), 'AD Account is displayed').toHaveText(adAccount);
  await expect(resultCell(4), 'Customer Type is displayed').toHaveText('Healthcare Operations');
  await expect(resultCell(5), 'Is Contractor is blank').toHaveText('');
  await expect(resultCell(6), 'Phone is displayed').toHaveText(phone);
  await expect(resultCell(7), 'Auth Expiration Date is blank').toHaveText('');
  await expect(customerRow.getByRole('button', { name: 'Select' }), 'Select button is displayed').toBeVisible();

  const dialog = page.locator("div[role='dialog']");
  const confirmYes = () => dialog.getByRole('button', { name: 'Yes' }).click();
  const customerType = page.getByRole('combobox', { name: 'Customer Type' });
  const cdwNoRadio = page.getByRole('radio', { name: 'No' }).first();
  const cdwYesRadio = page.getByRole('radio', { name: 'Yes' }).first();

  // Returns to Customer Search, checks the saved customer's row, then reopens the customer.
  const verifySavedInSearch = async (type: string, isContractor = false) => {
    await page.getByRole('button', { name: 'Back to Customer Search' }).click();
    await expect(page).toHaveURL(appRoute(/\/customers\/?$/));
    await searchByAdAccount();
    await expect(resultRows, `Search returns the saved ${type} customer`).toHaveCount(1);
    await expect(resultCell(1), 'Customer Name is displayed').toHaveText('Test3, VHACDWBaseCamp');
    await expect(resultCell(2), 'Email Address is displayed').toHaveText('VHACDWBaseCampTest3@va.gov');
    await expect(resultCell(3), 'AD Account is displayed').toHaveText(adAccount);
    await expect(resultCell(4), `Customer Type is saved as ${type}`).toHaveText(type);
    // Is Contractor Yes is shown as a check icon with no text.
    if (isContractor) {
      await expect(resultCell(5).locator('svg, i, img, fa-icon, [class*="check"]').first(), 'Is Contractor shows the check icon in the search results').toBeVisible();
    } else {
      await expect(resultCell(5), 'Is Contractor is blank in the search results').toHaveText('');
    }
    await expect(resultCell(6), 'Phone is displayed').toHaveText(phone);
    await customerRow.getByRole('button', { name: 'Select' }).click();
    await expect(page).toHaveURL(appRoute(/\/customers\/edit\/\d+/));
    await expect(page.getByRole('textbox', { name: 'First Name' }), 'First Name is saved').toHaveValue('VHACDWBaseCamp');
    await expect(page.getByRole('textbox', { name: 'Last Name' }), 'Last Name is saved').toHaveValue('Test3');
    await expect(page.getByRole('textbox', { name: 'Email Address' }), 'Email Address is saved').toHaveValue('VHACDWBaseCampTest3@va.gov');
    await expect(page.getByRole('textbox', { name: 'Phone' }), 'Phone is saved').toHaveValue(phone);
    await expect(page.getByRole('textbox', { name: 'Comments' }), 'Comments are saved').toHaveValue('Automation Testing');
    await expect(customerType.locator('option:checked'), `Customer Type is ${type} on Customer Details`).toHaveText(type);
    await expect(
      page.getByRole('radio', { name: isContractor ? 'Yes' : 'No' }).first(),
      `Is Contractor ${isContractor ? 'Yes' : 'No'} is saved`,
    ).toBeChecked();
  };

  await customerRow.getByRole('button', { name: 'Select' }).click();
  await expect(page).toHaveURL(appRoute(/\/customers\/edit\/\d+/));

  await test.step('Clicking No on Remove CDW Clearances keeps Healthcare Operations', async () => {
    await expect(customerType.locator('option:checked'), 'Customer Type starts as Healthcare Operations').toHaveText('Healthcare Operations');
    await customerType.selectOption('SDP Operations');
    await expect(dialog, 'Remove CDW Clearances dialog is displayed').toBeVisible();
    await dialog.getByRole('button', { name: 'No' }).click();
    await expect(dialog, 'Dialog closes after No').toBeHidden();
    await expect(customerType.locator('option:checked'), 'Customer Type is unchanged after No').toHaveText('Healthcare Operations');
  });

  await test.step('Changing Customer Type to SDP Operations asks to remove CDW clearances', async () => {
    await customerType.selectOption('SDP Operations');
    await expect(page.getByRole('button', { name: 'Save Changes' }), 'Save Changes button is displayed after a change').toBeVisible();
    await expect(dialog, 'Remove CDW Clearances dialog is displayed').toBeVisible();
    await expect(dialog.getByText('Remove CDW Clearances'), 'Remove CDW Clearances title is displayed').toBeVisible();
    await expect(dialog.getByText(/will remove this customer's CDW clearances/), 'Dialog warns CDW clearances will be removed').toBeVisible();
    await expect(dialog.getByText('Do you want to continue?'), 'Dialog asks to continue').toBeVisible();
    await expect(dialog.getByRole('button', { name: 'No' }), 'No button is displayed').toBeVisible();
    await confirmYes();
    await expect(dialog, 'Dialog closes after Yes').toBeHidden();
    await expect(customerType.locator('option:checked'), 'Customer Type is changed to SDP Operations').toHaveText('SDP Operations');
  });

  await test.step('SDP Operations customers have no CDW data', async () => {
    await page.getByText('Authorizations', { exact: true }).first().click();
    await expect(page).toHaveURL(/\/customers\/edit\/\d+\/authorizations/);
    await expect(cdwNoRadio, 'Are you using CDW Data? changes to No for SDP Operations').toBeChecked();
    await expect(cdwYesRadio, 'Are you using CDW Data? Yes is not selected for SDP Operations').not.toBeChecked();
  });

  await test.step('Save SDP Operations and verify it in Customer Search', async () => {
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('The customer information was successfully saved.'), 'SDP Operations customer is saved').toBeVisible();
    await verifySavedInSearch('SDP Operations');
    await page.getByText('Authorizations', { exact: true }).first().click();
    await expect(cdwNoRadio, 'CDW Data No is saved for SDP Operations').toBeChecked();
    await expect(cdwYesRadio, 'CDW Data Yes is not saved for SDP Operations').not.toBeChecked();
  });

  await test.step('SDP Operations: Patient identifying data Yes and No show their NDS messages, save, and are still selected when the customer is reopened', async () => {
    const question = page.getByText('Will Patient identifying data ever be written to project containers?');
    const identifyingYes = page.getByRole('radio', { name: 'Yes' }).nth(1);
    const identifyingNo = page.getByRole('radio', { name: 'No' }).nth(1);
    const yesMessage = page.getByText(
      'NDS authorizes the individual to use CDW resources, not including any data that is prepared or staged by BISL. The individual is further authorized to use CDW resources to manage non-CDW data that may contain PHI/PII, provided the individual is otherwise authorized to use that data.',
      { exact: true },
    );
    const noMessage = page.getByText(
      'NDS authorizes the individual to use CDW resources, not including any data that is prepared or staged by BISL. The individual must not use CDW resources to manage data that contains PHI/PII, even if the individual is otherwise authorized to use that data.',
      { exact: true },
    );

    await expect(question, 'Patient identifying data question is displayed for SDP Operations').toBeVisible();
    await expect(identifyingYes, 'Patient identifying data Yes option is displayed').toBeVisible();
    await expect(identifyingNo, 'Patient identifying data No option is displayed').toBeVisible();

    const selectSaveAndReopen = async (choice: 'Yes' | 'No') => {
      const selected = choice === 'Yes' ? identifyingYes : identifyingNo;
      const other = choice === 'Yes' ? identifyingNo : identifyingYes;
      const message = choice === 'Yes' ? yesMessage : noMessage;
      const otherMessage = choice === 'Yes' ? noMessage : yesMessage;

      await selected.check();
      await expect(selected, `Patient identifying data ${choice} is selected`).toBeChecked();
      await expect(other, `Patient identifying data ${choice === 'Yes' ? 'No' : 'Yes'} is not selected`).not.toBeChecked();
      await expect(message, `NDS message for ${choice} is displayed`).toBeVisible();
      await expect(otherMessage, `NDS message for ${choice === 'Yes' ? 'No' : 'Yes'} is not displayed`).toHaveCount(0);

      await page.getByRole('button', { name: 'Save Changes' }).click();
      await expect(page.getByText('The customer information was successfully saved.'), `SDP Operations customer is saved with Patient identifying data ${choice}`).toBeVisible();
      await verifySavedInSearch('SDP Operations');
      await page.getByText('Authorizations', { exact: true }).first().click();
      await expect(cdwNoRadio, 'CDW Data No is still saved for SDP Operations').toBeChecked();
      await expect(selected, `Patient identifying data ${choice} is saved`).toBeChecked();
      await expect(other, `Patient identifying data ${choice === 'Yes' ? 'No' : 'Yes'} is not saved`).not.toBeChecked();
      await expect(message, `NDS message for ${choice} is displayed after reopening the customer`).toBeVisible();
    };

    await selectSaveAndReopen('Yes');
    await selectSaveAndReopen('No');
  });

  await test.step('Clicking No on Customer Type Suggestion keeps SDP Operations and CDW Data No', async () => {
    await cdwYesRadio.check();
    await expect(dialog, 'Customer Type Suggestion dialog is displayed').toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Yes' }), 'Yes button is displayed').toBeVisible();
    await expect(dialog.getByRole('button', { name: 'No' }), 'No button is displayed').toBeVisible();
    await dialog.getByRole('button', { name: 'No' }).click();
    await expect(dialog, 'Dialog closes after No').toBeHidden();
    await expect(cdwNoRadio, 'CDW Data stays No after No').toBeChecked();
    await expect(cdwYesRadio, 'CDW Data Yes is not selected after No').not.toBeChecked();
    await page.getByText('Customer Details', { exact: true }).first().click();
    await expect(customerType.locator('option:checked'), 'Customer Type stays SDP Operations after No').toHaveText('SDP Operations');
    await page.getByText('Authorizations', { exact: true }).first().click();
  });

  await test.step('Selecting CDW Data Yes suggests Healthcare Operations', async () => {
    await cdwYesRadio.check();
    await expect(dialog, 'Customer Type Suggestion dialog is displayed').toBeVisible();
    await expect(dialog.getByText('Customer Type Suggestion'), 'Customer Type Suggestion title is displayed').toBeVisible();
    await expect(dialog.getByText(/Customer Type will be changed to Healthcare Operations due to the CDW Authorization Selections/), 'Dialog suggests Healthcare Operations').toBeVisible();
    await confirmYes();
    await expect(dialog, 'Dialog closes after Yes').toBeHidden();
    await expect(cdwYesRadio, 'CDW Data Yes is selected').toBeChecked();
  });

  await test.step('Customer Type is back to Healthcare Operations', async () => {
    await page.getByText('Customer Details', { exact: true }).first().click();
    await expect(customerType.locator('option:checked'), 'Customer Type is changed to Healthcare Operations').toHaveText('Healthcare Operations');
  });

  await test.step('Select all authorizations and save', async () => {
    await page.getByText('Authorizations', { exact: true }).first().click();
    const authorizationBoxes = page.getByRole('checkbox');
    await expect(authorizationBoxes, 'All authorizations are listed').toHaveCount(totalAuthorizations);
    for (let i = 0; i < totalAuthorizations; i++) {
      await authorizationBoxes.nth(i).check();
      await expect(authorizationBoxes.nth(i), `Authorization ${i + 1} is selected`).toBeChecked();
    }
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('The customer information was successfully saved.'), 'Customer information is saved').toBeVisible();
  });

  await test.step('Verify the saved Healthcare Operations customer in Customer Search', async () => {
    await verifySavedInSearch('Healthcare Operations');
    await page.getByText('Authorizations', { exact: true }).first().click();
    await expect(cdwYesRadio, 'CDW Data Yes is saved for Healthcare Operations').toBeChecked();
    await expect(page.getByRole('checkbox'), 'All authorizations are listed').toHaveCount(totalAuthorizations);
    for (let i = 0; i < totalAuthorizations; i++) {
      await expect(page.getByRole('checkbox').nth(i), `Authorization ${i + 1} is saved as selected`).toBeChecked();
    }
  });

  const verifyAuthorizationsUnchanged = async (type: string) => {
    await page.getByText('Authorizations', { exact: true }).first().click();
    await expect(page).toHaveURL(/\/customers\/edit\/\d+\/authorizations/);
    await expect(cdwYesRadio, `CDW Data Yes is unchanged for ${type}`).toBeChecked();
    await expect(page.getByRole('checkbox'), 'All authorizations are listed').toHaveCount(totalAuthorizations);
    for (let i = 0; i < totalAuthorizations; i++) {
      await expect(page.getByRole('checkbox').nth(i), `Authorization ${i + 1} is still selected for ${type}`).toBeChecked();
    }
  };

  for (const [from, to] of [['Healthcare Operations', 'Other'], ['Other', 'Internal']]) {
    await test.step(`Change Customer Type from ${from} to ${to}, save, and verify in Customer Search`, async () => {
      await page.getByText('Customer Details', { exact: true }).first().click();
      await expect(customerType.locator('option:checked'), `Customer Type starts as ${from}`).toHaveText(from);
      await customerType.selectOption(to);
      await expect(dialog, `No dialog is shown when changing from ${from} to ${to}`).toBeHidden();
      if (to === 'Other') {
        const contractorNo = page.getByRole('radio', { name: 'No' }).first();
        const contractorYes = page.getByRole('radio', { name: 'Yes' }).first();
        await expect(contractorNo, 'Is Contractor defaults to No').toBeChecked();
        await contractorYes.check();
        await expect(contractorYes, 'Is Contractor Yes is selected').toBeChecked();
        await expect(contractorNo, 'Is Contractor No is cleared').not.toBeChecked();
      }
      await page.getByRole('button', { name: 'Save Changes' }).click();
      await expect(page.getByText('The customer information was successfully saved.'), `${to} customer is saved`).toBeVisible();
      await verifySavedInSearch(to, to !== 'Healthcare Operations');
      await verifyAuthorizationsUnchanged(to);
    });
  }

  const SOFTWARE_CATEGORY = 'AzureDevTest';
  const SOFTWARE_COMMENTS = 'Automation Testing Purpose';
  const softwareFilter = page.locator('input').first();
  const nonEmptyRows = page.locator('table tbody tr:not(:has(td[colspan]))');

  const chooseDialogOption = async (option: string) => {
    const nativeSelect = dialog.locator('select').first();
    if ((await nativeSelect.count()) > 0) {
      await nativeSelect.selectOption({ label: option });
    } else {
      await dialog.locator('p-select').first().click();
      await page.getByRole('option', { name: option, exact: true }).click();
    }
  };

  const futureDate = () => {
    const date = new Date();
    date.setDate(date.getDate() + 30 + Math.floor(Math.random() * 300));
    return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}/${date.getFullYear()}`;
  };

  const openManageSoftware = async () => {
    await page.getByText('Manage Software', { exact: true }).first().click();
    await expect(page).toHaveURL(appRoute(/\/software\/?$/));
    await expect(page.getByRole('heading', { name: 'Manage Software' }), 'Manage Software heading is displayed').toBeVisible();
  };

  const searchSoftware = async (name: string) => {
    await softwareFilter.fill(name);
    await softwareFilter.press('Enter');
    await expect(nonEmptyRows, `Filtering by '${name}' lists only that software`).toHaveCount(1);
  };

  const addSoftware = async (name: string) => {
    await openManageSoftware();
    await page.getByRole('button', { name: 'Add Software' }).click();
    await expect(dialog, 'Add Software dialog is displayed').toBeVisible();
    await expect(dialog.getByText('Add Software', { exact: true }), 'Add Software title is displayed').toBeVisible();
    for (const label of ['Software Type', 'Software Category', 'Comments']) {
      await expect(dialog.getByText(label, { exact: true }), `${label} label is displayed`).toBeVisible();
    }
    await expect(dialog.getByRole('button', { name: 'Save' }), 'Save button is displayed').toBeVisible();
    await dialog.locator('input').first().fill(name);
    await chooseDialogOption(SOFTWARE_CATEGORY);
    await dialog.locator('textarea').fill(SOFTWARE_COMMENTS);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog, 'Add Software dialog closes after Save').toBeHidden();
    const firstRow = nonEmptyRows.first();
    await expect(firstRow.locator('td').nth(0), 'Saved Software Type is on the first row').toHaveText(name);
    await expect(firstRow.locator('td').nth(2), 'Saved Software Category is displayed').toHaveText(SOFTWARE_CATEGORY);
    await expect(firstRow.locator('td').nth(3), 'Saved Comments are displayed').toHaveText(SOFTWARE_COMMENTS);
  };

  const openCustomerSoftwareTab = async () => {
    await page.getByText('Manage Customers', { exact: true }).first().click();
    await expect(page).toHaveURL(appRoute(/\/customers\/?$/));
    await searchByAdAccount();
    await expect(resultRows, 'Search returns the saved customer').toHaveCount(1);
    await resultRows.first().getByRole('button', { name: 'Select' }).click();
    await expect(page).toHaveURL(appRoute(/\/customers\/edit\/\d+/));
    await page.getByText('Software', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Software Membership' }), 'Software Membership heading is displayed').toBeVisible();
  };

  const addSoftwareMembership = async (name: string) => {
    await page.getByRole('button', { name: 'Add Software Membership' }).click();
    await expect(dialog, 'Add Software Membership dialog is displayed').toBeVisible();
    await expect(dialog.getByText('Add Software Membership', { exact: true }), 'Add Software Membership title is displayed').toBeVisible();
    await expect(dialog.getByText('Software Type', { exact: true }), 'Software Type label is displayed').toBeVisible();
    await expect(dialog.getByText('Expiration Date', { exact: true }), 'Expiration Date label is displayed').toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' }), 'Cancel button is displayed').toBeVisible();
    await chooseDialogOption(name);
    const expirationInput = dialog.locator('input').last();
    const expiration = futureDate();
    await expirationInput.click();
    await expirationInput.pressSequentially(expiration);
    await page.keyboard.press('Tab');
    await expect(expirationInput, 'Expiration Date is entered').toHaveValue(expiration);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Software membership was added.'), 'Software membership is added').toBeVisible();
    const membershipRow = nonEmptyRows.filter({ hasText: name });
    await expect(membershipRow, `${name} is listed in Software Membership`).toHaveCount(1);
    await expect(membershipRow.locator('td').nth(2), 'Expiration Date is displayed').toHaveText(/\d{1,2}\/\d{1,2}\/\d{2}/);
    await expect(membershipRow.locator('td').nth(3), 'Software Category is displayed').toHaveText(SOFTWARE_CATEGORY);
    await expect(membershipRow.getByRole('button', { name: 'Delete' }), 'Delete button is displayed').toBeVisible();
  };

  const openSoftwareMembers = async (name: string) => {
    await openManageSoftware();
    await searchSoftware(name);
    await nonEmptyRows.first().getByRole('button', { name: 'Select' }).click();
    await expect(page).toHaveURL(appRoute(`/software/view/${name}`));
    await expect(page.getByRole('heading', { name: `${name} Members` }), 'Software Members heading is displayed').toBeVisible();
  };

  const expectCustomerListedOnSoftware = async () => {
    const member = nonEmptyRows.first();
    await expect(nonEmptyRows, 'One member is listed').toHaveCount(1);
    await expect(member.locator('td').nth(0), 'Member First Name is displayed').toHaveText('VHACDWBaseCamp');
    await expect(member.locator('td').nth(1), 'Member Last Name is displayed').toHaveText('Test3');
    await expect(member.locator('td').nth(2), 'Member AD Account is displayed').toHaveText(new RegExp(adAccount.replace('\\', '\\\\'), 'i'));
    await expect(member.locator('td').nth(3), 'Member Email is displayed').toHaveText('VHACDWBaseCampTest3@va.gov');
    await expect(member.locator('td').nth(4), 'Member Expiration Date is displayed').toHaveText(/\d{1,2}\/\d{1,2}\/\d{2}/);
  };

  const deleteSoftware = async (name: string) => {
    await page.getByRole('button', { name: 'Delete Software' }).click();
    await expect(dialog, 'Delete Software dialog is displayed').toBeVisible();
    await expect(dialog.getByText('Delete Software', { exact: true }), 'Delete Software title is displayed').toBeVisible();
    await expect(dialog.getByText(`Are you sure you want to delete ${name}?`), 'Delete confirmation message is displayed').toBeVisible();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(dialog, 'Delete Software dialog closes').toBeHidden();
  };

  const expectSoftwareGone = async (name: string) => {
    await openManageSoftware();
    await softwareFilter.fill(name);
    await softwareFilter.press('Enter');
    await expect(nonEmptyRows, `${name} is no longer listed in Manage Software`).toHaveCount(0);
  };

  let softwareName = `AutomationTesting${nextWorkgroupSequence('software-counter.txt')}`;
  await test.step('Add software, assign it to the customer, then delete the software', async () => {
    await addSoftware(softwareName);
    await openCustomerSoftwareTab();
    await addSoftwareMembership(softwareName);
    await openSoftwareMembers(softwareName);
    await expectCustomerListedOnSoftware();
    await deleteSoftware(softwareName);
    await expectSoftwareGone(softwareName);
    await openCustomerSoftwareTab();
    await expect(nonEmptyRows, 'Customer has no software after the software is deleted').toHaveCount(0);
  });

  const firstSoftwareName = softwareName;
  softwareName = `AutomationTesting${nextWorkgroupSequence('software-counter.txt')}`;
  await test.step('Add software again, assign it, remove it from the customer, then delete the software', async () => {
    await addSoftware(softwareName);
    await openCustomerSoftwareTab();
    await addSoftwareMembership(softwareName);
    await openSoftwareMembers(softwareName);
    await expectCustomerListedOnSoftware();

    await openCustomerSoftwareTab();
    await nonEmptyRows.filter({ hasText: softwareName }).getByRole('button', { name: 'Delete' }).click();
    if (await dialog.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false)) {
      await dialog.getByRole('button', { name: /^(Yes|Delete)$/ }).click();
    }
    await expect(nonEmptyRows.filter({ hasText: softwareName }), 'Software is removed from the customer').toHaveCount(0);

    await openSoftwareMembers(softwareName);
    await expect(nonEmptyRows, 'Customer no longer appears on the software').toHaveCount(0);
    await deleteSoftware(softwareName);
    await expectSoftwareGone(softwareName);
  });

  await test.step('Reopen the customer before deleting', async () => {
    await page.getByText('Manage Customers', { exact: true }).first().click();
    await expect(page).toHaveURL(appRoute(/\/customers\/?$/));
    await searchByAdAccount();
    await expect(resultRows, 'Search returns the saved customer').toHaveCount(1);
    await resultRows.first().getByRole('button', { name: 'Select' }).click();
    await expect(page).toHaveURL(appRoute(/\/customers\/edit\/\d+/));
  });

  await test.step('Change Customer Type from Internal to Research, which hides the Authorizations tab, save, and verify in Customer Search', async () => {
    await page.getByText('Customer Details', { exact: true }).first().click();
    const authorizationsTab = page.getByText('Authorizations', { exact: true });
    await expect(authorizationsTab.first(), 'Authorizations tab is displayed for Internal').toBeVisible();
    await expect(customerType.locator('option:checked'), 'Customer Type starts as Internal').toHaveText('Internal');
    await customerType.selectOption('Research');
    await expect(dialog, 'No dialog is shown when changing from Internal to Research').toBeHidden();
    await expect(authorizationsTab, 'Authorizations tab is hidden for Research').toHaveCount(0);
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('The customer information was successfully saved.'), 'Research customer is saved').toBeVisible();
    await verifySavedInSearch('Research', true);
    await expect(authorizationsTab, 'Authorizations tab stays hidden for the saved Research customer').toHaveCount(0);
  });

  let customerId = '';
  // Customer ID is shown in a read-only textbox.
  const customerIdField = () => page.getByRole('textbox', { name: 'Customer ID' });
  await test.step('Delete the customer', async () => {
    await page.getByRole('button', { name: 'Back to Customer Search' }).click();
    await expect(page).toHaveURL(appRoute(/\/customers\/?$/));
    await searchByAdAccount();
    await expect(resultRows, 'Search returns the customer before deletion').toHaveCount(1);
    await resultRows.first().getByRole('button', { name: 'Select' }).click();
    await expect(page).toHaveURL(appRoute(/\/customers\/edit\/\d+/));
    await expect(customerIdField(), 'Customer ID is displayed on the customer').toHaveValue(/^\d+$/);
    customerId = await customerIdField().inputValue();
    expect(customerId, 'Customer ID is collected before deleting').toMatch(/^\d+$/);
    expect(page.url(), 'Customer ID matches the customer being opened').toContain(`/customers/edit/${customerId}`);
    await page.getByRole('button', { name: 'Delete Customer' }).click();
    await expect(dialog, 'Delete confirmation is displayed').toBeVisible();
    await confirmYes();
    await expect(page).toHaveURL(appRoute(/\/customers\/?$/));
    await expect(
      page.getByText(`The customer ${adAccount} was successfully deleted.`),
      'Customer deleted success message is displayed',
    ).toBeVisible();
  });

  await test.step('Deleted customer is hidden unless Show Deleted Customers is selected', async () => {
    const selectButtons = page.getByRole('button', { name: 'Select' });
    await searchByAdAccount();
    await expect(selectButtons, 'Deleted customer is not listed').toHaveCount(0);

    await page.getByRole('checkbox', { name: 'Show Deleted Customers' }).check();
    await searchByAdAccount();
    await expect(selectButtons.first(), 'Deleted customers are listed when Show Deleted Customers is selected').toBeVisible();
    // Every run deletes a customer with this AD account, so the new one can be beyond the first results page.
    const deletedRow = resultRows.filter({ hasText: phone });
    const pager = page.locator('p-paginator');
    const pageReport = pager.locator('.p-paginator-current');
    const nextPage = pager.getByRole('button', { name: 'Next Page' });
    while ((await deletedRow.count()) === 0 && (await nextPage.isVisible()) && (await nextPage.isEnabled())) {
      const current = (await pageReport.innerText()).trim();
      await nextPage.click();
      await expect(pageReport, 'Pager moves to the next page of deleted customers').not.toHaveText(current);
    }
    await expect(deletedRow, 'The deleted customer is listed').toHaveCount(1);
  });

  // BaseCamp stamps history in US Central time, so "today" must be taken there, not from the test machine's clock.
  const centralParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date());
  const centralPart = (type: string) => Number(centralParts.find((p) => p.type === type)?.value);
  const pad = (n: number) => String(n).padStart(2, '0');
  const isoToday = `${centralPart('year')}-${pad(centralPart('month'))}-${pad(centralPart('day'))}`;
  const usToday = `${centralPart('month')}/${centralPart('day')}/${String(centralPart('year')).slice(-2)}`;
  const historyRows = () => page.locator('table').filter({ visible: true }).first().locator('tbody tr');

  await test.step('Open the deleted customer, which now lists every customer type it had', async () => {
    const deletedRow = resultRows.filter({ hasText: phone });
    for (const type of ['Healthcare Operations', 'SDP Operations', 'Other', 'Internal', 'Research']) {
      await expect(deletedRow.locator('td:nth-child(4)'), `Deleted customer's Customer Type lists ${type}`).toContainText(type);
    }
    await deletedRow.scrollIntoViewIfNeeded();
    await deletedRow.getByRole('button', { name: 'Select' }).click();
    await expect(page).toHaveURL(appRoute(`/customers/editdeleted/${customerId}$`));
  });

  await test.step('Deleted customer details match, with a blank Customer Type', async () => {
    await expect(
      page.getByRole('heading', { name: 'Manage Customer - VHACDWBaseCamp Test3 (Deleted)' }),
      'Deleted customer heading is displayed',
    ).toBeVisible();
    await expect(customerIdField(), 'Customer ID matches the customer that was deleted').toHaveValue(customerId);
    await expect(page.getByText(adAccount), 'AD Account is displayed').toBeVisible();
    await expect(page.getByRole('textbox', { name: 'First Name' }), 'First Name is displayed').toHaveValue('VHACDWBaseCamp');
    await expect(page.getByRole('textbox', { name: 'Last Name' }), 'Last Name is displayed').toHaveValue('Test3');
    await expect(page.getByRole('textbox', { name: 'Email Address' }), 'Email Address is displayed').toHaveValue('VHACDWBaseCampTest3@va.gov');
    await expect(page.getByRole('textbox', { name: 'Phone' }), 'Phone is displayed').toHaveValue(phone);
    await expect(page.getByRole('textbox', { name: 'Comments' }), 'Comments are displayed').toHaveValue('Automation Testing');
    await expect(customerType, 'Customer Type is blank for a deleted customer').toHaveValue('');
    await expect(page.getByRole('radio', { name: 'Yes' }).first(), 'Is Contractor Yes is displayed').toBeChecked();
  });

  await test.step('Account History: the second-to-last row has the current date and the Customer ID', async () => {
    await page.getByText('History', { exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`/customers/editdeleted/${customerId}/history`));
    await expect(page.getByRole('tab', { name: 'Account History' }), 'Account History tab is displayed').toBeVisible();
    const rows = historyRows();
    await expect(rows.first(), 'Account History lists rows').toBeVisible();
    const count = await rows.count();
    expect(count, 'Account History has at least two rows').toBeGreaterThan(1);
    await rows.last().scrollIntoViewIfNeeded();
    await expect(rows.nth(count - 2).locator('td').nth(0), 'Second-to-last row shows the Customer ID').toHaveText(customerId);
    await expect(rows.nth(count - 2).locator('td').nth(1), 'Second-to-last row shows the current system date').toContainText(isoToday);
    await expect(rows.last().locator('td').nth(0), 'Last row shows the Customer ID').toHaveText(customerId);
    await expect(rows.last().locator('td').nth(1), 'Last row is the current record').toHaveText('Now');
  });

  await test.step('Membership History: the last two rows are the software memberships with correct dates', async () => {
    await page.getByRole('tab', { name: 'Membership History' }).click();
    await expect(page).toHaveURL(new RegExp(`/customers/edit/${customerId}/history/membership`));
    const rows = historyRows();
    await expect(rows.first(), 'Membership History lists rows').toBeVisible();
    await rows.last().scrollIntoViewIfNeeded();
    const count = await rows.count();
    expect(count, 'Membership History has at least two rows').toBeGreaterThan(1);
    const dateTime = new RegExp(`^${usToday.replace(/\//g, '\\/')}, \\d{1,2}:\\d{2}\\s[AP]M$`);
    for (const [offset, name] of [[2, firstSoftwareName], [1, softwareName]] as const) {
      const cells = rows.nth(count - offset).locator('td');
      await expect(cells.nth(1), `${name}: PAccount ID is the Customer ID`).toHaveText(customerId);
      await expect(cells.nth(2), 'PGroup Name is the software added').toHaveText(name);
      await expect(cells.nth(3), `${name}: PGroup Type is Software`).toHaveText('Software');
      await expect(cells.nth(5), `${name}: Added Date is today`).toHaveText(dateTime);
      await expect(cells.nth(6), `${name}: Removed Date is today`).toHaveText(dateTime);
    }
  });
}

test('Manage Customers: verify sorting and pagination, then add a customer, change its types, add software and delete it', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);
  await test.step('Sorting each column ascending and descending orders the customers correctly', () => verifySorting(page));
  await test.step('Pagination moves forward, back, to the last page and first page', () => verifyPagination(page));
  await test.step('Add Customer, change customer types, add software, then delete it', () => addAndDeleteCustomer(page));
});