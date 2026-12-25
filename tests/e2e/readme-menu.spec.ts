import { test, expect } from '../harness/fixture';
import pkg from '../../package.json' with { type: 'json' };

test('the versioned menu streams a fresh panorama after Save & Quit', async ({
  page,
  getRenderStats,
}) => {
  test.setTimeout(300_000);
  const state = () => page.evaluate(() => window.__blockcraft!.getMenuState!());
  async function streamed(start: number) {
    await expect.poll(async () => (await state()).panoramaStarts, { timeout: 30_000 }).toBe(start);
    await expect
      .poll(async () => (await state()).meshedColumns, { timeout: 120_000 })
      .toBeGreaterThan(40);
    const menu = await state();
    expect(menu.menuVisible && menu.panorama).toBe(true);
    expect(menu.versionLabel).toBe('BLOCKCRAFT V' + pkg.version);
    expect(menu.panoramaCenter).not.toBeNull();
    expect(menu.panoramaSeed).toBeTruthy();
    expect((await getRenderStats()).glErrors).toBe(0);
    return menu.panoramaSeed;
  }
  const first = await streamed(1);
  await page.evaluate(async () => {
    const api = window.__blockcraft!;
    await api.createWorld!({ name: 'Break', seed: 'menu', mode: 'creative', type: 'flat' });
    await api.waitForTerrain!(1);
    api.openScreen!('pause');
  });
  const button = await page.evaluate(() => window.__blockcraft!.getScreen!().saveQuitButton!);
  await page.mouse.click(button.x + button.w / 2, button.y + button.h / 2);
  expect(await streamed(2)).not.toBe(first);
});
