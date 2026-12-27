# Territory Chain Wars

A strategy game for one or two players. Take ground, feed it energy, and set off chain reactions that run all the way to the enemy base. Play against the computer, with a friend on one PC, on two PCs over a local network, or over the internet.

![A match in progress](docs/images/match.png)

## Play on Windows

1. Download `TerritoryChainWars.exe` from the [latest release](../../releases/latest).
2. Open it. There is nothing to install, and it needs no internet connection unless you play over the internet.
3. The program is not signed, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**.

The game opens in its own window. A small text window stays open behind it; closing that one stops the game.

### On your own

Choose **Play the computer**. It has three levels and always plays by the same rules as you, with no extra resources:

- **Easy** plays one move at a time and often misjudges. Start here.
- **Medium** plans its whole turn and looks at your best answer.
- **Hard** weighs many more plans and answers.

You can play Blue and move first, or Red and move second. The match is saved, so you can stop and continue it later.

### Over the internet

1. One player chooses **Play over the internet**, then **Set up a match**, and sends the code they get to the other player.
2. The other player chooses **Play over the internet** and enters the code.

Both players need the same version of the game. The two PCs connect directly, so each can see the other's internet address. The host keeps the game window open, because the match runs there. If the connection drops, the match waits five minutes for the guest to return.

Two outside services help the PCs find each other, both free and without an account: the public broker of [PeerJS](https://peerjs.com/server/cloud), and STUN servers of Google and Cloudflare. No moves pass through them. Some networks, mostly mobile and company ones, do not allow direct connections. The game says so when that happens; try another network then.

### Two PCs on one network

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
- When you have nothing left to do, a 5 second countdown ends your turn. A turn timer for the whole turn (30 to 120 seconds) can be switched on when you set up a match.

The game has an interactive tutorial and a full rules page.

## Controls

Click a neutral cell to expand, your own to charge, an enemy cell to attack. Right-click your own cell to fortify.

| Key | Action |
| --- | --- |
| Arrow keys, Enter | Move over the board, act |
| 1 to 4 | Choose expand, charge, fortify or attack |
| F | Fortify the current cell |
| E | End turn |
| U | Undo (not against a player on another PC) |
| Esc | Back to automatic choice, or menu |

## Development

Needs Node.js 22 or newer.

```
npm install
npm start           # run from source
npm test
npm run build:win   # dist/TerritoryChainWars.exe
npm run build:web   # dist/territory-chain-wars.html, one file, everything but LAN play
node tools/sim.js --games 100 --map all --jobs 3   # bot matches, for map balance
node tools/sim.js --bots hard,medium                 # compare levels of the computer opponent
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). To publish a release with the Windows program, raise `version` in `package.json` and merge to main.
