# BlockCraft

[![BlockCraft in grass-capped stone letters above a live panorama](docs/readme/banner.png)](https://blockcraft-b0f.pages.dev)

Build a home in the hills, wire it for light and open a portal beneath the floor.

**[Play in your browser](https://blockcraft-b0f.pages.dev)**

![A wide view across the Overworld](docs/readme/vista.png)

## Out in the world

- **Pick a seed.** Explore procedurally generated biomes, follow paths through a Wayfarer Hamlet or dig into the caves below a Spire Ruin.
- **Make it through the night.** In Survival, turn logs into a Workbench, smelt Raw Iron in a Kiln and craft better tools. In Creative, take flight and build from the item catalog.
- **Watch the sky.** Day gives way to night. Thunderstorms roll in and snow settles on cold ground.
- **Meet the locals.** Feed wheat to Tuftbucks, fend off Hollows with a sword and keep an eye on the walls for climbing Skitterers.
- **Wire up Current.** Run Copper Trace from a Lever to a Lamp. Add a Relay to delay the signal or use Sticky Pistons to open a hidden door.
- **Cross into the Hollowdeep.** Light a frame of Lumite Blocks with Ember Flint. Beyond the portal, search for Skyshard Ore among Glowcap forests and magma seas.
- **Bring friends.** Host a multiplayer world on your own server and chat as you build.

Open **Settings → Access** for directional subtitles, reduced motion and a high-contrast interface. Under **Video**, try distant terrain (LOD) in a local Overworld above 12 chunks, or switch on post-processing effects such as bloom and god rays.

## Gallery

| Main menu | Sunset with bloom and god rays |
| --- | --- |
| ![The menu over a rotating landscape](docs/readme/menu.png) | ![The sun low over the Overworld](docs/readme/sunset.png) |
| **Wayfarer Hamlet** | **The Hollowdeep** |
| ![Houses around the hamlet well](docs/readme/hamlet.png) | ![Glowcaps and a lavafall](docs/readme/hollowdeep.png) |
| **Underground** | **Current** |
| ![Lumite Ore and lava in a cave](docs/readme/cave.png) | ![A powered circuit lights a Lamp](docs/readme/current.png) |

![Crafting an iron pickaxe at the Workbench](docs/readme/crafting.png)

## Controls

| Default | Action |
| --- | --- |
| W A S D · Mouse | Move · Look around |
| Left Ctrl or double-tap W | Sprint forward |
| Space · Left Shift | Jump or swim up · Sneak |
| Double-tap Space in Creative | Toggle flight, then use Space to rise and Left Shift to descend |
| Left click · Right click | Attack or hold to mine · Use or place |
| Middle click in Creative | Pick the targeted block |
| 1–9 or mouse wheel | Select a hotbar slot |
| E | Open inventory and personal crafting |
| Q · Ctrl+Q | Drop one item · Drop the stack |
| T · / | Chat · Start a singleplayer command |
| Hold Tab in multiplayer | Show the player list |
| F2 · F3 · F5 | Save a screenshot · Toggle overlay with `?debug=1` · Cycle camera views |
| Esc | Pause or go back |

## Run locally

Use Node.js 22.12 or newer and npm. From the project directory, install the dependencies and start the development server.

```sh
npm ci
npm run dev
```

Open the URL Vite prints. To try the production build, stop the development server and run the following command.

```sh
npm run build && npm run preview
```

## Multiplayer

After `npm ci`, start the self-hosted server in a separate terminal.

```sh
npm run server
```

Choose **Multiplayer**, enter a **Player name** and **Server address**, then select **Connect**. On the same computer, use `ws://localhost:3001`. The default world lives in `worlds/default`.

The hosted HTTPS page requires `wss://` for remote servers. Put the server behind a TLS reverse proxy that forwards WebSocket upgrades and share its secure address, such as `wss://play.example.org`. The menu allows plain `ws://` on loopback (`localhost`, `127.0.0.1` or `[::1]`).

## Technology

BlockCraft uses TypeScript and a custom WebGL2 renderer. Web Workers generate, light and mesh terrain. IndexedDB stores singleplayer worlds in your browser.

Code generates every texture and synthesizes every sound with Web Audio. Once its own bundle loads, the game makes no runtime network requests in singleplayer. Multiplayer adds a WebSocket connection to the server you choose.

The runtime libraries are `gl-matrix` for math and `ws` on the server. Vite builds the game, Vitest runs unit tests and Playwright drives Chromium. To capture the gallery locally, install Chromium with `npx playwright install chromium` and run `npm run readme:shots`.

## How it was built

AI coding agents built BlockCraft task by task from [SPEC.md](SPEC.md) under the rules in [AGENTS.md](AGENTS.md). Automated tests on CI verified each task. The [handoffs](progress/) and [design decisions](decisions/) document the work.

## License

[MIT](LICENSE)
