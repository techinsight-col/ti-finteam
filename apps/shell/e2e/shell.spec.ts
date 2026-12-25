import { expect, test, type Page } from '@playwright/test';

const navigationItems = [
  { path: '/dashboard', label: 'Dashboard' },
  { path: '/movimientos', label: 'Movimientos' },
  { path: '/recurrentes', label: 'Recurrentes' },
  { path: '/calendario', label: 'Calendario' },
  { path: '/equipo', label: 'Equipo' },
  { path: '/configuracion', label: 'Configuración' },
] as const;

async function getHorizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test.describe('Navegación', () => {
  test('la raíz redirige a Dashboard', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });

  for (const item of navigationItems) {
    test(`navega a ${item.label} y mantiene visible el botón de agregar movimiento`, async ({
      page,
    }) => {
      await page.goto('/dashboard');
      await page.getByRole('link', { name: item.label, exact: true }).click();

      await expect(page).toHaveURL(new RegExp(`${item.path}$`));
      await expect(
        page.getByRole('heading', { level: 1, name: item.label, exact: true }),
      ).toBeVisible();
      await expect(page.getByTestId('add-movement')).toBeVisible();
      await expect(page.getByRole('link', { name: item.label, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
    });
  }

  test('muestra una página 404 con enlace al inicio', async ({ page }) => {
    await page.goto('/ruta-desconocida');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Página no encontrada' }),
    ).toBeVisible();
    await expect(page.getByTestId('add-movement')).toBeVisible();

    await page.getByRole('link', { name: 'Volver al inicio' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
});

test.describe('Diseño responsivo', () => {
  test('escritorio: navegación lateral a la izquierda y sin scroll horizontal', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/dashboard');

    const nav = page.getByTestId('main-nav');
    await expect(nav).toBeVisible();
    const navBox = await nav.boundingBox();
    expect(navBox).not.toBeNull();
    if (!navBox) return;

    expect(navBox.x).toBeLessThanOrEqual(1);
    expect(navBox.y).toBeLessThanOrEqual(80);
    expect(navBox.width).toBeLessThan(320);
    expect(navBox.height).toBeGreaterThanOrEqual(650);

    const firstLink = await page
      .getByRole('link', { name: 'Dashboard', exact: true })
      .boundingBox();
    const lastLink = await page
      .getByRole('link', { name: 'Configuración', exact: true })
      .boundingBox();
    expect(firstLink).not.toBeNull();
    expect(lastLink).not.toBeNull();
    if (!firstLink || !lastLink) return;

    expect(lastLink.y).toBeGreaterThan(firstLink.y);
    expect(Math.abs(lastLink.x - firstLink.x)).toBeLessThan(4);
    expect(await getHorizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('móvil portrait: navegación inferior y sin scroll horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/movimientos');

    const nav = page.getByTestId('main-nav');
    await expect(nav).toBeVisible();
    const navBox = await nav.boundingBox();
    expect(navBox).not.toBeNull();
    if (!navBox) return;

    expect(navBox.x).toBeLessThanOrEqual(1);
    expect(navBox.width).toBeGreaterThanOrEqual(388);
    expect(Math.abs(navBox.y + navBox.height - 844)).toBeLessThanOrEqual(2);
    expect(await getHorizontalOverflow(page)).toBeLessThanOrEqual(0);
    await expect(page.getByTestId('add-movement')).toBeVisible();
  });

  test('móvil landscape: navegación inferior y sin scroll horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/calendario');

    const nav = page.getByTestId('main-nav');
    await expect(nav).toBeVisible();
    const navBox = await nav.boundingBox();
    expect(navBox).not.toBeNull();
    if (!navBox) return;

    expect(navBox.y).toBeGreaterThan(300);
    expect(Math.abs(navBox.y + navBox.height - 390)).toBeLessThanOrEqual(2);
    expect(await getHorizontalOverflow(page)).toBeLessThanOrEqual(0);
    await expect(page.getByTestId('add-movement')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Calendario', exact: true }),
    ).toBeVisible();
  });
});
