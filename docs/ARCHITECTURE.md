# Architecture

Plain JavaScript ES modules, no framework. The browser loads the source files as they are; a build step exists only for the Windows program.

```
src/engine/   Rules, and the tables where two players meet. No I/O. Shared by the browser and the server.
src/client/   The game in the browser.
  index.html
  app/        Screens, HUD, input, local matches, settings
  ai/         Computer opponent, also used by the balance simulator
  render/     Board drawing and animation (canvas)
  audio/      Synthesised sound (Web Audio)
  net/        LAN and internet matches
  styles/     CSS
  assets/     Fonts, icon
src/server/   HTTP and WebSocket server, LAN discovery, launcher
tools/        Balance simulator, Windows build
test/         node:test suites; test/e2e has browser scripts
```

The server serves `src/client` at `/client/` and `src/engine` at `/engine/`, and redirects `/` to `/client/`. The client imports the engine through relative paths (`../../engine/index.js`). Nothing is loaded from the internet: the game must work on an offline LAN. Only an internet match contacts outside services.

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

A match in progress: local, LAN or internet. All kinds extend `EventTarget` and look the same to the match screen.

```js
session.kind         // 'local' | 'lan' | 'online'
session.state        // current GameState
session.you          // 1 or 2 against another PC; your side against the computer; 0 when two people share a PC
session.names        // [null, 'Blue name', 'Red name']
session.score        // [null, blueWins, redWins] for this series
session.clock        // TurnClock of the current turn, or null without a turn limit
session.canAct()     // true if someone at this PC may act now
session.send(action) // Promise<{ ok, code?, message? }>
session.computer     // local only: null, or { player, level }
session.canUndo()    // against another PC: always false
session.undo()       // Promise<{ ok }>
session.rematch()    // the starting player alternates
session.leave()
```

Events (`CustomEvent`, payload in `detail`):

- `start` `{ state }`: a match began, a rematch included.
- `update` `{ action, events, state, timeUp }`: an action was played. `timeUp` marks a turn that the turn limit ended.
- `sync` `{ state }`: show this state without animation (undo, reconnect).
- `peer` `{ connected, rematch, left }`: status of the opponent on another PC.
- `link` `{ connected }`: this PC's own connection to the host.
- `closed` `{ message }`: the match cannot go on.

`src/client/app/local-session.js` exports `LocalSession`. Against the computer it has two more members: `computerToMove`, and `computerAction()`, a promise of its next action. The match screen asks for the action once the board has come to rest and plays it with `send`, so the computer never runs ahead of the animation and stops while a menu is open.

### Countdowns

`src/engine/clock.js` has `TurnClock`, a countdown that can be paused and sent as JSON. There are two countdowns:

- **Turn limit** (`options.turnLimit`, in seconds). For a match between two PCs, `Rooms` keeps the clock and ends the turn, so both players see the same time and neither can stretch it. The clock stands still while the player whose turn it is has no connection. For a match on one PC the match screen runs `session.clock`, which stops while a menu is open or the window is hidden. The computer has no clock.
- **Nothing left to do**. When the current player has no legal move, the match screen of that player counts 5 seconds from the moment the board is at rest, then sends `end`. The opponent's screen shows the same countdown but sends nothing.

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

### Internet matches

`src/client/net/internet.js` exports `canPlayOnline()`, `hostOnline({ name, options })`, `joinOnline({ code, name })`, `resumeOnline()` and `spacedCode(code)`. The promises of the host, join and resume functions give the same `Lobby` as on a LAN, with `online` set.

The host's page runs the `Rooms` that the server runs for a LAN match (`src/engine/rooms.js`). The host talks to it inside the page; the guest talks to it over a WebRTC data channel. `PeerSocket` in `peer.js` makes that channel look like a WebSocket, so `Link`, `Lobby` and the message protocol are the same for both kinds of match. The guest's page redials when the connection drops. The host's page keeps the room in `sessionStorage`, so it survives a reload.

`broker.js` holds the addresses of the outside services. The game code is the host's name at the PeerJS broker, which passes one offer and one answer and hangs up on messages that do not look like those of the PeerJS library. There is no relay (TURN), so networks that block direct connections cannot play. To use another broker, change `SERVICE` there and the Content-Security-Policy in `src/server/app.js`.

Each player runs their own copy of the game. Raise `VERSION` in `internet.js` whenever the messages or the rules change; unequal versions refuse to meet.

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

A petri dish under a microscope. Two bacterial colonies, blue and rose, grow over pale agar in a glass dish on a mint bench. Cells of one side flow together inside a single membrane. Energy is nuclei: solid dots, with empty rings for the room that is left. A cell that one more nucleus would burst has golden, trembling nuclei and an amber ring. Explosions are cell division: daughter cells squeeze into the neighbours.

| On the board | Drawn as |
| --- | --- |
| Base | White mother cell with flagella and a star |
| Resource node | Amber sugar crystals |
| Fortress | Violet hexagon with a rook |
| Fortification | Violet capsule, double at level 2 |
| Blocked | White antibiotic disc with a clear zone |
| Supply | Pale threads between cells |
| Cut off | Grey body with a broken link |

Shapes are round and soft, with outlines in place of heavy shadows. Violet is for controls and fortification, amber for energy and warnings, blue and rose for ownership only.

Headings are Comfortaa and body text is Nunito, both bundled as woff2. CSS custom properties in `styles/tokens.css` are the source for colours; `render/theme.js` holds the canvas equivalents.

| Token | Value |
| --- | --- |
| `--table` / `--table-raised` | `#cfe9e4` / `#f3fcfa` |
| `--agar` | `#f3e6ad` |
| `--ink` / `--ink-soft` | `#1b3a38` / `#46625f` |
| `--accent` / `--on-accent` | `#7546ab` / `#ffffff` |
| `--blue` / `--blue-deep` / `--blue-pale` | `#1d6fb8` / `#0c3f78` / `#7cc4ea` |
| `--red` / `--red-deep` / `--red-pale` | `#c22f4d` / `#7a1030` / `#f79aa2` |
| `--on-own` | `#ffffff` (text on `--own` and `--own-deep`) |
| `--amber` | `#ffc02e` (energy, resources, warnings) |
