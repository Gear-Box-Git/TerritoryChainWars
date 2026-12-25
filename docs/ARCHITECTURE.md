# Architecture

Plain JavaScript ES modules, no framework. The browser loads the source files as they are; a build step exists only for the Windows program.

```
src/engine/   Rules. Pure, no I/O. Shared by the browser and the server.
src/client/   The game in the browser.
  index.html
  app/        Screens, HUD, input, local matches, settings
  ai/         Computer opponent, also used by the balance simulator
  render/     Board drawing and animation (canvas)
  audio/      Synthesised sound (Web Audio)
  net/        LAN matches
  styles/     CSS
  assets/     Fonts, icon
src/server/   HTTP and WebSocket server, LAN discovery, launcher
tools/        Balance simulator, Windows build
test/         node:test suites; test/e2e has browser scripts
```

The server serves `src/client` at `/client/` and `src/engine` at `/engine/`, and redirects `/` to `/client/`. The client imports the engine through relative paths (`../../engine/index.js`). Nothing is loaded from the internet: the game must work on an offline LAN.

## Engine

`src/engine/index.js` exports everything. State is plain JSON and read-only to callers. See the typedefs in `game.js` and `board.js`.

- `createGame(options, first)` returns a state.
- `applyAction(state, action, player)` returns `{ ok: true, state, events }` or `{ ok: false, code, message }`. It is pure, so it also gives the forecast of a move.
- `whyIllegal`, `legalTargets(state, type)`, `hasMoves`, `summarise(state, player)`, `incomeOf`, `neighbours`.
- `MAPS`, `mapFor(options)`, `cleanOptions(raw)`, `RANDOM_MAP_ID`, `RANDOM_SIZES`.

Actions are `{ type, index }`, with `type` one of `expand`, `charge`, `fortify`, `attack`, `end`, `resign`. A cell's index is `y * width + x`. Players are 1 (Blue) and 2 (Red).

### Events

`applyAction` lists what happened, in order:

| `t` | Fields | Meaning |
| --- | --- | --- |
| `expand` | `index, player` | Neutral cell taken, with one orb |
| `charge` | `index, player, energy` | Orb added; `energy` is the new amount |
| `fortify` | `index, player, fort, capacity` | New level and capacity |
| `attack` | `index, from, player, captured, energy` | `from` is the attacking cell; `energy` is the new amount |
| `explode` | `index, wave, player, energy, to[]` | `energy` is what stays behind. Each `to` is `{ index, energy, from, capacity }`: the receiver's new energy, its previous owner and its new capacity. The receiver now belongs to `player`; if `from` was another owner its `fort` is now 0 |
| `supply` | `cut[], linked[]` | Cells that lost or regained their link to base without changing owner |
| `turn` | `player, turn, round, income` | A new turn began |
| `over` | `winner, reason` | `reason` is `base`, `resign` or `limit`; winner 3 is a draw |

Explosions with the same `wave` animate together. Waves are consecutive from 0.

## Client interfaces

### Session

A match in progress, local or LAN. Both kinds extend `EventTarget` and look the same to the match screen.

```js
session.kind         // 'local' | 'lan'
session.state        // current GameState
session.you          // 1 or 2 on LAN; your side against the computer; 0 when two people share a PC
session.names        // [null, 'Blue name', 'Red name']
session.score        // [null, blueWins, redWins] for this series
session.canAct()     // true if someone at this PC may act now
session.send(action) // Promise<{ ok, code?, message? }>
session.computer     // local only: null, or { player, level }
session.canUndo()    // LAN: always false
session.undo()       // Promise<{ ok }>
session.rematch()    // the starting player alternates
session.leave()
```

Events (`CustomEvent`, payload in `detail`):

- `start` `{ state }`: a match began, a rematch included.
- `update` `{ action, events, state }`: an action was played.
- `sync` `{ state }`: show this state without animation (undo, reconnect).
- `peer` `{ connected, rematch, left }`: LAN opponent status.
- `link` `{ connected }`: this PC's own connection to the host.
- `closed` `{ message }`: the match cannot go on.

`src/client/app/local-session.js` exports `LocalSession`. Against the computer it has two more members: `computerToMove`, and `computerAction()`, a promise of its next action. The match screen asks for the action once the board has come to rest and plays it with `send`, so the computer never runs ahead of the animation and stops while a menu is open.

`src/client/net/lan.js` exports the LAN API:

```js
hostGame({ name, options })           // Promise<Lobby>
joinGame({ code, name })              // Promise<Lobby>, on the server that served this page
resumeGame()                          // Promise<Lobby|null>, after a page reload
listGames()                           // Promise<{ here: Game[], network: Game[] }>
serverInfo()                          // Promise<{ urls: string[], lan: boolean, name: string }>
remoteJoinUrl(hostAddressOrGame, { name, code }) // URL of the same page on another PC's server
// Game: { code, host, mapId, mapName, url }
// Lobby extends EventTarget: { code, urls, you, options, session|null, cancel() },
//   events 'ready' { session }, 'closed' { message }
```

A player who joins another PC moves their window to the host's own page. Both players then run the host's copy, so versions always match.

### Computer opponent

`src/client/ai/planner.js` searches: it builds whole turns action by action, keeps the best few at each step (`width`), and checks the best finished turns (`keep`) against the enemy's best answer (`reply`). `src/client/ai/levels.js` lists the levels, which differ in those numbers and in how much random error is added. The searches are generators, so a page can think in slices of a few milliseconds and stay responsive.

### BoardView

`src/client/render/board-view.js`:

```js
const view = new BoardView(canvas, { settings, onCue });
view.setState(state)             // show at once, cancel any animation
view.play(events, state)         // Promise; animates events, then settles on state. Calls queue up
view.skip()                      // finish running and queued animation now
view.busy                        // animation running
view.setOverlay({ targets, dim, focus, forecast, perspective })
view.setSettings(settings)
view.cellAt(clientX, clientY)    // index or -1
view.cellRect(index)             // { x, y, width, height } in CSS pixels relative to the canvas
view.resize()
view.destroy()
drawMapThumbnail(canvas, map)    // map from mapFor(options)
```

Overlay: `targets` is `[{ index, type }]` with an action type; `dim` shades every cell that is not a target; `focus` is the hovered or keyboard cell index, or -1; `forecast` is `{ events, state }` of the move under the pointer, or null.

`onCue(name, detail)` fires in time with the animation. The audio engine takes the same names: `expand`, `charge`, `fortify`, `attack`, `capture`, `explode` (`{ wave, count }`), `cut`, `turn` (`{ player }`), `victory`, `defeat`, `draw`. The app also uses `click`, `hover`, `error`, `join`.

### AudioEngine

`src/client/audio/audio.js`: `new AudioEngine()`, `unlock()` on the first user gesture, `play(name, detail)`, `setVolumes({ effects, music })` from 0 to 1, `startMusic()`, `stopMusic()`.

### Settings

`src/client/app/settings.js` keeps one object in `localStorage`:

```js
{ effects: 0.7, music: 0.35, speed: 1, reducedMotion: false, patterns: false, forecast: true }
```

`speed` multiplies animation speed. `patterns` adds shapes to both sides' cells, for players who cannot tell the colours apart.

## Look

A war-room table: a deep green-black table surface, tiles of pale stone, and enamel in cobalt blue and vermilion red. Energy orbs are glass beads lit from inside. Pieces have weight and cast soft shadows. Colour is saved for ownership, energy and danger. Avoid the usual neon-on-black science fiction look, gradients on text and glassy cards.

Headings are Barlow Condensed and body text is Barlow, both bundled as woff2. CSS custom properties in `styles/tokens.css` are the source for colours; `render/theme.js` holds the canvas equivalents.

| Token | Value |
| --- | --- |
| `--table` | `#16211d` |
| `--table-raised` | `#1f2d28` |
| `--line` | `#35463f` |
| `--stone` | `#d9d4c5` |
| `--stone-dim` | `#a9a697` |
| `--ink` | `#f1ede1` |
| `--ink-soft` | `#b4bcb2` |
| `--blue` / `--blue-deep` / `--blue-pale` | `#2f6fd6` / `#1b4390` / `#a9c8f7` |
| `--red` / `--red-deep` / `--red-pale` | `#d8452e` / `#8e2719` / `#f8b8a8` |
| `--amber` | `#f2b13c` (energy, resources, warnings) |
