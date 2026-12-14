# M23 — Scripted Survival playthrough

## Targets and inputs

1. Use the Singleplayer DOM button and the world-list canvas to create a Survival world with the standard seed. Open Settings from the pause menu, use the Video controls to select render distance 4 and turn particles and clouds off, then assert the resulting settings, including that LOD and post-processing are off.
2. Locate Oakwood Forest and use loaded block reads to find a trunk. Teleport to an adjacent standing position, walk toward the trunk and hold attack on its logs.
3. Fill the inventory and Workbench grids by clicking the reported canvas rectangles. Place the Workbench from its hotbar slot and interact with it using the crosshair.
4. Aim at the next staircase cell, mine the blocks in the way and walk into the excavated step. Count collected cobblestone as well as checking that the player reaches the lower steps.
5. Locate ore and look for a standable adjacent cell with a confirmed raycast. Search for exposed ore near the located deposit when its face is buried. Where the ore is buried, mine down from the surface. Locate Desert, find sand in the loaded terrain and mine it by holding attack.
6. Place the Kiln beside the Workbench. Move fuel and measured batches through the Kiln's visible slots and wait for each output before collecting it and crafting the iron pickaxe.
7. In daylight, use the sword on up to six Tuftbucks until inventory contains three wool and three raw shanks. Follow each dropped item's ID and current position, checking inventory again after a lost drop. At night, prefer a Skitterer or Hollow with safe footing and no other living hostile within 16 blocks. Check isolation again at engagement and log the nearest distance. Retreat if another hostile comes within eight blocks or health reaches the floor. After a kill, capture the screenshot and teleport home immediately. Eat a dropped shank when health is below 16 and hunger below 20 after combat, before the health check and before circuit crafting.
8. Craft the bed at the original daylight Workbench. Place it at a second, level clearing with direct sky light away from the staircase, the fight and visible hostiles or spore clouds. Sleep and compare world time, respawn position and the player's position.
9. Craft a floor lever, copper trace and lamp at the daylight Workbench and put them directly into the hotbar. Place and toggle them in the new clearing in daylight. Verify the lamp transitions from unlit to lit.
10. Take an inventory and circuit snapshot before using Save & Quit. Reload the same debug URL, select the saved world from the world list, and compare the restored state.

The debug API is limited to input and look, teleport, time skips, locate and read-only queries. Inventory movement, crafting output, Kiln slots, world creation and saving use mouse or keyboard actions. Item grants, block edits, explicit entity spawns, spawning toggles, vitals changes, difficulty changes, weather changes and manual tick advancement are outside this playthrough.

## Materials

- Four logs yield 16 planks in one crafting batch. Four go into the Workbench, three into the wooden pickaxe, four into two batches of sticks and three into the bed.
- The staircase supplies eight cobblestone for the Kiln, three for the stone pickaxe, two for the stone sword and one for the lever.
- Mine three iron ore, seven copper ore, four sand and three coal. Copper ore can drop multiple raw copper items. Smelt three raw iron, seven raw copper and four sand. Coal supplies up to eight smelts per piece, and the third piece gives margin for burn time lost during batch changes.
- Kill Tuftbucks for three wool. Use three copper ingots for the trace and four copper ingots plus four glass for the lamp.

## Waiting

Poll for UI screens, block edits, ground contact, pickups, the Kiln's output, and persisted blocks. Each poll includes the step and the condition it waits for. A Node-side deadline bounds individual browser responses. Use Escape to close panels and poll until the screen is closed. Mining verifies the ray and holds attack in a single browser call. Staircase movement releases forward on the frame the player lands on the tread. Both use browser-side deadlines, as does combat. The Workbench output places the sword and bed directly into the hotbar, swapping a stack into storage when needed. Log elapsed milliseconds for every step and the total, including failures. Capture each step through the shared fixture so console and rendering checks apply throughout the run. The circuit screenshots wait for lighting and mesh work and deferred uploads to drain, followed by two rendered frames. Log each step’s health, terrain, light and nearby entities using read-only getters. Steps 7 through 10 require at least six hearts. Damage during combat is logged with the mob’s distance and target, plus the player’s position, head block, burning and fluid status.

## Defects

Sleeping originally advanced the clock while leaving the player at the interaction point. The sleep callback in `src/main.ts` now uses the existing bed-position resolver during the fade. Step 8 compares the actual wake position to the bed’s foot.

Inventory pickup and return used to retain the first click as a double-click candidate across clicks in the crafting grid. The inventory handler now clears that candidate after an intervening click. The crafting helper checks both the source remainder and the cleared cursor after returning ingredients.

The Workbench previously registered the original inventory hitboxes first and the crafting-specific slot IDs second. The first hitbox shadowed the second. It now registers one hitbox per storage slot with the screen’s slot offset, and the playthrough checks the result of picking up from each visible storage rectangle.

## Verification

The test has a 60-minute local timeout and a 25-minute CI timeout. The CI duration target is 15 minutes. The publish gate requires one complete local Playwright pass with zero retries, all ten reviewed screenshots and the M23 quick verification evidence. For review round 1, the owner directed that typecheck, lint, placeholders and unit tests run locally, with PR Verify providing the playthrough and step timings.

After the first green Verify run on the PR head, the owner reruns the shard containing M23 twice. All three executions must pass M23 with zero retries. Record the run and job IDs and the M23 duration for each execution in the handoff before marking the PR verified.
