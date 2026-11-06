import { test, expect } from './support/fixtures';
import { config } from './support/config';
import * as E from './support/elements';

const CUSTOMER_COLUMNS = [
  'Customer Name',
  'Email Address',
  'AD Account',
  'Customer Type',
  'Is Contractor',
  'Phone',
  'Auth Expiration Date',
];

test('Manage Customers: verify the page layout, search controls, and customer list', async ({ page }) => {
  await page.goto(process.env.BASE_URL ?? config.baseUrl);
  await expect(page).toHaveTitle(config.expectedTitle);
  await expect(page.locator(E.HOME_BODY), 'BaseCamp home page body is displayed').toBeVisible();

  const homeUrl = page.url();
  await page.getByText('Manage Customers', { exact: true }).first().click();
  await expect(page).not.toHaveURL(homeUrl);
  expect(page.url(), 'Manage Customers page is displayed').toContain('/App/customers');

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
  await page.goto((process.env.BASE_URL ?? config.baseUrl).replace(/\/home.*$/, '') + '/customers');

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

test('Manage Customers: open the first customer with Select and verify its details and tabs', async ({ page }) => {
  test.setTimeout(3 * 60 * 1000);
  const customersUrl = (process.env.BASE_URL ?? config.baseUrl).replace(/\/home.*$/, '') + '/customers';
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
    await expect(page, 'Customer edit page is displayed').toHaveURL(/\/App\/customers\/edit\/\d+/);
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
    await expect(page, 'Manage Customers list is displayed').toHaveURL(/\/App\/customers$/);
    await expect(rows.first(), 'Customer table lists customers again').toBeVisible();
  });
});

test('Manage Customers: open a random customer with Select, collect its details, and search with them', async ({ page }) => {
  test.setTimeout(5 * 60 * 1000);
  const customersUrl = (process.env.BASE_URL ?? config.baseUrl).replace(/\/home.*$/, '') + '/customers';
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
    await expect(page, 'Customer edit page is displayed').toHaveURL(/\/App\/customers\/edit\/\d+/);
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
    await expect(page, 'Manage Customers list is displayed').toHaveURL(/\/App\/customers$/);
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
});

const lower = (v: string) => v.toLowerCase();
const dateKey = (v: string) => {
  const m = v.replace(/[\u202f\u00a0]/g, ' ').match(/^(\d+)\/(\d+)\/(\d+),\s*(\d+):(\d+)\s*(AM|PM)$/i);
  if (!m) return Number.NaN;
  const hour = (Number(m[4]) % 12) + (m[6].toUpperCase() === 'PM' ? 12 : 0);
  return new Date(2000 + Number(m[3]), Number(m[1]) - 1, Number(m[2]), hour, Number(m[5])).getTime();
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
  return keys.every((k, i) => i === 0 || (direction === 'ascending' ? keys[i - 1] <= k : keys[i - 1] >= k));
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

test('Manage Customers: sorting each column ascending and descending orders the customers correctly', async ({ page }) => {
  test.setTimeout(5 * 60 * 1000);
  await page.goto((process.env.BASE_URL ?? config.baseUrl).replace(/\/home.*$/, '') + '/customers');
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
});

test('Manage Customers: pagination moves forward, back, to the last page and first page', async ({ page }) => {
  test.setTimeout(3 * 60 * 1000);
  await page.goto((process.env.BASE_URL ?? config.baseUrl).replace(/\/home.*$/, '') + '/customers');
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
    await pager.getByRole('button', { name: '3', exact: true }).click();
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
});
