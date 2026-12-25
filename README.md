# Territory Chain Wars

A strategy game for two players. Take ground, feed it energy, and set off chain reactions that run all the way to the enemy base. Play on one PC, or on two PCs over a local network.

![A match in progress](docs/images/match.png)

## Play on Windows

1. Get `TerritoryChainWars.exe`. Every run of the [Build workflow](../../actions/workflows/build.yml) has it attached under Artifacts.
2. Open it. There is nothing to install, and it needs no internet connection.
3. The program is not signed, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**.

The game opens in its own window. A small text window stays open behind it; closing that one stops the game.

### Two PCs

1. On the first PC, choose **Host a LAN game**. If Windows asks about network access, allow it for private networks.
2. On the second PC, open the game, choose **Join a LAN game** and pick the match from the list.

The second PC can also do without the program: open the address shown on the host's screen in any browser. If the match is not in the list, enter that address by hand. Both PCs must be on the same network.

## Rules in short

Each turn gives you three action points. Unused ones are lost.

| Action | Action points | Resources | What it does |
| --- | --- | --- | --- |
| Expand | 1 | 1 | Take a neutral cell next to one of your supplied cells |
| Charge | 1 | 1 | Add an orb to one of your cells |
| Fortify | 2 | 2 | Raise a cell's capacity by one, twice at most |
| Attack | 2 | 2 | Remove an orb from an enemy cell next to one of your supplied cells. At zero you capture it |

- A cell that reaches its capacity explodes. It sends one orb to every neighbour and captures them all, which can make them explode too.
- An explosion that reaches the enemy base captures it and wins the match. Bases cannot be attacked directly.
- Cells must be linked to your base to expand, attack or bring in resources.
- Your base and each supplied resource node give one resource per turn. The first player gets no income on the opening turn, and the second player gets two extra on theirs, which evens out the advantage of moving first.

The game has an interactive tutorial and a full rules page.

## Controls

Click a neutral cell to expand, your own to charge, an enemy cell to attack. Right-click your own cell to fortify.

| Key | Action |
| --- | --- |
| Arrow keys, Enter | Move over the board, act |
| 1 to 4 | Choose expand, charge, fortify or attack |
| F | Fortify the current cell |
| E | End turn |
| U | Undo (shared PC only) |
| Esc | Back to automatic choice, or menu |

## Development

Needs Node.js 22 or newer.

```
npm install
npm start           # run from source
npm test
npm run build:win   # dist/TerritoryChainWars.exe
npm run build:web   # dist/territory-chain-wars.html, one file for shared-PC play
node tools/sim.js --games 100 --map all --jobs 3   # bot matches, for map balance
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Pushing a tag such as `v1.0.0` publishes a release with the Windows program.
