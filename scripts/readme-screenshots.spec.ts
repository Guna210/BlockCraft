import type { Page } from '@playwright/test';
import { test, expect } from '../tests/harness/fixture';
import { waitForStreamingIdle } from '../tests/e2e/helpers/flight';

const path = (name: string) => `docs/readme/${name}.png`;

async function world(page: Page, seed: string, type: 'default' | 'flat' = 'default') {
  await page.evaluate(
    async ({ seed, type }) => {
      const api = window.__blockcraft!;
      api.setRenderDistance!(3);
      await api.createWorld!({ seed, type, mode: 'creative', spawning: false });
      api.pause!();
      api.setTimeOfDay!(6000);
      api.setWeather!('clear');
      api.setSetting!('guiScale', 1);
    },
    { seed, type },
  );
}

async function shoot(page: Page, name: string) {
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  });
  await page.screenshot({ path: path(name) });
}

test('menu and banner', async ({ page }) => {
  // Pin during play so this works even if the first panorama has already started.
  const quit = await page.evaluate(async () => {
    const api = window.__blockcraft!;
    await api.createWorld!({ name: 'Gallery', seed: 'gallery', mode: 'creative', type: 'flat' });
    api.setPanoramaSeed!('vales');
    api.openScreen!('pause');
    return api.getScreen!().saveQuitButton!;
  });
  await page.mouse.click(quit.x + quit.w / 2, quit.y + quit.h / 2);
  await expect(page.getByRole('button', { name: 'Singleplayer' })).toBeVisible({ timeout: 60_000 });
  await expect
    .poll(() => page.evaluate(() => window.__blockcraft!.getMenuState!().meshedColumns), {
      timeout: 180_000,
    })
    .toBeGreaterThan(60);
  await waitForStreamingIdle(page, 180_000);
  const pinned = await page.evaluate(() => {
    const api = window.__blockcraft!;
    api.setPanoramaSeed!(null);
    return api.getMenuState!().panoramaSeed;
  });
  expect(pinned).toBe('vales');
  await shoot(page, 'menu');
  // Crop the code-drawn logo without the animated, randomly chosen splash.
  await page.screenshot({
    path: path('banner'),
    clip: { x: 0, y: 0, width: 1280, height: 258 },
    style: '#main-menu-splash { visibility: hidden }',
  });
});

test('Current circuit and crafting', async ({ page }) => {
  await world(page, 'workshop', 'flat');
  const lamp = await page.evaluate(async () => {
    const api = window.__blockcraft!;
    api.setTimeOfDay!(13200);
    api.setSetting!('bloom', true);
    api.teleport!(0, 68, 5.2, -1.12, -0.65);
    await api.waitForTerrain!(2);
    api.fill!(-3, 64, -2, 7, 64, 3, 'oak_planks');
    api.fill!(-2, 64, -1, 6, 64, 2, 'stone');
    api.setBlock!(-1, 65, 0, 'lever', { face: 'floor', powered: 'true' });
    for (let x = 0; x <= 4; x++) api.setBlock!(x, 65, 0, 'copper_trace');
    api.setBlock!(2, 65, 0, 'relay', { facing: 'east' });
    api.setBlock!(5, 65, 0, 'lamp');
    await api.tick!(4);
    await api.waitForTerrain!(2);
    return api.getBlock!(5, 65, 0);
  });
  expect(lamp.state.lit).toBe('true');
  await shoot(page, 'current');
  const book = await page.evaluate(() => {
    const api = window.__blockcraft!;
    api.setTimeOfDay!(6000);
    api.setSetting!('guiScale', 'auto');
    for (const id of [
      'oak_log',
      'cobblestone',
      'oak_planks',
      'glass',
      'torch',
      'copper_ingot',
      'bread',
      'apple',
      'coal',
      'stick',
      'iron_ingot',
      'workbench',
      'kiln',
      'chest',
      'lamp',
      'copper_trace',
      'lever',
      'relay',
    ])
      api.giveItem!(id, 8);
    api.openScreen!('crafting');
    return api.getScreen!().recipeBookButton!;
  });
  await page.mouse.click(book.x + book.w / 2, book.y + book.h / 2);
  const search = await page.evaluate(() => window.__blockcraft!.getScreen!().searchField!);
  await page.mouse.click(search.x + search.w / 2, search.y + search.h / 2);
  await page.keyboard.type('pickaxe');
  const row = await page.evaluate(() =>
    window.__blockcraft!.getScreen!().recipeIds.indexOf('iron_pickaxe'),
  );
  expect(row).toBeGreaterThanOrEqual(0);
  await page.evaluate((row) => window.__blockcraft!.uiClickSlot!(51 + row, 'left'), row);
  await page.mouse.move(0, 0);
  await shoot(page, 'crafting');
});

test('Hollowdeep', async ({ page }) => {
  await world(page, 'blockcraft-m20c', 'flat');
  await page.evaluate(async () => {
    const api = window.__blockcraft!;
    await api.travelTo!('hollowdeep', 0.5, 100, 0.5);
    await api.waitForTravel!();
    await api.tick!(30);
    api.setSetting!('brightness', 1.4);
    api.setSetting!('bloom', true);
    api.teleport!(-14.5, 120, 19.5);
    await api.waitForTerrain!(3);
    for (let y = 150; y > 41; y--) {
      if (['duskrock', 'veilroot'].includes(api.getBlock!(-15, y, 19).id)) {
        api.teleport!(-14.5, y + 4, 19.5, 0.6, -0.12);
        return;
      }
    }
    throw new Error('No forest floor');
  });
  await shoot(page, 'hollowdeep');
});

test('cave', async ({ page }) => {
  await world(page, 'blockcraft-test-seed-42');
  await page.evaluate(async () => {
    const api = window.__blockcraft!;
    api.setSetting!('bloom', true);
    api.setSetting!('brightness', 1.35);
    api.setTimeOfDay!(18000);
    api.teleport!(-68, 16.7, -222.5, 1.09, -0.44);
    await api.waitForTerrain!(2);
    // Cut back the ledge to expose the seed's Lumite vein to the camera.
    api.fill!(-67, 16, -221, -65, 17, -217, 'air');
    api.fill!(-67, 18, -221, -66, 19, -217, 'air');
    if (api.getBlock!(-64, 16, -219).id !== 'lumite_ore')
      throw new Error('No Lumite Ore at the cave wall');
    await api.waitForTerrain!(2);
  });
  await shoot(page, 'cave');
});

test('Wayfarer Hamlet', async ({ page }) => {
  await world(page, 'm19b-wayfarer-hamlet');
  await page.evaluate(async () => {
    const api = window.__blockcraft!;
    const [x, y, z] = api.locate!('structure', 'wayfarer_hamlet', [0, 64, 0])!;
    api.setRenderDistance!(6);
    api.teleport!(x + 48, y + 39, z + 22, -2.96, -0.77);
    await api.waitForTerrain!(5);
  });
  await waitForStreamingIdle(page, 240_000);
  await shoot(page, 'hamlet');
});

test('vista and sunset', async ({ page }) => {
  await world(page, 'blockcraft-test-seed-42');
  await page.evaluate(async () => {
    const api = window.__blockcraft!;
    api.setClouds!('off');
    api.setSetting!('lod', true);
    api.setRenderDistance!(24);
    const [x, , z] = api.getPlayer!().pos;
    // Face the sky during the upload so software rendering needn't redraw all the terrain.
    api.teleport!(x, 144, z, 1.5, Math.PI / 2);
    await api.waitForTerrain!(12);
  });
  await expect
    .poll(() => page.evaluate(() => window.__blockcraft!.getLodStats!().coverageRadius), {
      timeout: 180_000,
    })
    .toBe(24);
  await page.evaluate(() => {
    const api = window.__blockcraft!;
    api.setClouds!('fast');
    const [x, , z] = api.getPlayer!().pos;
    api.teleport!(x, 178, z, 0.64, -0.46);
  });
  await shoot(page, 'vista');
  await page.evaluate(() => {
    const api = window.__blockcraft!;
    api.setSetting!('bloom', true);
    api.setSetting!('godRays', true);
    api.setTimeOfDay!(11500);
    const [x, , z] = api.getPlayer!().pos;
    api.teleport!(x, 144, z, 2.86, -0.12);
  });
  await shoot(page, 'sunset');
  expect(await page.evaluate(() => window.__blockcraft!.getPostFx!().passes)).toEqual([
    'bloom',
    'godRays',
  ]);
});
