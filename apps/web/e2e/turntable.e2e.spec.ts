import { mkdirSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const SHOTS_DIR = '/tmp/tt-e2e-shots';
mkdirSync(SHOTS_DIR, { recursive: true });

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore expected 401/403/409 network console logs when testing negative states
      if (text.includes('Failed to load resource: the server responded with a status of')) return;
      errors.push(`console.error: ${text}`);
    }
  });
  return errors;
}

async function loginDevContext(
  browser: Browser,
  options: {
    persona?: string;
    email?: string;
    displayName?: string;
    viewport?: { width: number; height: number };
  },
): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const context = await browser.newContext({
    viewport: options.viewport ?? { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const errors = attachErrorCollector(page);
  const res = await context.request.post('http://127.0.0.1:3001/api/auth/dev-login', {
    data: options.persona
      ? { persona: options.persona }
      : { email: options.email, display_name: options.displayName },
  });
  expect(res.ok(), `dev-login failed with status ${res.status()}`).toBe(true);
  return { context, page, errors };
}

async function assertNoHorizontalOverflow(page: Page, routeLabel: string) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(
    overflow,
    `Horizontal overflow detected on ${routeLabel}: scrollWidth exceeded innerWidth by ${overflow}px`,
  ).toBeLessThanOrEqual(2);
}

test.describe('Suite 1: Auth, PWA Installability, Responsive Desktop & Mobile Views (Seeded Data)', () => {
  test('1.1 Unauthenticated redirect, login screen, PWA manifest & service worker', async ({
    page,
    request,
  }) => {
    const errors = attachErrorCollector(page);

    // PWA assets check
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      display: string;
      name: string;
      icons: Array<{ sizes: string }>;
      shortcuts: Array<{ name: string }>;
    };
    expect(manifest.display).toBe('standalone');
    expect(manifest.name).toContain('TurnTable');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
    expect(manifest.shortcuts.length).toBeGreaterThanOrEqual(3);

    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()['service-worker-allowed']).toBe('/');

    const offlineRes = await request.get('/offline.html');
    expect(offlineRes.status()).toBe(200);

    // Stale/invalid tt_access_token cookie must NOT cause a / <-> /login redirect loop
    await page.context().addCookies([
      {
        name: 'tt_access_token',
        value: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzdGFsZSJ9.invalid',
        url: 'http://127.0.0.1:3001',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const staleNavs: string[] = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) staleNavs.push(frame.url());
    });

    // Unauthenticated root redirects to /login once and clears the stale cookie
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.waitForURL(/\/login/);
    await page.waitForTimeout(1000);
    expect(staleNavs.length).toBeLessThanOrEqual(3);
    expect(page.url()).toMatch(/\/login/);
    const remainingCookies = await page.context().cookies('http://127.0.0.1:3001');
    expect(remainingCookies.find((c) => c.name === 'tt_access_token')).toBeUndefined();
    await expect(page.getByRole('heading', { name: 'TurnTable' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Maya Lin/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, '/login (mobile)');
    await page.screenshot({ path: `${SHOTS_DIR}/mobile-01-login.png`, fullPage: true });

    // Click Maya Lin persona button directly in UI
    await page.getByRole('button', { name: /Maya Lin/i }).click();
    await page.waitForURL('http://127.0.0.1:3001/');
    await expect(page.getByRole('heading', { name: /Good day, Maya/i })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('1.2 Desktop (1280x800) full walkthrough & visual capture of all 5 sections', async ({
    browser,
  }) => {
    const { context, page, errors } = await loginDevContext(browser, {
      persona: 'maya',
      viewport: { width: 1280, height: 800 },
    });
    try {
      // Home
      await page.goto('/');
      await expect(page.getByRole('heading', { name: /Good day, Maya/i })).toBeVisible();
      await expect(page.getByText('Maple St. Loft').first()).toBeVisible();
      await expect(page.getByText(/You are owed \$/i)).toBeVisible();
      await assertNoHorizontalOverflow(page, '/ (desktop)');
      await page.screenshot({ path: `${SHOTS_DIR}/desktop-01-home.png`, fullPage: true });

      // Tasks
      await page
        .getByRole('link', { name: /^Tasks/ })
        .first()
        .click();
      await page.waitForURL(/\/tasks/);
      await expect(page.getByRole('heading', { name: /Tasks & Turns/i })).toBeVisible();
      await expect(page.getByText('Cook household dinner').first()).toBeVisible();
      await assertNoHorizontalOverflow(page, '/tasks (desktop)');
      await page.screenshot({ path: `${SHOTS_DIR}/desktop-02-tasks.png`, fullPage: true });

      // Expenses Feed + Balances
      await page
        .getByRole('link', { name: /^Expenses/ })
        .first()
        .click();
      await page.waitForURL(/\/expenses/);
      await expect(page.getByRole('heading', { name: /Expenses & Balances/i })).toBeVisible();
      await expect(page.getByText('Monthly Loft Rent').first()).toBeVisible();
      await assertNoHorizontalOverflow(page, '/expenses (desktop)');
      await page.screenshot({ path: `${SHOTS_DIR}/desktop-03-expenses.png`, fullPage: true });

      await page.getByRole('button', { name: /^Balances$/i }).click();
      await expect(page.getByText('Recommended transfers')).toBeVisible();
      await page.waitForTimeout(100);
      await page.screenshot({ path: `${SHOTS_DIR}/desktop-04-balances.png`, fullPage: true });

      // Insights Overview + Spending + Tasks
      await page
        .getByRole('link', { name: /^Insights/ })
        .first()
        .click();
      await page.waitForURL(/\/insights/);
      await expect(page.getByRole('heading', { name: /^Insights$/i })).toBeVisible();
      await expect(page.getByText('Shared spending over time')).toBeVisible();
      // Computed workload balance score (> 10 completions in 90d seeded fixture)
      await expect(page.getByText(/\/100/)).toBeVisible();
      await assertNoHorizontalOverflow(page, '/insights (desktop)');
      await page.screenshot({ path: `${SHOTS_DIR}/desktop-05-insights.png`, fullPage: true });

      await page.getByRole('button', { name: /^Spending$/ }).click();
      await expect(page.getByText('Fronted vs allocated share')).toBeVisible();
      await page.getByRole('button', { name: /^Tasks$/ }).click();
      await expect(page.getByText('Daily schedule heatmap')).toBeVisible();

      // Household
      await page
        .getByRole('link', { name: /^Household/ })
        .first()
        .click();
      await page.waitForURL(/\/household/);
      await expect(page.getByText('Maya Lin').first()).toBeVisible();
      await expect(page.getByText('Jordan Park').first()).toBeVisible();
      await expect(page.getByText('Sam Rivera').first()).toBeVisible();
      await assertNoHorizontalOverflow(page, '/household (desktop)');
      await page.screenshot({ path: `${SHOTS_DIR}/desktop-06-household.png`, fullPage: true });

      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('1.3 Mobile PWA (390x844) bottom tab navigation, zero overflow & visual capture', async ({
    browser,
  }) => {
    const { context, page, errors } = await loginDevContext(browser, {
      persona: 'maya',
      viewport: { width: 390, height: 844 },
    });
    try {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: /Good day, Maya/i })).toBeVisible();
      const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation' });
      await expect(mobileNav).toBeVisible();
      await assertNoHorizontalOverflow(page, '/ (mobile)');
      await page.screenshot({ path: `${SHOTS_DIR}/mobile-02-home.png`, fullPage: false });

      await mobileNav.getByRole('link', { name: 'Tasks' }).click();
      await page.waitForURL(/\/tasks/);
      await expect(page.getByText('Cook household dinner').first()).toBeVisible();
      await assertNoHorizontalOverflow(page, '/tasks (mobile)');
      await page.screenshot({ path: `${SHOTS_DIR}/mobile-03-tasks.png`, fullPage: false });

      await mobileNav.getByRole('link', { name: 'Expenses' }).click();
      await page.waitForURL(/\/expenses/);
      await expect(page.getByText('Wood-Fired Pizza Night').first()).toBeVisible();
      await assertNoHorizontalOverflow(page, '/expenses (mobile)');
      await page.screenshot({ path: `${SHOTS_DIR}/mobile-04-expenses.png`, fullPage: false });

      await mobileNav.getByRole('link', { name: 'Insights' }).click();
      await page.waitForURL(/\/insights/);
      await expect(page.getByText('Shared spending over time')).toBeVisible();
      await assertNoHorizontalOverflow(page, '/insights (mobile)');
      await page.screenshot({ path: `${SHOTS_DIR}/mobile-05-insights.png`, fullPage: false });

      await mobileNav.getByRole('link', { name: 'Household' }).click();
      await page.waitForURL(/\/household/);
      await expect(page.getByRole('heading', { name: 'Maple St. Loft' })).toBeVisible();
      await assertNoHorizontalOverflow(page, '/household (mobile)');
      await page.screenshot({ path: `${SHOTS_DIR}/mobile-06-household.png`, fullPage: false });

      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});

test.describe.serial('Suite 2: Full Synthetic 3-Roommate End-to-End Feature Verification', () => {
  const runId = Date.now();
  const elena = { email: `elena-${runId}@turntable.local`, displayName: 'Elena Vance' };
  const marcus = { email: `marcus-${runId}@turntable.local`, displayName: 'Marcus Chen' };
  const priya = { email: `priya-${runId}@turntable.local`, displayName: 'Priya Nair' };
  const householdName = `Birch Loft ${runId}`;

  test('2.1 Onboarding, Household Creation, Invite Links & Multi-Member Join', async ({
    browser,
  }) => {
    const e = await loginDevContext(browser, elena);
    try {
      // Fresh user with 0 households redirects to /onboarding
      await e.page.goto('/');
      await e.page.waitForURL(/\/onboarding/);
      await expect(e.page.getByRole('heading', { name: 'Set up your household' })).toBeVisible();

      // Create household
      await e.page.getByPlaceholder('e.g. Maple St. Loft').fill(householdName);
      await e.page.getByRole('button', { name: /Create household/i }).click();
      await e.page.waitForURL('http://127.0.0.1:3001/');
      await expect(e.page.getByText(householdName).first()).toBeVisible();
      await expect(e.page.getByText('Settled up')).toBeVisible();

      // Generate invite link #1 for Marcus
      await e.page.goto('/household');
      await e.page.getByRole('button', { name: /^Invite$/ }).click();
      await e.page.getByPlaceholder('roommate@example.com').fill(marcus.email);
      await e.page.getByRole('button', { name: /Send email invite|Generate invite link/i }).click();
      const inviteUrl1 = (await e.page.locator('p.font-mono').first().innerText()).trim();
      expect(inviteUrl1).toContain('/invite/');
      await e.page.getByRole('button', { name: 'Close dialog' }).click();

      // Marcus accepts invite via deep-link /invite/[token]
      const m = await loginDevContext(browser, marcus);
      try {
        await m.page.goto(inviteUrl1);
        await expect(m.page.getByRole('heading', { name: 'Household invitation' })).toBeVisible();
        await m.page.getByRole('button', { name: /Join household/i }).click();
        await m.page.waitForURL('http://127.0.0.1:3001/');
        await expect(m.page.getByText(householdName).first()).toBeVisible();
        expect(m.errors).toEqual([]);
      } finally {
        await m.context.close();
      }

      // Generate invite link #2 for Priya
      await e.page.getByRole('button', { name: /^Invite$/ }).click();
      await e.page.getByRole('button', { name: /Generate invite link/i }).click();
      const inviteUrl2 = (await e.page.locator('p.font-mono').first().innerText()).trim();
      const token2 = inviteUrl2.split('/invite/')[1]!;
      await e.page.getByRole('button', { name: 'Close dialog' }).click();

      // Priya joins via /onboarding "Join invite" tab
      const p = await loginDevContext(browser, priya);
      try {
        await p.page.goto('/onboarding');
        await p.page.getByRole('button', { name: /Join invite/i }).click();
        await p.page.getByPlaceholder(/Paste invite token/i).fill(token2);
        await p.page.getByRole('button', { name: /Accept invitation/i }).click();
        await p.page.waitForURL('http://127.0.0.1:3001/');
        await expect(p.page.getByText(householdName).first()).toBeVisible();
        expect(p.errors).toEqual([]);
      } finally {
        await p.context.close();
      }

      // Verify all 3 members visible in Household Members tab
      await e.page.reload();
      await expect(e.page.getByText(elena.displayName).first()).toBeVisible();
      await expect(e.page.getByText(marcus.displayName).first()).toBeVisible();
      await expect(e.page.getByText(priya.displayName).first()).toBeVisible();
      expect(e.errors).toEqual([]);
    } finally {
      await e.context.close();
    }
  });

  test('2.2 Tasks: Create with Live 5-Turn Preview, Complete/Reopen/Skip, Edit, Archive & Away Periods', async ({
    browser,
  }) => {
    const e = await loginDevContext(browser, elena);
    try {
      await e.page.goto('/tasks');
      await expect(e.page.getByRole('heading', { name: /Tasks & Turns/i })).toBeVisible();

      // Create rotating daily task
      await e.page.getByRole('button', { name: /New task/i }).click();
      await e.page
        .getByPlaceholder('e.g. Take out trash & recycling')
        .fill('Evening kitchen sweep');
      await expect(e.page.getByText(/Next 5 turns preview/i)).toBeVisible();
      // Verify all 3 roommate names appear in the preview
      const sheet = e.page.getByRole('dialog');
      await expect(sheet.getByText(elena.displayName).first()).toBeVisible();
      await expect(sheet.getByText(marcus.displayName).first()).toBeVisible();
      await expect(sheet.getByText(priya.displayName).first()).toBeVisible();
      await sheet.getByRole('button', { name: /Create task/i }).click();
      await expect(sheet).toBeHidden();

      // Verify materialized occurrences show up
      await expect(e.page.getByText('Evening kitchen sweep').first()).toBeVisible();

      // Open first occurrence detail sheet -> Complete -> Reopen -> Skip with reason
      await e.page.getByText('Evening kitchen sweep').first().click();
      const occDialog = e.page.getByRole('dialog');
      await expect(occDialog.getByText('Current assignee')).toBeVisible();
      await occDialog.getByRole('button', { name: /Mark complete/i }).click();
      await expect(occDialog.getByRole('button', { name: /Reopen occurrence/i })).toBeVisible();
      await occDialog.getByRole('button', { name: /Reopen occurrence/i }).click();
      await expect(occDialog.getByRole('button', { name: /Mark complete/i })).toBeVisible();
      await occDialog
        .getByPlaceholder(/Optional reason for skipping/i)
        .fill('Deep cleaned yesterday');
      await occDialog.getByRole('button', { name: /Skip this turn/i }).click();
      await expect(occDialog.getByText('SKIPPED')).toBeVisible();
      await occDialog.getByRole('button', { name: 'Close dialog' }).click();

      // Create a FIXED task -> Edit -> Archive
      await e.page.getByRole('button', { name: /New task/i }).click();
      const createDlg = e.page.getByRole('dialog');
      await createDlg
        .getByPlaceholder('e.g. Take out trash & recycling')
        .fill('Water indoor plants');
      await createDlg.getByRole('button', { name: 'Always one member' }).click();
      await createDlg.getByRole('button', { name: /Create task/i }).click();
      await expect(createDlg).toBeHidden();

      await e.page.getByRole('button', { name: /^Routines$/ }).click();
      await expect(e.page.getByRole('heading', { name: 'Water indoor plants' })).toBeVisible();
      const plantCard = e.page.locator('article', { hasText: 'Water indoor plants' });
      await plantCard.getByRole('button', { name: /^Edit$/ }).click();
      const editDlg = e.page.getByRole('dialog');
      await editDlg.locator('input[required]').first().fill('Water balcony plants');
      await editDlg.getByRole('button', { name: /Save changes/i }).click();
      await expect(editDlg).toBeHidden();
      await expect(e.page.getByRole('heading', { name: 'Water balcony plants' })).toBeVisible();

      const updatedCard = e.page.locator('article', { hasText: 'Water balcony plants' });
      await updatedCard.getByRole('button', { name: /Archive/i }).click();
      await expect(updatedCard.getByText('Archived')).toBeVisible();

      // Away period create & delete
      await e.page.getByRole('button', { name: /^Away$/ }).click();
      await e.page
        .getByRole('button', { name: /Add away period/i })
        .first()
        .click();
      const awayDlg = e.page.getByRole('dialog');
      await awayDlg.getByPlaceholder('e.g. Conference travel').fill('Weekend trip');
      await awayDlg.getByRole('button', { name: /Save away period/i }).click();
      await expect(awayDlg).toBeHidden();
      await expect(e.page.getByText('Weekend trip')).toBeVisible();
      await e.page.getByRole('button', { name: 'Remove away period' }).click();
      await expect(e.page.getByText('Weekend trip')).toBeHidden();

      expect(e.errors).toEqual([]);
    } finally {
      await e.context.close();
    }
  });

  test('2.3 Swaps & Covers: Request, Cancel, Trade Turns, Accept & Decline across Roommates', async ({
    browser,
  }) => {
    const e = await loginDevContext(browser, elena);
    const m = await loginDevContext(browser, marcus);
    try {
      // Elena creates a future daily dinner rotation starting tomorrow
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      await e.page.goto('/tasks');
      await e.page.getByRole('button', { name: /New task/i }).click();
      const dlg = e.page.getByRole('dialog');
      await dlg.getByPlaceholder('e.g. Take out trash & recycling').fill('Cook loft dinner');
      await dlg.locator('input[type="date"]').fill(tomorrow);
      await dlg.getByRole('button', { name: /Create task/i }).click();
      await expect(dlg).toBeHidden();

      // Filter to Assigned to me and open Elena's first future Cook loft dinner turn
      await e.page.getByRole('button', { name: 'Assigned to me' }).click();
      await e.page.getByText('Cook loft dinner').first().click();
      await e.page.getByRole('button', { name: /Request swap or cover/i }).click();

      // First test COVER + Cancel
      const swapDlg1 = e.page.getByRole('dialog');
      await swapDlg1.getByRole('button', { name: 'Ask to cover' }).click();
      await swapDlg1.getByPlaceholder(/Working late Thursday/i).fill('Cancelable test cover');
      await swapDlg1.getByRole('button', { name: /Send cover request/i }).click();
      await expect(swapDlg1).toBeHidden();

      await e.page.getByRole('button', { name: /^Swaps/ }).click();
      const coverCard = e.page.locator('article', { hasText: 'Cancelable test cover' });
      await expect(coverCard).toBeVisible();
      await coverCard.getByRole('button', { name: /Cancel request/i }).click();
      await expect(coverCard.getByText('CANCELED')).toBeVisible();

      // Now request a real SWAP with Marcus's future turn
      await e.page.getByRole('button', { name: /^Schedule$/ }).click();
      await e.page.getByRole('button', { name: 'Assigned to me' }).click();
      await e.page.getByText('Cook loft dinner').first().click();
      await e.page.getByRole('button', { name: /Request swap or cover/i }).click();
      const swapDlg2 = e.page.getByRole('dialog');
      const select = swapDlg2.locator('select');
      const marcusOption = await select
        .locator('option', { hasText: marcus.displayName })
        .first()
        .getAttribute('value');
      expect(marcusOption).toBeTruthy();
      await select.selectOption(marcusOption);
      await swapDlg2.getByPlaceholder(/Working late Thursday/i).fill('Trade dinner nights?');
      await swapDlg2.getByRole('button', { name: /Send swap request/i }).click();
      await expect(swapDlg2).toBeHidden();

      // Marcus logs into Home, sees the incoming swap request, and accepts it inline!
      await m.page.goto('/');
      await expect(m.page.getByText(/Trade dinner nights\?/i)).toBeVisible();
      await m.page.getByRole('button', { name: /^Accept$/ }).click();
      await expect(m.page.getByText('No pending requests')).toBeVisible();

      // Verify Swapped pill appears in Marcus's schedule
      await m.page.goto('/tasks');
      await expect(m.page.getByText('Swapped').first()).toBeVisible();

      expect(e.errors).toEqual([]);
      expect(m.errors).toEqual([]);
    } finally {
      await e.context.close();
      await m.context.close();
    }
  });

  test('2.4 Expenses (All 4 Split Modes, Validation, Edit, Void) & Settlements (Partial, Void, Full)', async ({
    browser,
  }) => {
    const e = await loginDevContext(browser, elena);
    try {
      await e.page.goto('/expenses');

      // 1. EQUAL split: $90.00 Groceries paid by Elena -> $30 each
      await e.page.getByRole('button', { name: /Add expense/i }).click();
      let dlg = e.page.getByRole('dialog');
      await dlg.getByPlaceholder('0.00').fill('90.00');
      await dlg.getByPlaceholder(/Trader Joe/i).fill('Costco Groceries');
      await expect(dlg.getByText('$30.00').first()).toBeVisible();
      await dlg.getByRole('button', { name: /Save expense/i }).click();
      await expect(dlg).toBeHidden();

      // 2. EXACT split with mismatch validation then fix: $60.00 Supplies
      await e.page.getByRole('button', { name: /Add expense/i }).click();
      dlg = e.page.getByRole('dialog');
      await dlg.getByPlaceholder('0.00').fill('60.00');
      await dlg.getByPlaceholder(/Trader Joe/i).fill('Cleaning Supplies');
      await dlg.getByRole('button', { name: 'Supplies' }).click();
      await dlg.getByRole('button', { name: 'Exact' }).click();
      const exactInputs = dlg.locator('input[placeholder="0.00"]').nth(1);
      await exactInputs.fill('10.00');
      await expect(dlg.getByText(/remaining to allocate/i)).toBeVisible();
      await expect(dlg.getByRole('button', { name: /Save expense/i })).toBeDisabled();
      await exactInputs.fill('20.00');
      await expect(dlg.getByRole('button', { name: /Save expense/i })).toBeEnabled();
      await dlg.getByRole('button', { name: /Save expense/i }).click();
      await expect(dlg).toBeHidden();

      // 3. PERCENTAGE split: $100.00 Internet (50 / 30 / 20)
      await e.page.getByRole('button', { name: /Add expense/i }).click();
      dlg = e.page.getByRole('dialog');
      await dlg.getByPlaceholder('0.00').fill('100.00');
      await dlg.getByPlaceholder(/Trader Joe/i).fill('Fiber Internet');
      await dlg.getByRole('button', { name: 'Internet' }).click();
      await dlg.getByRole('button', { name: '%' }).click();
      const pctInputs = dlg.locator('input[placeholder="0"]');
      await pctInputs.nth(0).fill('50');
      await pctInputs.nth(1).fill('30');
      await pctInputs.nth(2).fill('20');
      await expect(dlg.getByText('$50.00')).toBeVisible();
      await expect(dlg.getByText('$30.00')).toBeVisible();
      await expect(dlg.getByText('$20.00')).toBeVisible();
      await dlg.getByRole('button', { name: /Save expense/i }).click();
      await expect(dlg).toBeHidden();

      // 4. SHARES split: $80.00 Dining (1 / 2 / 1 -> $20 / $40 / $20), then Edit & Void
      await e.page.getByRole('button', { name: /Add expense/i }).click();
      dlg = e.page.getByRole('dialog');
      await dlg.getByPlaceholder('0.00').fill('80.00');
      await dlg.getByPlaceholder(/Trader Joe/i).fill('Friday Pizza');
      await dlg.getByRole('button', { name: 'Dining' }).click();
      await dlg.getByRole('button', { name: 'Shares' }).click();
      const shareInputs = dlg.locator('input[placeholder="1"]');
      await shareInputs.nth(0).fill('1');
      await shareInputs.nth(1).fill('2');
      await shareInputs.nth(2).fill('1');
      await expect(dlg.getByText('$40.00')).toBeVisible();
      await dlg.getByRole('button', { name: /Save expense/i }).click();
      await expect(dlg).toBeHidden();

      // Category filter check
      await e.page.getByRole('button', { name: 'Groceries', exact: true }).click();
      await expect(e.page.locator('main').getByText('Costco Groceries')).toBeVisible();
      await expect(e.page.locator('main').getByText('Fiber Internet')).toBeHidden();
      await e.page.getByRole('button', { name: 'All', exact: true }).click();

      // Edit Friday Pizza -> $84.00 then Void it
      await e.page.getByRole('button', { name: /Friday Pizza/i }).click();
      await e.page
        .getByRole('dialog')
        .getByRole('button', { name: /^Edit$/ })
        .click();
      dlg = e.page.getByRole('dialog');
      await dlg.getByPlaceholder('0.00').fill('84.00');
      await dlg.getByRole('button', { name: /Update expense/i }).click();
      await expect(dlg).toBeHidden();
      await expect(e.page.getByText('$84.00')).toBeVisible();

      await e.page.getByRole('button', { name: /Friday Pizza/i }).click();
      await e.page
        .getByRole('dialog')
        .getByRole('button', { name: /Void expense/i })
        .click();
      await expect(e.page.getByRole('dialog')).toBeHidden();
      await expect(e.page.locator('main').getByText('Friday Pizza')).toBeHidden();
      await e.page.getByLabel('Show voided').check();
      await expect(e.page.locator('main').getByText('Friday Pizza')).toBeVisible();
      await expect(e.page.locator('main').getByText('Voided').first()).toBeVisible();

      // Balances & Partial Settlement -> Void Settlement -> Full Settlement to $0.00!
      await e.page.getByRole('button', { name: /^Balances$/i }).click();
      await expect(e.page.getByText('Recommended transfers')).toBeVisible();

      // Record partial $10.00 settlement on first suggestion
      await e.page
        .getByRole('button', { name: /^Settle$/ })
        .first()
        .click();
      dlg = e.page.getByRole('dialog');
      await dlg.locator('input[inputmode="decimal"]').fill('10.00');
      await dlg.getByPlaceholder(/Sent via bank transfer/i).fill('Partial check');
      await dlg.getByRole('button', { name: /Confirm settlement/i }).click();
      await expect(dlg).toBeHidden();

      // Verify settlement appears in Settlements tab and void it
      await e.page.getByRole('button', { name: /^Settlements$/ }).click();
      await expect(e.page.getByText(/Partial check/)).toBeVisible();
      await e.page
        .getByRole('button', { name: /^Void$/ })
        .first()
        .click();
      await expect(e.page.getByText('Voided').first()).toBeVisible();

      // Settle all remaining suggestions in full
      await e.page.getByRole('button', { name: /^Balances$/i }).click();
      for (let i = 0; i < 4; i++) {
        const settleButtons = e.page.getByRole('button', { name: /^Settle$/ });
        if ((await settleButtons.count()) === 0) break;
        await settleButtons.first().click();
        const settleDlg = e.page.getByRole('dialog');
        await settleDlg.getByRole('button', { name: /Confirm settlement/i }).click();
        await expect(settleDlg).toBeHidden();
      }
      await expect(e.page.getByText('Everyone is settled up')).toBeVisible();
      await expect(e.page.getByText('All settled up')).toBeVisible();

      expect(e.errors).toEqual([]);
    } finally {
      await e.context.close();
    }
  });

  test('2.5 Insights Reconciliation, Accessible Value Table & Insufficient-Sample Guardrail', async ({
    browser,
  }) => {
    const e = await loginDevContext(browser, elena);
    try {
      await e.page.goto('/insights');
      // Active total should be $90 + $60 + $100 = $250.00 (voided $84 Friday Pizza excluded!)
      await expect(e.page.getByText('$250.00').first()).toBeVisible();
      // Low sample guardrail (< 10 completions)
      await expect(e.page.getByText('Low sample')).toBeVisible();
      // ALL_SETTLED deterministic insight visible
      await expect(e.page.getByText('All balances settled')).toBeVisible();

      // Toggle accessible values table on trend chart
      await e.page.getByRole('button', { name: 'View values' }).click();
      await expect(e.page.locator('table')).toBeVisible();
      await e.page.getByRole('button', { name: 'View chart' }).click();

      // Spending & Responsibilities sub-tabs
      await e.page.getByRole('button', { name: /^Spending$/ }).click();
      await expect(e.page.getByText('Fiber Internet')).toBeVisible();
      await expect(e.page.getByText('Friday Pizza')).toBeHidden();

      await e.page.getByRole('button', { name: /^Tasks$/ }).click();
      await expect(e.page.getByText('Insufficient data for score')).toBeVisible();

      expect(e.errors).toEqual([]);
    } finally {
      await e.context.close();
    }
  });

  test('2.6 Household Settings, Profile, Theme, Alerts, Activity, Ownership Transfer & Member Removal', async ({
    browser,
  }) => {
    const e = await loginDevContext(browser, elena);
    const m = await loginDevContext(browser, marcus);
    try {
      // Non-owner Marcus sees disabled household settings and no Invite button
      await m.page.goto('/household');
      await expect(m.page.getByRole('button', { name: /^Invite$/ })).toBeHidden();
      await m.page.getByRole('button', { name: /^Settings$/ }).click();
      await expect(m.page.getByText('Only the household owner can edit settings')).toBeVisible();

      // Owner Elena edits household name, profile display name, and theme
      await e.page.goto('/household?tab=settings');
      const hhInput = e.page.locator('form').first().locator('input[required]');
      await hhInput.fill(`${householdName} Prime`);
      await e.page.getByRole('button', { name: /Save household settings/i }).click();
      await expect(e.page.getByRole('heading', { name: `${householdName} Prime` })).toBeVisible();

      const profileForm = e.page.locator('form').nth(1);
      await profileForm.locator('input[required]').fill('Elena V.');
      await profileForm.getByRole('button', { name: /^Save$/ }).click();
      await expect(e.page.getByText('Elena V.').first()).toBeVisible();

      // Theme switcher updates document data-theme
      await e.page.getByRole('button', { name: /^Dark$/ }).click();
      expect(await e.page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(
        'dark',
      );
      await e.page.getByRole('button', { name: /^Light$/ }).click();
      expect(await e.page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(
        'light',
      );
      await e.page.getByRole('button', { name: /^System$/ }).click();

      // Notification preferences persist across reload
      await e.page.getByRole('button', { name: /^Alerts$/ }).click();
      const taskSwitch = e.page.getByRole('switch').nth(1);
      await expect(taskSwitch).toHaveAttribute('aria-checked', 'true');
      await taskSwitch.click();
      await expect(taskSwitch).toHaveAttribute('aria-checked', 'false');
      await e.page.reload();
      await e.page.getByRole('button', { name: /^Alerts$/ }).click();
      await expect(e.page.getByRole('switch').nth(1)).toHaveAttribute('aria-checked', 'false');

      // Activity feed shows audited trail
      await e.page.getByRole('button', { name: /^Activity$/ }).click();
      await expect(e.page.getByText(/Recorded a settlement/i).first()).toBeVisible();

      // Ownership transfer Elena -> Marcus
      await e.page.getByRole('button', { name: /^Members$/ }).click();
      e.page.once('dialog', (d) => void d.accept());
      const marcusRow = e.page.locator('section > div', { hasText: marcus.displayName });
      await marcusRow.getByRole('button', { name: /Make owner/i }).click();
      await expect(e.page.getByRole('button', { name: /^Invite$/ })).toBeHidden();

      // New owner Marcus removes Priya
      await m.page.goto('/household');
      await expect(m.page.getByRole('button', { name: /^Invite$/ })).toBeVisible();
      m.page.once('dialog', (d) => void d.accept());
      await m.page.getByRole('button', { name: `Remove ${priya.displayName}` }).click();
      await expect(m.page.locator('main').getByText(priya.displayName)).toBeHidden();

      // Profile & Avatar Studio (/profile): preset avatar, persistence across reload, remove avatar
      await e.page.goto('/profile');
      await expect(e.page.getByRole('heading', { name: /^Profile$/ })).toBeVisible();
      await e.page.getByRole('button', { name: /Apply Forest preset avatar/i }).click();
      await expect(e.page.locator('main img[alt="Elena V."]').first()).toBeVisible();
      await e.page.reload();
      await expect(e.page.locator('main img[alt="Elena V."]').first()).toBeVisible();
      await e.page.getByRole('button', { name: /^Remove$/ }).click();
      await expect(e.page.locator('main img[alt="Elena V."]')).toHaveCount(0);

      // Sign out works cleanly
      await e.page.goto('/household?tab=settings');
      await e.page.getByRole('button', { name: /Sign out/i }).click();
      await e.page.waitForURL(/\/login/);

      expect(e.errors).toEqual([]);
      expect(m.errors).toEqual([]);
    } finally {
      await e.context.close();
      await m.context.close();
    }
  });
});
