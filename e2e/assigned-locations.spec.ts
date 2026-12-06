import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const apiUrl = `http://127.0.0.1:${Number(process.env.STOCKSYNC_E2E_API_PORT ?? 5404)}/api/v1`;
const north = 'loc-north';
const central = 'loc-central';
const skuId = 'sku-coffee';
const northName = 'Northline Store';

async function signInWriter(request: APIRequestContext, origin: string) {
  const login = await request.post(`${apiUrl}/auth/login`, {
    headers: { Origin: origin },
    data: { email: 'manager@stocksync.test', password: 'stock-demo-only' },
  });
  expect(login.status()).toBe(200);
  const { csrfToken }: { csrfToken: string } = await login.json();
  return async (path: string, data: Record<string, string | number>) => {
    const response = await request.post(`${apiUrl}/${path}`, {
      headers: { Origin: origin, 'X-CSRF-Token': csrfToken, 'Idempotency-Key': randomUUID() },
      data,
    });
    expect(response.status(), path).toBe(201);
  };
}

function observeInventoryEvents(page: Page) {
  const live: { locations: string[]; upgraded: boolean } = { locations: [], upgraded: false };
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== '/socket.io/') return;
    socket.on('framesent', ({ payload }) => {
      // Engine.IO switches from polling to WebSocket after the client sends the upgrade packet.
      if (payload === '5') live.upgraded = true;
    });
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string' || !payload.startsWith('42[')) return;
      const [event, update]: [string, { locationId: string }] = JSON.parse(payload.slice(2));
      if (event === 'inventory.updated') live.locations.push(update.locationId);
    });
  });
  return live;
}

async function checkOperationPickers(page: Page, trigger: string) {
  await page.getByRole('button', { name: trigger, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('combobox', { name: 'Location', exact: true }).locator('option')).toHaveText([
    northName,
  ]);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
}

test('the North manager sees only granted locations in the workspace and live updates', async ({
  page,
  request,
  baseURL,
}) => {
  if (!baseURL) throw new Error('The StockSync browser fixture requires a loopback origin');
  const writeStock = await signInWriter(request, baseURL);
  await writeStock('reservations', { locationId: north, skuId, quantity: 1, note: 'North reservation' });
  await writeStock('reservations', { locationId: central, skuId, quantity: 1, note: 'Central reservation' });
  await writeStock('transfers', { fromLocationId: central, toLocationId: 'loc-harbor', skuId, quantity: 1 });
  await writeStock('receipts', { locationId: north, skuId, quantity: 1, note: 'North receipt' });

  const live = observeInventoryEvents(page);
  await page.goto('/');
  const mode = process.env.VITE_IS_MOCK === 'false' ? 'live' : 'mock';
  await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
  await page.getByLabel('Email', { exact: true }).fill('manager.north@stocksync.test');
  await page.getByLabel('Password', { exact: true }).fill('stock-demo-only');
  const overviewResponse = page.waitForResponse(`${apiUrl}/overview?locationId=${north}`);
  await page.getByRole('button', { name: 'Open workspace' }).click();

  const navigation = page.getByRole('navigation', { name: 'Main navigation' });
  const main = page.getByRole('main');
  await test.step('Overview and every location picker are scoped to North', async () => {
    await expect(page.getByText('Riley Chen', { exact: true })).toBeVisible();
    const response = await overviewResponse;
    expect(response.status()).toBe(200);
    type LocatedRow = { locationId: string };
    const { lowStock, activity }: { lowStock: LocatedRow[]; activity: LocatedRow[] } = await response.json();
    expect(lowStock.length).toBeGreaterThan(0);
    expect(activity.length).toBeGreaterThan(0);
    expect(new Set([...lowStock, ...activity].map((row) => row.locationId))).toEqual(new Set([north]));
    await expect(page.getByRole('combobox', { name: 'Select location' }).locator('option')).toHaveText([northName]);
    await checkOperationPickers(page, 'Receive stock');
    await navigation.getByRole('button', { name: 'Inventory', exact: true }).click();
    await expect(main.getByRole('cell', { name: `NTH-02 · ${northName}`, exact: true })).toHaveCount(6);
    for (const action of ['Count', 'Adjust', 'Reserve']) {
      await checkOperationPickers(page, `${action} House Blend Coffee at ${northName}`);
    }
    await navigation.getByRole('button', { name: 'Transfers', exact: true }).click();
    await expect(main.getByText('No transfers yet')).toBeVisible();
    await page.getByRole('button', { name: 'New transfer' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('From location').locator('option')).toHaveText([northName]);
    await expect(dialog.getByLabel('To location').locator('option')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Create transfer' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  });

  await test.step('Stock lists and the live connection reveal only North data', async () => {
    await navigation.getByRole('button', { name: 'Reservations', exact: true }).click();
    const reservationRows = main.getByRole('row');
    await expect(reservationRows).toHaveCount(2);
    await expect(reservationRows.filter({ hasText: 'North reservation' })).toContainText(northName);
    await navigation.getByRole('button', { name: 'Stock ledger', exact: true }).click();
    await expect(main.getByRole('cell', { name: northName, exact: true })).toHaveCount(7);
    await expect(main.getByRole('row')).toHaveCount(8);
    await expect(main.getByRole('row').filter({ hasText: 'North receipt' })).toContainText(northName);
    await navigation.getByRole('button', { name: 'Inventory', exact: true }).click();
    const coffee = main.getByRole('row').filter({ hasText: 'BEV-1042' });
    await expect(coffee).toHaveCount(1);
    const onHand = coffee.getByRole('cell', { name: /^\d+ bag$/ });
    const initial = Number((await onHand.innerText()).split(' ')[0]);
    await expect(page.getByRole('status').filter({ hasText: /^Live updates$/ })).toBeVisible();
    await expect.poll(() => live.upgraded).toBe(true);

    // The North update follows the Central write on the same server. It is a positive control for frame delivery.
    await writeStock('receipts', { locationId: central, skuId, quantity: 2 });
    await writeStock('receipts', { locationId: north, skuId, quantity: 3 });
    await expect.poll(() => live.locations).toEqual([north]);
    await expect(onHand).toHaveText(`${initial + 3} bag`);
    await expect(main.getByRole('row')).toHaveCount(7);
  });

  await test.step('A direct request to another location shows the not-found state', async () => {
    const inventoryUrl = `${apiUrl}/inventory?locationId=`;
    await page.route(`${inventoryUrl}${north}`, (route) => route.continue({ url: `${inventoryUrl}${central}` }));
    const rejected = page.waitForResponse(
      (response) => response.url().startsWith(inventoryUrl) && response.status() === 404,
    );
    await page.getByRole('button', { name: 'Refresh current view' }).click();
    expect(await (await rejected).json()).toMatchObject({ code: 'LOCATION_NOT_FOUND' });
    await expect(main.getByRole('alert')).toContainText('That location is not available to you.');
  });
});
