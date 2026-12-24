import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixture';
import { assertNoMissingTexture, assertNotBlank } from '../harness/pixels';

type Position = [number, number, number];
type Rect = { x: number; y: number; w: number; h: number };

const poll = { timeout: 30_000, intervals: [100, 200, 400] };
const seed = 'blockcraft-test-seed-42';
const worldName = 'M23 Survival';
const healthFloor = 12;
const hostileTypes = ['skitterer', 'hollow'];
const threats = [...hostileTypes, 'thornling', 'sporeburst', 'cinderwraith'];
const shank = 'raw_tuftbuck_shank';
const center = ([x, y, z]: Position): Position => [x + 0.5, y + 0.5, z + 0.5];
const offset = ([x, y, z]: Position, dx: number, dy: number, dz: number): Position => [
  x + dx,
  y + dy,
  z + dz,
];

class Survival {
  step = 'setup';

  constructor(readonly page: Page) {}

  async bounded<T>(description: string, work: Promise<T>, timeout = 20_000): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        work,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  'M23 step ' +
                    this.step +
                    ': ' +
                    description +
                    ' did not return within ' +
                    timeout +
                    'ms',
                ),
              ),
            timeout,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  waitFor<T>(description: string, read: () => Promise<T>, options = poll) {
    const message = 'M23 step ' + this.step + ': waiting for ' + description;
    return expect.poll(() => this.bounded(description, read()), { ...options, message });
  }

  player() {
    return this.page.evaluate(() => window.__blockcraft!.getPlayer!());
  }

  async healthReport(checkpoint: string) {
    const report = await this.bounded(
      'health and surroundings at ' + checkpoint,
      this.page.evaluate(() => {
        const api = window.__blockcraft!;
        const { pos, vel, onGround, health, hunger, burning, inFluid, air } = api.getPlayer!();
        const [x, y, z] = pos.map(Math.floor) as Position;
        return {
          health,
          hunger,
          burning,
          inFluid,
          air,
          pos,
          vel,
          onGround,
          blocks: [-1, 0, 1, 2].map((dy) => api.getBlock!(x, y + dy, z).id),
          sky: api.getLight!(x, y + 1, z).sky,
          nearby: api.getEntities!({ radius: 8 }).flatMap((entity) => {
            if (entity.type === 'item' || !('health' in entity)) return [];
            const { id, type, state, health, pos: entityPos } = entity;
            return [
              {
                id,
                type,
                state,
                health,
                pos: entityPos,
              },
            ];
          }),
        };
      }),
    );
    console.log('M23 health step ' + this.step + ' ' + checkpoint, JSON.stringify(report));
  }

  async assertSafeHealth() {
    await this.waitFor(
      'health of at least six hearts',
      async () => (await this.player()).health,
    ).toBeGreaterThanOrEqual(healthFloor);
  }

  async waitForRenderedCircuit() {
    let settledFrame: number | undefined;
    await this.waitFor(
      'circuit remesh, upload and two rendered frames',
      () =>
        this.page
          .evaluate(() => {
            const api = window.__blockcraft!;
            const { lightQueued, lightRunning, meshQueued, meshRunning, uploadsDeferred } =
              api.getStreamingStats!();
            return {
              pending: lightQueued + lightRunning + meshQueued + meshRunning + uploadsDeferred,
              frames: api.getFrameStats!().frames,
            };
          })
          .then(({ pending, frames }) => {
            if (pending !== 0) {
              settledFrame = undefined;
              return false;
            }
            settledFrame ??= frames;
            return frames >= settledFrame + 2;
          }),
      { ...poll, timeout: 120_000 },
    ).toBe(true);
  }

  screen(reason = 'screen snapshot') {
    return this.bounded(
      reason,
      this.page.evaluate(() => window.__blockcraft!.getScreen!()),
    );
  }

  inventory() {
    return this.page.evaluate(() => window.__blockcraft!.getInventory!());
  }

  count(id: string) {
    return this.page.evaluate(
      (item) =>
        window.__blockcraft!.getInventory!().reduce(
          (total, stack) => total + (stack?.id === item ? stack.count : 0),
          0,
        ),
      id,
    );
  }

  block(at: Position) {
    return this.page.evaluate((p) => window.__blockcraft!.getBlock!(...p), at);
  }

  locate(kind: 'biome' | 'ore', id: string, near: Position) {
    return this.page.evaluate(
      ({ kind, id, near }) => window.__blockcraft!.locate!(kind, id, near),
      { kind, id, near },
    );
  }

  teleport(at: Position) {
    return this.page.evaluate((p) => window.__blockcraft!.teleport!(...p), at);
  }

  async ground(at: Position) {
    await this.teleport(at);
    await this.waitFor(
      'ground contact at ' + at.join(', '),
      async () => (await this.player()).onGround,
    ).toBe(true);
  }

  look(at: Position) {
    return this.page.evaluate(([x, y, z]) => {
      const api = window.__blockcraft!;
      const [px, py, pz] = api.getPlayer!().pos;
      api.look!(Math.atan2(z - pz, x - px), Math.atan2(y - py - 1.62, Math.hypot(x - px, z - pz)));
    }, at);
  }

  input(action: string, down: boolean) {
    return this.page.evaluate(({ action, down }) => window.__blockcraft!.input!(action, down), {
      action,
      down,
    });
  }

  target(at: Position, height = 0.5, mining?: string | true) {
    const description = mining
      ? 'mining ' + (mining === true ? 'the targeted block' : mining)
      : 'aiming at a block';
    return this.bounded(
      description + ' at ' + at.join(', '),
      this.page.evaluate(
        async ({ at: [x, y, z], height, mining }) => {
          const api = window.__blockcraft!;
          const cell: Position = [x, y, z];
          const selected = (block?: Position) =>
            block?.[0] === x && block[1] === y && block[2] === z;
          const wait = (predicate: () => boolean, message: string, timeout: number) =>
            new Promise<void>((resolve, reject) => {
              const deadline = performance.now() + timeout;
              const frame = (now: number) => {
                if (predicate()) resolve();
                else if (now >= deadline) reject(new Error(message));
                else requestAnimationFrame(frame);
              };
              requestAnimationFrame(frame);
            });

          const actual = mining ? api.getBlock!(...cell).id : null;
          if (mining) {
            if (mining === true && actual === 'air') return { hit: api.raycast!(), mined: null };
            if (typeof mining === 'string' && actual !== mining)
              throw new Error('Expected ' + mining + ' at ' + cell + ', found ' + actual);
            if (Math.hypot(...api.getPlayer!().vel) >= 0.05)
              await wait(
                () => Math.hypot(...api.getPlayer!().vel) < 0.05,
                'Player did not settle before mining ' + cell,
                30_000,
              );
          }
          const [px, py, pz] = api.getPlayer!().pos;
          const nearest = (p: number, b: number) => Math.max(b + 0.04, Math.min(p, b + 0.96));
          // Try a near face when a neighboring block obscures the center.
          let hit = api.raycast!();
          for (const [tx, ty, tz] of [
            [x + 0.5, y + height, z + 0.5],
            [nearest(px, x), y + height, nearest(pz, z)],
            [nearest(px, x), y + 0.12, nearest(pz, z)],
            [nearest(px, x), y + 0.88, nearest(pz, z)],
          ]) {
            const dx = tx! - px;
            const dy = ty! - py - 1.62;
            const dz = tz! - pz;
            api.look!(Math.atan2(dz, dx), Math.atan2(dy, Math.hypot(dx, dz)));
            hit = api.raycast!();
            if (selected(hit.block)) break;
          }
          if (mining) {
            if (!selected(hit.block))
              throw new Error('Crosshair missed ' + actual + ' at ' + cell + ', hit ' + hit.block);
            api.input!('attack', true);
            try {
              await wait(
                () => api.getBlock!(...cell).id === 'air',
                'Held attack did not break ' + actual + ' at ' + cell,
                60_000,
              );
            } finally {
              api.input!('attack', false);
            }
          }
          return { hit, mined: actual };
        },
        { at, height, mining },
      ),
      mining ? 95_000 : 20_000,
    );
  }

  async aim(at: Position, height = 0.5) {
    const { hit: ray } = await this.target(at, height);
    expect(ray.block, `crosshair target ${at.join(', ')}`).toEqual(at);
    return ray;
  }

  async mine(at: Position, id?: string) {
    return (await this.target(at, 0.5, id ?? true)).mined;
  }

  async descend(tread: Position) {
    await this.bounded(
      'landing on staircase tread ' + tread.join(', '),
      this.page.evaluate(([x, y, z]) => {
        const api = window.__blockcraft!;
        const [px, py, pz] = api.getPlayer!().pos;
        const dx = x + 0.5 - px;
        const dz = z + 0.5 - pz;
        api.look!(Math.atan2(dz, dx), Math.atan2(y - py, Math.hypot(dx, dz)));
        const deadline = performance.now() + 30_000;
        api.input!('forward', true);
        return new Promise<void>((resolve, reject) => {
          const frame = (now: number) => {
            const { pos, onGround } = api.getPlayer!();
            if (
              onGround &&
              Math.floor(pos[0]) === x &&
              Math.floor(pos[2]) === z &&
              Math.abs(pos[1] - y) < 0.1
            ) {
              api.input!('forward', false);
              resolve();
            } else if (now >= deadline) {
              api.input!('forward', false);
              reject(new Error('Did not land on staircase tread ' + [x, y, z]));
            } else requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
      }, tread),
      35_000,
    );
  }

  async click(rect: Rect | null | undefined, button: 'left' | 'right' = 'left') {
    expect(rect).toBeTruthy();
    await this.page.mouse.click(rect!.x + rect!.w / 2, rect!.y + rect!.h / 2, { button });
  }

  async shiftClick(rect: Rect | null | undefined) {
    await this.page.keyboard.down('Shift');
    try {
      await this.click(rect);
    } finally {
      await this.page.keyboard.up('Shift');
    }
  }

  async openInventory() {
    await this.page.keyboard.press('KeyE');
    await this.waitFor('inventory to open', async () => (await this.screen()).name).toBe(
      'inventory',
    );
  }

  async close() {
    await this.bounded('closing the open panel with Escape', this.page.keyboard.press('Escape'));
    await this.waitFor(
      'the open panel to close after Escape',
      async () => (await this.screen()).name,
    ).toBeNull();
  }

  async craft(
    result: string,
    ingredients: Array<string | null>,
    amount: number,
    copies = 1,
    hotbarSpare?: string,
  ) {
    const before = await this.count(result);
    const screen = await this.screen();
    expect(screen.craftingSlots.length).toBe(ingredients.length);
    const inventoryOffset = screen.name === 'crafting' ? 10 : 0;
    for (const id of new Set(ingredients.filter((id): id is string => id !== null))) {
      const stock = await this.inventory();
      const source = stock.findIndex((stack) => stack?.id === id);
      expect(source, `ingredient ${id}`).toBeGreaterThanOrEqual(0);
      const cursor = () => this.page.evaluate(() => window.__blockcraft!.getInventoryCursor!());
      await this.click(screen.slots[source + inventoryOffset]);
      expect(await cursor(), `the visible storage slot picks up ${id}`).toMatchObject({ id });
      const cells = ingredients.flatMap((ingredient, index) => (ingredient === id ? [index] : []));
      if (cells.length === 1 && stock[source]?.count === copies) {
        await this.click(screen.craftingSlots[cells[0]!]);
      } else {
        for (const index of cells)
          for (let copy = 0; copy < copies; copy++)
            await this.click(screen.craftingSlots[index], 'right');
      }
      const rest = await cursor();
      if (rest) {
        await this.click(screen.slots[source + inventoryOffset]);
        expect(await cursor(), 'returning the unused ingredient clears the cursor').toBeNull();
        expect((await this.inventory())[source]).toMatchObject({ ...rest });
      }
    }
    if (result === 'stone_sword' || result === 'bed' || hotbarSpare) {
      // Put the single result in reach while the Workbench is already open.
      const stock = await this.inventory();
      const hotbar = stock.slice(0, 9);
      const empty = hotbar.findIndex((stack) => !stack);
      const spare = hotbar.findIndex((stack) =>
        hotbarSpare ? stack?.id === hotbarSpare : stack?.id === 'dirt' || stack?.id === 'flint',
      );
      const target = empty >= 0 ? empty : spare >= 0 ? spare : 8;
      await this.click(screen.outputSlot);
      await this.click(screen.slots[inventoryOffset + target]);
      if (hotbar[target]) {
        const storage = stock.findIndex((stack, slot) => slot >= 9 && slot < 36 && !stack);
        expect(storage, 'empty storage for the displaced hotbar stack').toBeGreaterThanOrEqual(9);
        await this.click(screen.slots[inventoryOffset + storage]);
      }
      expect((await this.inventory())[target]?.id, result + ' in the hotbar').toBe(result);
    } else {
      await this.shiftClick(screen.outputSlot);
    }
    expect(await this.count(result), `crafted ${result}`).toBe(before + amount);
  }

  async select(id: string) {
    const slots = await this.inventory();
    const source = slots.findIndex((slot) => slot?.id === id);
    expect(source, `hotbar item ${id}`).toBeGreaterThanOrEqual(0);
    let target = source;
    if (source >= 9) {
      target = slots.slice(0, 9).findIndex((slot) => !slot);
      if (target === -1) target = 8;
      await this.openInventory();
      const { slots: rects } = await this.screen();
      await this.click(rects[source]);
      await this.click(rects[target]);
      if (slots[target]) await this.click(rects[source]);
      await this.close();
    }
    await this.page.keyboard.press(String(target + 1));
    await this.waitFor(
      'hotbar selection of ' + id,
      async () => (await this.player()).selectedSlot,
    ).toBe(target);
  }

  async use(at: Position, check: () => Promise<unknown>, expected: unknown, height?: number) {
    await this.aim(at, height);
    await this.input('use', true);
    try {
      await this.waitFor(
        'use on ' + at.join(', ') + ' to yield ' + String(expected),
        check,
      ).toEqual(expected);
    } finally {
      await this.input('use', false);
    }
  }

  async place(id: string, at: Position) {
    await this.select(id);
    const support = offset(at, 0, -1, 0);
    expect((await this.aim(support)).face).toBe('top');
    await this.use(support, async () => (await this.block(at)).id, id);
  }

  async openBlock(at: Position, name: string) {
    await this.use(at, async () => (await this.screen()).name, name);
  }

  async collect(at: Position, id: string, amount: number) {
    if (id === 'wool' || id === shank) {
      let tracked: number | undefined;
      const started = performance.now();
      await this.waitFor('live pickup or loss of ' + id, async () => {
        const result = await this.page.evaluate(
          ({ id, amount, at, tracked }) => {
            const api = window.__blockcraft!;
            const count = api.getInventory!().reduce(
              (n, stack) => n + (stack?.id === id ? stack.count : 0),
              0,
            );
            if (count >= amount) return { done: true };
            const item = api.getEntities!({ type: 'item' }).find(
              (e) =>
                e.item === id &&
                (tracked === undefined
                  ? Math.hypot(...e.pos.map((v, i) => v - at[i]!)) < 10
                  : e.id === tracked),
            );
            if (!item) return { done: tracked !== undefined };
            const [x, y, z] = item.pos.map(Math.floor) as Position;
            const block = (dy: number) => api.getBlock!(x, y + dy, z).id;
            if (y < 0 || ['lava', 'water'].includes(block(0))) return { done: true };
            if (block(1) === 'air' && !['lava', 'water'].includes(block(-1)))
              api.teleport!(...item.pos);
            return { done: false, id: item.id };
          },
          { id, amount, at, tracked },
        );
        tracked = result.id;
        return result.done || performance.now() - started > 15000;
      }).toBe(true);
      return;
    }
    await this.waitFor(
      'pickup of ' + id + ' near ' + at.join(', '),
      () =>
        this.page.evaluate(
          ({ at, id, amount }) => {
            const api = window.__blockcraft!;
            const count = api.getInventory!().reduce(
              (total, stack) => total + (stack?.id === id ? stack.count : 0),
              0,
            );
            if (count >= amount) return count;
            const items = api.getEntities!({ type: 'item' }).filter(
              (e) =>
                e.item === id &&
                Math.hypot(e.pos[0] - at[0] - 0.5, e.pos[1] - at[1] - 0.5, e.pos[2] - at[2] - 0.5) <
                  8,
            );
            const player = api.getPlayer!();
            for (const item of items) {
              const [x, y, z] = item.pos.map(Math.floor) as Position;
              for (let floor = y; floor >= y - 3; floor--) {
                const block = (dy: number) => api.getBlock!(x, floor + dy, z).id;
                if (
                  block(0) !== 'air' ||
                  block(1) !== 'air' ||
                  ['air', 'water', 'lava'].includes(block(-1))
                )
                  continue;
                const candidate: Position = [x + 0.5, floor, z + 0.5];
                if (
                  Math.hypot(...candidate.map((coord, axis) => coord - player.pos[axis]!)) > 0.25
                ) {
                  api.teleport!(...candidate);
                  return count;
                }
              }
            }
            return count;
          },
          { at, id, amount },
        ),
      { ...poll, timeout: 60_000 },
    ).toBeGreaterThanOrEqual(amount);
  }

  findTree(near: Position) {
    return this.page.evaluate(([px, , pz]) => {
      const api = window.__blockcraft!;
      const directions = [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const;
      const originX = Math.floor(px);
      const originZ = Math.floor(pz);
      for (let r = 0; r <= 36; r++) {
        for (let dx = -r; dx <= r; dx++) {
          for (let dz = -r; dz <= r; dz++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
            const [x, z] = [originX + dx, originZ + dz];
            const top = api.getHeight!(x, z);
            const block = (y: number) => api.getBlock!(x, y, z).id;
            for (let y = top - 3; y >= top - 12 && y > 0; y--) {
              if (!['grass_block', 'dirt'].includes(block(y - 1))) continue;
              if (![0, 1, 2, 3].every((n) => block(y + n) === 'oak_log')) continue;
              for (const [ox, oz] of directions) {
                const adjacent = (h: number) => api.getBlock!(x + ox, y + h, z + oz).id;
                if (
                  ['grass_block', 'dirt', 'stone'].includes(adjacent(-1)) &&
                  adjacent(0) === 'air' &&
                  adjacent(1) === 'air'
                ) {
                  return {
                    foot: [x, y, z] as Position,
                    stand: [x + ox + 0.5, y, z + oz + 0.5] as Position,
                  };
                }
              }
            }
          }
        }
      }
      return null;
    }, near);
  }

  async findSurface(near: Position, id: string, radius: number) {
    return this.page.evaluate(
      ({ near: [x, , z], id, radius }) => {
        const api = window.__blockcraft!;
        for (let r = 0; r <= radius; r++) {
          for (let dx = -r; dx <= r; dx++) {
            for (let dz = -r; dz <= r; dz++) {
              if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
              const bx = Math.floor(x) + dx;
              const bz = Math.floor(z) + dz;
              const top = api.getHeight!(bx, bz);
              for (let y = top; y >= top - 12 && y > 0; y--) {
                if (api.getBlock!(bx, y, bz).id === id) return [bx, y, bz] as Position;
              }
            }
          }
        }
        return null;
      },
      { near, id, radius },
    );
  }

  async surface(near: Position) {
    const at = await this.page.evaluate(([x, y, z]) => {
      const api = window.__blockcraft!;
      const top = api.getHeight!(Math.floor(x), Math.floor(z));
      return [Math.floor(x) + 0.5, top > 0 ? top + 1 : y, Math.floor(z) + 0.5] as Position;
    }, near);
    await this.ground(at);
    return at;
  }

  async standBy(near: Position, ore?: string) {
    const candidates = await this.page.evaluate(
      ({ near: [x, y, z], ore }) => {
        const api = window.__blockcraft!;
        const result: Array<{ at: Position; stand: Position }> = [];
        const starts = (at: Position) => {
          const [bx, by, bz] = at;
          for (const [dx, dz] of [
            [-1, 0],
            [1, 0],
            [0, -1],
            [0, 1],
          ] as const) {
            for (const dy of [-1, 0, 1]) {
              const block = (n: number) => api.getBlock!(bx + dx, by + dy + n, bz + dz).id;
              if (
                block(0) === 'air' &&
                block(1) === 'air' &&
                !['air', 'water', 'lava'].includes(block(-1))
              ) {
                result.push({ at, stand: [bx + dx + 0.5, by + dy, bz + dz + 0.5] });
              }
            }
          }
        };
        starts([x, y, z]);
        if (ore) {
          for (let r = 1; r <= 12 && result.length < 16; r++) {
            for (let dx = -r; dx <= r; dx++) {
              for (let dy = -r; dy <= r; dy++) {
                for (let dz = -r; dz <= r; dz++) {
                  if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
                  const at: Position = [x + dx, y + dy, z + dz];
                  if (api.getBlock!(...at).id === ore) starts(at);
                }
              }
            }
          }
        }
        return result;
      },
      { near, ore },
    );
    for (const { at, stand } of candidates) {
      await this.ground(stand);
      const hit = (await this.target(at)).hit.block;
      if (hit?.every((coord, i) => coord === at[i])) return at;
    }
    return null;
  }

  async clearing(near: Position, minDistance = 0, fight?: Position) {
    const at = await this.page.evaluate(
      ({ near: [px, , pz], minDistance, fight }) => {
        const api = window.__blockcraft!;
        const hazards = fight
          ? api.getEntities!()
              .filter(
                ({ type, state }) =>
                  state === 'alive' &&
                  ['hollow', 'skitterer', 'thornling', 'sporeburst', 'spore_cloud'].includes(type),
              )
              .map(({ pos }) => pos)
              .concat([fight])
          : [];
        const [x, z] = [Math.floor(px), Math.floor(pz)];
        for (let r = minDistance; r <= minDistance + 30; r++) {
          for (let dx = -r; dx <= r; dx++) {
            for (let dz = -r; dz <= r; dz++) {
              if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
              const [bx, bz] = [x + dx, z + dz];
              if (hazards.some(([hx, , hz]) => Math.hypot(bx - hx, bz - hz) < 18)) continue;
              const top = api.getHeight!(bx, bz);
              if (top < 1) continue;
              const clear = (ox: number, oz: number) =>
                ['grass_block', 'dirt', 'stone'].includes(
                  api.getBlock!(bx + ox, top, bz + oz).id,
                ) &&
                [1, 2].every((dy) => api.getBlock!(bx + ox, top + dy, bz + oz).id === 'air') &&
                (minDistance === 0 ||
                  (api.getHeight!(bx + ox, bz + oz) === top &&
                    api.getLight!(bx + ox, top + 1, bz + oz).sky === 15));
              if (
                [
                  [-1, 0],
                  [0, 0],
                  [0, -1],
                  [0, 1],
                  [1, 0],
                  [1, 1],
                  [1, -1],
                  [2, -1],
                  [2, 0],
                  [3, -1],
                  [3, 0],
                  [3, 1],
                ].every(([ox, oz]) => clear(ox!, oz!))
              )
                return [bx + 0.5, top + 1, bz + 0.5] as Position;
            }
          }
        }
        return null;
      },
      { near, minDistance, fight },
    );
    expect(at, 'open, level ground for the Workbench, bed and circuit').not.toBeNull();
    await this.ground(at!);
    return at!;
  }

  async eatShank() {
    const before = await this.count(shank);
    await this.select(shank);
    const { pos } = await this.player();
    await this.look(offset(pos, 0.05, 20, 0));
    await this.input('use', true);
    try {
      await this.waitFor('eating a Tuftbuck shank', () => this.count(shank)).toBeLessThan(before);
    } finally {
      await this.input('use', false);
    }
  }

  async eatIfNeeded() {
    const player = await this.player();
    if (player.health < 16 && player.hunger < 20 && (await this.count(shank)) > 0)
      await this.eatShank();
  }

  async hunt(
    types: string[],
    retreat: Position,
    woundedId?: number,
    attempts = 3,
  ): Promise<Position> {
    const spacing = types === hostileTypes ? 2.4 : 1.4;
    const candidates = () =>
      this.page.evaluate(
        ({ types, spacing, woundedId, threats }) => {
          const api = window.__blockcraft!;
          const player = api.getPlayer!();
          const entities = api.getEntities!();
          return entities
            .flatMap((mob) => {
              if (!('health' in mob) || !types.includes(mob.type) || mob.state !== 'alive')
                return [];
              if (
                spacing > 2 &&
                entities.some(
                  (e) =>
                    e.id !== mob.id &&
                    threats.includes(e.type) &&
                    e.state === 'alive' &&
                    e.health > 0 &&
                    Math.hypot(...e.pos.map((v, i) => v - mob.pos[i]!)) <= 16,
                )
              )
                return [];
              const [x, y, z] = mob.pos;
              for (const [dx, dz] of [
                [-spacing, 0],
                [spacing, 0],
                [0, -spacing],
                [0, spacing],
              ]) {
                const sx = Math.floor(x + dx!);
                const sz = Math.floor(z + dz!);
                const sy = Math.floor(y);
                const block = (dy: number) => api.getBlock!(sx, sy + dy, sz).id;
                if (
                  Math.hypot(sx + 0.5 - x, sz + 0.5 - z) <= 3 &&
                  block(0) === 'air' &&
                  block(1) === 'air' &&
                  !['air', 'water', 'lava', 'fire', 'cactus'].includes(block(-1))
                ) {
                  const stand: Position = [sx + 0.5, sy, sz + 0.5];
                  return [
                    {
                      id: mob.id,
                      type: mob.type,
                      stand,
                      distance: Math.hypot(
                        ...mob.pos.map((value, axis) => value - player.pos[axis]!),
                      ),
                    },
                  ];
                }
              }
              return [];
            })
            .sort(
              (a, b) =>
                Number(b.id === woundedId) - Number(a.id === woundedId) ||
                types.indexOf(a.type) - types.indexOf(b.type) ||
                a.distance - b.distance,
            );
        },
        { types, spacing, woundedId, threats },
      );
    let target: Awaited<ReturnType<typeof candidates>>[number] | undefined;
    await this.waitFor(
      'natural spawn with safe footing for ' + types.join(', '),
      async () => {
        [target] = await candidates();
        return Boolean(target);
      },
      { ...poll, timeout: 60_000 },
    ).toBe(true);
    const { id, stand } = target!;
    const attack = await this.bounded(
      'fight with ' + target!.type,
      this.page.evaluate(
        ({ id, stand, retreat, healthFloor, spacing, threats }) => {
          const api = window.__blockcraft!;
          const entities = api.getEntities!();
          const initial = entities.find((e) => e.id === id);
          const nearest = (list: typeof entities, pos: Position) =>
            Math.min(
              ...list
                .filter(
                  (e) =>
                    e.id !== id && threats.includes(e.type) && e.state === 'alive' && e.health > 0,
                )
                .map((e) => Math.hypot(...e.pos.map((v, i) => v - pos[i]!))),
            );
          if (!initial || initial.state !== 'alive') return null;
          const isolation = nearest(entities, initial.pos);
          if (spacing > 2 && isolation <= 16) return null;
          api.teleport!(...stand);
          let hits = 0;
          let lastHealth = initial.health;
          let lastSwing = -Infinity;
          const start = performance.now();
          let lastPlayerHealth = api.getPlayer!().health;
          const damage: Array<{
            from: number;
            to: number;
            pos: Position;
            burning: boolean;
            inFluid: string | null;
            head: string;
            mobDistance: number | null;
            mobTarget: ReturnType<NonNullable<typeof api.getEntityAI>>['target'] | null;
          }> = [];
          return new Promise<{
            hits: number;
            killed: boolean;
            lowHealth?: boolean;
            isolation: number;
            crowded?: boolean;
            pos: Position;
            damage: typeof damage;
          }>((resolve) => {
            const swing = (now: number) => {
              api.input!('attack', false);
              const live = api.getEntities!();
              const mob = live.find((e) => e.id === id);
              const player = api.getPlayer!();
              if (player.health < lastPlayerHealth) {
                const [x, , z] = player.pos.map(Math.floor) as Position;
                damage.push({
                  from: lastPlayerHealth,
                  to: player.health,
                  pos: player.pos,
                  burning: player.burning,
                  inFluid: player.inFluid,
                  head: api.getBlock!(x, Math.floor(player.pos[1] + 1.62), z).id,
                  mobDistance: mob
                    ? Math.hypot(...mob.pos.map((v, axis) => v - player.pos[axis]!))
                    : null,
                  mobTarget: mob?.state === 'alive' ? (api.getEntityAI!(id)?.target ?? null) : null,
                });
              }
              lastPlayerHealth = player.health;
              if (mob && mob.health < lastHealth) hits++;
              if (mob && mob.state === 'dying') {
                resolve({ hits, killed: true, pos: mob.pos, damage, isolation });
                return;
              }
              const crowded = spacing > 2 && nearest(live, player.pos) <= 8;
              if (!mob || crowded || player.health <= healthFloor || now - start > 120_000) {
                api.teleport!(...retreat);
                resolve({
                  hits,
                  killed: false,
                  isolation,
                  crowded,
                  lowHealth: player.health <= healthFloor,
                  pos: player.pos,
                  damage,
                });
                return;
              }
              lastHealth = mob.health;
              const tick = api.getWorldTime!();
              if (tick - lastSwing >= 12) {
                const [x, y, z] = mob.pos;
                const distance = Math.hypot(
                  x - player.pos[0],
                  y - player.pos[1],
                  z - player.pos[2],
                );
                if (distance > 2.9 || (spacing > 2 && distance < 1.7)) {
                  for (const [dx, dz] of [
                    [-spacing, 0],
                    [spacing, 0],
                    [0, -spacing],
                    [0, spacing],
                  ]) {
                    const sx = Math.floor(x + dx!);
                    const sz = Math.floor(z + dz!);
                    const sy = Math.floor(y);
                    const block = (dy: number) => api.getBlock!(sx, sy + dy, sz).id;
                    if (
                      Math.hypot(sx + 0.5 - x, sz + 0.5 - z) <= 3 &&
                      block(0) === 'air' &&
                      block(1) === 'air' &&
                      !['air', 'water', 'lava', 'fire', 'cactus'].includes(block(-1))
                    ) {
                      api.teleport!(sx + 0.5, sy, sz + 0.5);
                      break;
                    }
                  }
                }
                const [px, py, pz] = api.getPlayer!().pos;
                api.look!(
                  Math.atan2(z - pz, x - px),
                  Math.atan2(y + 0.7 - py - 1.62, Math.hypot(x - px, z - pz)),
                );
                api.input!('attack', true);
                lastSwing = tick;
              }
              requestAnimationFrame(swing);
            };
            requestAnimationFrame(swing);
          });
        },
        { id, stand, retreat, healthFloor, spacing, threats },
      ),
      125_000,
    );
    if (types === hostileTypes && attack)
      console.log('M23 step 07 nearest other hostile at engagement', attack.isolation);
    if (!attack || attack.crowded) {
      expect(
        attempts,
        'M23 step 07: find an isolated encounter before exhausting retreats',
      ).toBeGreaterThan(1);
      await this.ground(retreat);
      await this.eatIfNeeded();
      await this.select('stone_sword');
      return this.hunt(types, retreat, woundedId, attempts - 1);
    }
    console.log('M23 fight step ' + this.step + ' ' + target!.type, JSON.stringify(attack.damage));
    if (attack.lowHealth && woundedId === undefined && types === hostileTypes) {
      await this.healthReport('after retreat');
      await this.eatIfNeeded();
      await this.select('stone_sword');
      await this.waitFor(
        'natural recovery to seven hearts before re-engaging',
        async () => (await this.player()).health,
        { ...poll, timeout: 90_000 },
      ).toBeGreaterThanOrEqual(14);
      return this.hunt(types, retreat, id, attempts);
    }
    expect(attack.hits, 'the sword damaged the selected creature').toBeGreaterThan(0);
    expect(attack.killed, 'the damage sequence put that creature into its death animation').toBe(
      true,
    );

    return attack.pos;
  }
}

test.describe.configure({ retries: 0 });

test('M23 plays Survival from world creation through a saved, powered circuit', async ({
  page,
  assertAndSaveScreenshot,
  getRenderStats,
}) => {
  test.setTimeout(process.env.CI ? 25 * 60_000 : 60 * 60_000);
  page.setDefaultTimeout(120_000);
  const game = new Survival(page);
  const started = performance.now();
  const step = async (name: string, work: () => Promise<void>) => {
    game.step = name.slice(0, 2);
    const start = performance.now();
    try {
      await test.step(name, async () => {
        await work();
        if (game.step === '07' || game.step === '08') await game.eatIfNeeded();
        await game.healthReport('end');
        if (Number(game.step) >= 7) await game.assertSafeHealth();
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error('M23 step ' + name + ': ' + error.message, { cause: error });
      }
      throw error;
    } finally {
      console.log('M23 step ' + game.step, Math.round(performance.now() - start));
    }
  };
  const worldList = page.locator('#world-list-canvas');
  const singleplayer = page.getByRole('button', { name: 'Singleplayer' });
  const shot = async (name: string) => {
    const png = await game.bounded(
      'screenshot ' + name,
      assertAndSaveScreenshot({ milestone: 'm23', name: `m23-${name}` }),
      120_000,
    );
    assertNotBlank(png);
    assertNoMissingTexture(png);
  };

  try {
    await step('01 — Create the seeded Survival world', async () => {
      await singleplayer.click();
      await worldList.click({ position: { x: 330, y: 636 } });
      await page.keyboard.type(worldName);
      await worldList.click({ position: { x: 639, y: 228 } });
      await page.keyboard.type(seed);
      await expect(worldList, 'M23 step 01: seeded Survival create form').toHaveAttribute(
        'aria-label',
        new RegExp(`${seed}.*Mode survival`, 'i'),
      );
      await worldList.click({ position: { x: 875, y: 479 } });
      await expect(worldList, 'M23 step 01: the created world to load').toBeHidden({
        timeout: 120_000,
      });
      expect((await game.player()).mode).toBe('survival');
      await page.keyboard.press('Escape');
      await game.waitFor('the pause menu', async () => (await game.screen()).name).toBe('pause');
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const settings = page.locator('#settings-screen');
      await expect(settings, 'M23 step 01: Settings to open').toBeVisible();
      for (let click = 0; click < 4; click++)
        await settings.getByRole('button', { name: 'Render distance decrease' }).click();
      await settings.getByRole('button', { name: 'Particles: ON', exact: true }).click();
      await settings.getByRole('button', { name: 'Clouds: FANCY', exact: true }).click();
      await settings.getByRole('button', { name: 'Clouds: FAST', exact: true }).click();
      expect(await page.evaluate(() => window.__blockcraft!.getSettings!())).toMatchObject({
        renderDistance: 4,
        particles: false,
        clouds: 'off',
        lod: false,
        fxaa: false,
        bloom: false,
        godRays: false,
      });
      await settings.getByRole('button', { name: 'Done', exact: true }).click();
      await page.keyboard.press('Escape');
      await game.waitFor('gameplay to resume', async () => (await game.screen()).name).toBeNull();
      await game
        .waitFor('render distance 4 in the streamer', () =>
          page.evaluate(() => window.__blockcraft!.getStreamingStats!().renderDistance),
        )
        .toBe(4);
      await game
        .waitFor('terrain meshes', async () => (await getRenderStats()).chunksMeshed)
        .toBeGreaterThan(20);
      await shot('step01-menu-world');
    });

    let home: Position;
    let camp: Position;
    let fightSite: Position;
    let workshop: Position;
    let planks: string;
    await step('02 — Find a forest and harvest four logs', async () => {
      const forest = await game.locate('biome', 'oakwood_forest', (await game.player()).pos);
      expect(forest).not.toBeNull();
      await game.ground(offset(forest!, 0.5, 1, 0.5));
      let tree: Awaited<ReturnType<Survival['findTree']>>;
      await game
        .waitFor('a harvestable tree in the forest', async () => {
          tree = await game.findTree(forest!);
          return tree !== null;
        })
        .toBe(true);
      const { foot, stand } = tree!;
      const [x, bottom, z] = foot;
      await game.ground(stand);
      await game.look(center(foot));
      await game.input('forward', true);
      try {
        const before = stand;
        await game
          .waitFor('forward movement to the tree', async () => {
            const { pos } = await game.player();
            return Math.hypot(pos[0] - before[0], pos[2] - before[2]);
          })
          .toBeGreaterThan(0.05);
      } finally {
        await game.input('forward', false);
      }
      for (let i = 0; i < 4; i++) {
        await game.mine(offset(foot, 0, i, 0), 'oak_log');
        if (i === 1) await game.ground([x + 0.5, bottom, z + 0.5]);
        await game
          .waitFor('the mined log to enter inventory', () => game.count('oak_log'))
          .toBe(i + 1);
      }
      planks = 'oak_planks';
      await shot('step02-logs');
      home = await game.clearing(foot);
    });

    const pickaxe = (material: string) => [
      material,
      material,
      material,
      null,
      'stick',
      null,
      null,
      'stick',
      null,
    ];
    const sticks = () =>
      game.craft('stick', [planks, null, null, planks, null, null, null, null, null], 4);
    await step('03 — Craft planks, Workbench, sticks and wooden pickaxe', async () => {
      await game.openInventory();
      await game.craft(planks, ['oak_log', null, null, null], 16, 4);
      await game.craft('workbench', [planks, planks, planks, planks], 1);
      await game.close();
      workshop = [Math.floor(home[0]) + 1, Math.floor(home[1]), Math.floor(home[2])];
      await game.place('workbench', workshop);
      await game.openBlock(workshop, 'crafting');
      await sticks();
      await sticks();
      await game.craft('wooden_pickaxe', pickaxe(planks), 1);
      await shot('step03-workbench');
      await game.close();
    });

    let mineSite: Position;
    await step('04 — Dig a staircase and craft stone tools and Kiln', async () => {
      await game.select('wooden_pickaxe');
      const start = await game.player();
      const [x, y, z] = start.pos.map(Math.floor) as Position;
      const axis = await game.page.evaluate(
        ([x, y, z]) => {
          const api = window.__blockcraft!;
          const directions = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const;
          return (
            directions.find(
              ([dx, dz]) =>
                api.getBlock!(x + dx, y - 1, z + dz).id !== 'air' &&
                api.getBlock!(x + dx, y, z + dz).id === 'air' &&
                api.getBlock!(x + dx, y + 1, z + dz).id === 'air',
            ) ?? null
          );
        },
        [x, y, z] as Position,
      );
      expect(axis).not.toBeNull();
      const [dx, dz] = axis!;
      let stone = 0;
      for (let step = 1; stone < 14 && step <= 45; step++) {
        const next: Position = [x + dx * step, y - step, z + dz * step];
        for (const height of [2, 1, 0]) {
          const cell = offset(next, 0, height, 0);
          const id = await game.mine(cell);
          if (id === 'stone') stone++;
        }
        await game.descend(next);
        if (stone >= 8 && stone < 11)
          await game
            .waitFor('mined cobblestone to enter inventory', () => game.count('cobblestone'))
            .toBeGreaterThanOrEqual(8);
      }
      await game
        .waitFor('mined cobblestone to enter inventory', () => game.count('cobblestone'))
        .toBeGreaterThanOrEqual(14);
      mineSite = (await game.player()).pos;
      await shot('step04-staircase');

      await game.ground(home);
      await game.openBlock(workshop, 'crafting');
      await game.craft('stone_pickaxe', pickaxe('cobblestone'), 1);
      await game.craft(
        'kiln',
        Array.from({ length: 9 }, (_, i) => (i === 4 ? null : 'cobblestone')),
        1,
      );
      await game.craft(
        'stone_sword',
        ['cobblestone', null, null, 'cobblestone', null, null, 'stick', null, null],
        1,
      );
      await game.close();
    });

    await step('05 — Gather coal, iron, copper and sand', async () => {
      await game.select('stone_pickaxe');
      let near = mineSite;
      for (const [ore, drop, count] of [
        ['coal_ore', 'coal', 3],
        ['iron_ore', 'raw_iron', 3],
        ['copper_ore', 'raw_copper', 7],
      ] as const) {
        for (let block = 0; block < count; block++) {
          const target = await game.locate('ore', ore, near);
          expect(target, ore).not.toBeNull();
          let at = target!;
          const p = (await game.player()).pos;
          const inReach = Math.hypot(...p.map((coord, i) => coord - at[i]!)) <= 3;
          const sight = inReach ? (await game.target(at)).hit.block : undefined;
          const visible = sight?.every((coord, i) => coord === at[i]);
          const exposed = visible ? at : await game.standBy(at, ore);
          if (exposed) at = exposed;
          else {
            await game.surface(at);
            const top = Math.floor((await game.player()).pos[1]) - 1;
            for (let y = top; y > at[1]; y--) {
              const cell: Position = [at[0], y, at[2]];
              await game.mine(cell);
              await game
                .waitFor('landing in ore shaft at Y ' + y, async () => {
                  const player = await game.player();
                  return player.onGround && player.pos[1] <= y + 0.1;
                })
                .toBe(true);
            }
          }
          const before = await game.count(drop);
          await game.mine(at, ore);
          if (before < count) await game.collect(at, drop, before + 1);
          near = at;
        }
        expect(await game.count(drop)).toBeGreaterThanOrEqual(count);
      }
      const desert = await game.locate('biome', 'desert', home);
      expect(desert).not.toBeNull();
      await game.ground(offset(desert!, 0.5, 1, 0.5));
      for (let i = 0; i < 4; i++) {
        const at = await game.findSurface(desert!, 'sand', 24);
        expect(at).not.toBeNull();
        const standing = await game.standBy(at!);
        if (!standing) await game.surface(at!);
        await game.mine(at!, 'sand');
        await game.collect(at!, 'sand', i + 1);
      }
      await game.openInventory();
      await shot('step05-materials');
      await game.close();
    });

    await step('06 — Smelt iron, copper and sand, then craft an iron pickaxe', async () => {
      await game.ground(home);
      const kiln = offset(workshop, 0, 0, 1);
      await game.ground(offset(home, 0, 0, 1));
      await game.place('kiln', kiln);
      await game.openBlock(kiln, 'kiln');
      const { slots } = await game.screen();
      const moveToKiln = async (id: string, slot: number, count: number) => {
        const source = (await game.inventory()).findIndex((stack) => stack?.id === id);
        expect(source).toBeGreaterThanOrEqual(0);
        await game.click(slots[source + 3]);
        for (let i = 0; i < count; i++) await game.click(slots[slot], 'right');
        if (await page.evaluate(() => window.__blockcraft!.getInventoryCursor!()))
          await game.click(slots[source + 3]);
      };
      await moveToKiln('coal', 1, 3);
      for (const [raw, product, count] of [
        ['raw_iron', 'iron_ingot', 3],
        ['raw_copper', 'copper_ingot', 7],
        ['sand', 'glass', 4],
      ] as const) {
        await moveToKiln(raw, 0, count);
        const kilnState = () =>
          page.evaluate(
            (p) =>
              window.__blockcraft!.getBlockEntity!(...p)?.state as {
                input: { id: string; count: number } | null;
                output: { id: string; count: number } | null;
              },
            kiln,
          );
        const loaded = await kilnState();
        expect((loaded.input?.count ?? 0) + (loaded.output?.count ?? 0), `loaded ${raw}`).toBe(
          count,
        );
        await game.close();
        // Leave the Kiln to work while the player looks out of the excavation.
        const { pos } = await game.player();
        await game.look(offset(pos, 0.05, 20, 0));
        await game
          .waitFor('the kiln output of ' + product, async () => (await kilnState()).output, {
            ...poll,
            timeout: 12 * 60_000,
            intervals: [500, 1000],
          })
          .toMatchObject({ id: product, count });
        await game.openBlock(kiln, 'kiln');
        await game.shiftClick((await game.screen()).slots[2]);
        expect(await game.count(product)).toBe(count);
      }
      await game.close();
      await game.openBlock(workshop, 'crafting');
      await game.craft('iron_pickaxe', pickaxe('iron_ingot'), 1);
      await shot('step06-iron-pickaxe');
      await game.close();
    });

    await step(
      '07 — Gather wool and food by day and kill an isolated hostile at night',
      async () => {
        await page.evaluate(() => window.__blockcraft!.setTimeOfDay!(6000));
        await game.select('stone_sword');
        for (let kill = 0; kill < 6; kill++) {
          const wool = await game.count('wool');
          const meat = await game.count(shank);
          if (wool >= 3 && meat >= 3) break;
          const drop = await game.hunt(['tuftbuck'], home);
          if (wool < 3) await game.collect(drop, 'wool', wool + 1);
          if (meat < 3) await game.collect(drop, shank, meat + 1);
        }
        expect(
          await game.count('wool'),
          'M23 step 07: three wool within six Tuftbuck kills',
        ).toBeGreaterThanOrEqual(3);
        expect(
          await game.count(shank),
          'M23 step 07: three shanks within six Tuftbuck kills',
        ).toBeGreaterThanOrEqual(3);
        await game.ground(home);
        await page.evaluate(() => window.__blockcraft!.setTimeOfDay!(13_000));
        fightSite = await game.hunt(hostileTypes, home);
        try {
          await shot('step07-hostile');
        } finally {
          await game.teleport(home);
        }
        await page.evaluate(() => window.__blockcraft!.setTimeOfDay!(6000));
        await game.healthReport('after combat and retreat');
        await game.eatIfNeeded();
      },
    );

    await step('08 — Craft a bed and wake in it at morning', async () => {
      await game.ground(home);
      await game.openBlock(workshop, 'crafting');
      await game.craft(
        'bed',
        ['wool', 'wool', 'wool', planks, planks, planks, null, null, null],
        1,
      );
      await game.close();
      camp = await game.clearing(home, 24, fightSite);
      const campAnchor: Position = camp.map(Math.floor) as Position;
      const bed = offset(campAnchor, 1, 0, -1);
      await game.ground(offset(camp, 0, 0, -1));
      await test.step('Place the bed from the hotbar', async () => {
        await game.place('bed', bed);
      });
      expect((await game.block(bed)).state.part).toBe('foot');
      await page.evaluate(() => window.__blockcraft!.setTimeOfDay!(13_000));
      const worldTime = () => page.evaluate(() => window.__blockcraft!.getWorldTime!());
      const before = await worldTime();
      const morning = (Math.floor(before / 24_000) + 1) * 24_000;
      await game.use(bed, async () => (await worldTime()) >= morning, true, 0.3);
      await game
        .waitFor('the sleeping overlay to close', async () => (await game.screen()).name)
        .toBeNull();
      expect(await worldTime()).toBeGreaterThan(before);
      expect(await page.evaluate(() => window.__blockcraft!.getTimeOfDay!())).toBeLessThan(1000);
      const wakeAt = offset(bed, 0.5, 9 / 16, 0.5);
      expect((await game.player()).spawnPoint).toEqual(wakeAt);
      const actual = (await game.player()).pos;
      actual.forEach((value, axis) => expect(value).toBeCloseTo(wakeAt[axis]!, 1));
      await game.healthReport('after waking');
      await game.look(center(bed));
      await shot('step08-bed');
    });

    let circuit: Position[];
    const circuitState = () =>
      page.evaluate(
        (positions) => positions.map((at) => window.__blockcraft!.getBlock!(...at)),
        circuit,
      );
    await step('09 — Build and toggle a lever, trace and lamp circuit', async () => {
      await page.evaluate(() => window.__blockcraft!.setTimeOfDay!(6000));
      await game.ground(home);
      await game.healthReport('before circuit crafting');
      await game.eatIfNeeded();
      await game.openBlock(workshop, 'crafting');
      await game.craft(
        'lever',
        ['stick', null, null, 'cobblestone', null, null, null, null, null],
        1,
        1,
        'wooden_pickaxe',
      );
      await game.craft(
        'copper_trace',
        ['copper_ingot', 'copper_ingot', 'copper_ingot', null, null, null, null, null, null],
        8,
        1,
        'stone_pickaxe',
      );
      await game.craft(
        'lamp',
        [
          'glass',
          'copper_ingot',
          'glass',
          'copper_ingot',
          null,
          'copper_ingot',
          'glass',
          'copper_ingot',
          'glass',
        ],
        1,
        1,
        'dirt',
      );
      await game.close();

      const campAnchor: Position = camp.map(Math.floor) as Position;
      circuit = [-1, 0, 1].map((dz) => offset(campAnchor, 3, 0, dz));
      const [lever, trace, lamp] = circuit as [Position, Position, Position];
      await game.ground(offset(camp, 2, 0, 0));
      await game.healthReport('before circuit placement');
      await game.place('lever', lever);
      await game.place('copper_trace', trace);
      await game.place('lamp', lamp);
      expect((await game.block(lamp)).state.lit).toBe('false');
      await game.use(lever, async () => (await game.block(lamp)).state.lit, 'true', 0.2);
      await game.look(center(trace));
      await game.healthReport('after circuit activation');
      await game.waitForRenderedCircuit();
      await shot('step09-circuit');
    });

    await step('10 — Save and quit, reload, and check inventory and circuit', async () => {
      await page.keyboard.press('Escape');
      await game.waitFor('the pause menu', async () => (await game.screen()).name).toBe('pause');
      const inventory = await game.inventory();
      const blocks = await circuitState();
      expect(blocks.map(({ id }) => id)).toEqual(['lever', 'copper_trace', 'lamp']);
      expect(blocks[2]?.state.lit).toBe('true');
      await game.click((await game.screen()).saveQuitButton);
      await expect(singleplayer, 'M23 step 10: return to the main menu after saving').toBeVisible({
        timeout: 120_000,
      });
      await page.reload();
      await expect(page, 'M23 step 10: the debug URL after reload').toHaveURL(/\?debug=1/);
      await singleplayer.click();
      await expect(worldList, 'M23 step 10: the saved world in the world list').toHaveAttribute(
        'aria-label',
        new RegExp(worldName),
      );
      await worldList.click({ position: { x: 490, y: 221 } });
      await expect(worldList, 'M23 step 10: the saved world to load').toBeHidden({
        timeout: 120_000,
      });
      expect(await game.inventory()).toEqual(inventory);
      await game.waitFor('the restored circuit state', circuitState).toEqual(blocks);
      await game.look(center(circuit[1]!));
      await game.waitForRenderedCircuit();
      await shot('step10-reloaded');
    });
  } finally {
    console.log('M23 total', Math.round(performance.now() - started));
  }
});
