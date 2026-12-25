import { MAPS, RANDOM_MAP_ID, RANDOM_SIZES, cleanOptions, mapFor } from '../../../engine/index.js';
import { hostGame } from '../../net/lan.js';
import { drawMapThumbnail } from '../../render/board-view.js';
import { button, field, h, segmented } from '../dom.js';
import { MAX_NAME, cleanName } from '../local-session.js';
import { readStored, writeStored } from '../storage.js';
import { screenHead } from './parts.js';

const KEY = 'tcw.setup';
const ROUND_LIMITS = [0, 30, 50, 80];
const newSeed = () => Math.floor(Math.random() * 1e6);

/** The choices made last time, or sensible ones. */
function remembered() {
  const raw = readStored(KEY) ?? {};
  const options = cleanOptions(raw.options);
  return {
    mapId: options?.mapId ?? MAPS[0].id,
    seed: options?.seed ?? newSeed(),
    size: options?.size ?? 12,
    roundLimit: ROUND_LIMITS.includes(options?.roundLimit) ? options.roundLimit : 0,
    names: [null, cleanName(raw.names?.[1], ''), cleanName(raw.names?.[2], '')],
  };
}

export const rememberedName = () => remembered().names[1];

export function rememberName(name) {
  writeStored(KEY, { ...readStored(KEY), names: [null, name, remembered().names[2]] });
}

/** Match setup for one shared PC (`mode: 'local'`) or for hosting (`mode: 'lan'`). */
export function setupScreen(app, { mode }) {
  const lan = mode === 'lan';
  const setup = remembered();
  const options = () => {
    const { mapId, seed, size, roundLimit } = setup;
    return cleanOptions(mapId === RANDOM_MAP_ID ? { mapId, seed, size, roundLimit } : { mapId, roundLimit });
  };

  const preview = h('canvas', { class: 'preview-map', role: 'img', 'aria-label': 'Map preview' });
  const previewName = h('h2');
  const previewText = h('p', { class: 'hint' });
  const randomThumb = h('canvas', { 'aria-hidden': 'true' });
  const seedInput = h('input', {
    type: 'text',
    inputmode: 'numeric',
    maxlength: 10,
    autocomplete: 'off',
    value: String(setup.seed),
    oninput() {
      const digits = seedInput.value.replace(/\D/g, '');
      if (digits !== seedInput.value) seedInput.value = digits;
      setup.seed = Math.min(Number(digits), 0xffffffff);
      refresh();
    },
  });
  const randomTools = h(
    'div',
    { class: 'random-tools' },
    segmented('size', 'Board size', RANDOM_SIZES.map((n) => [n, `${n} by ${n}`]), setup.size, (n) => {
      setup.size = n;
      refresh();
    }),
    h(
      'div',
      { class: 'seed-row' },
      field('Map number', seedInput, 'The same number always gives the same map.'),
      button('New map', {
        iconName: 'shuffle',
        onclick() {
          setup.seed = newSeed();
          seedInput.value = String(setup.seed);
          refresh();
        },
      }),
    ),
  );

  const middle = h('div', { class: 'setup-preview' }, preview, h('div', { class: 'preview-text' }, previewName, previewText), randomTools);

  function refresh() {
    const random = setup.mapId === RANDOM_MAP_ID;
    middle.classList.toggle('with-tools', random);
    drawMapThumbnail(preview, mapFor(options()));
    drawMapThumbnail(randomThumb, mapFor({ mapId: RANDOM_MAP_ID, seed: setup.seed, size: setup.size }));
    const map = MAPS.find((m) => m.id === setup.mapId);
    previewName.textContent = random ? 'Random map' : map.name;
    previewText.textContent = random ? 'Drawn from a number. Both players always get the same ground.' : map.blurb;
    randomTools.hidden = !random;
  }

  const card = (id, name, canvas) =>
    h(
      'label',
      { class: 'map-card' },
      h('input', {
        type: 'radio',
        name: 'map',
        value: id,
        checked: id === setup.mapId,
        onchange() {
          setup.mapId = id;
          refresh();
        },
      }),
      canvas,
      h('span', { text: name }),
    );
  const thumbs = MAPS.map((map) => [map, h('canvas', { 'aria-hidden': 'true' })]);

  const nameInput = (player, label, placeholder) => {
    const input = h('input', {
      type: 'text',
      maxlength: MAX_NAME,
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder,
      value: setup.names[player],
      oninput: () => (setup.names[player] = cleanName(input.value, '')),
    });
    return h('div', { class: 'name-field', data: { player } }, field(label, input));
  };

  const error = h('p', { class: 'notice', role: 'alert', hidden: true });
  const start = h(
    'button',
    { type: 'submit', class: 'button primary large' },
    h('span', { text: lan ? 'Open the game' : 'Start match' }),
  );

  const el = h(
    'main',
    { class: 'page' },
    screenHead(app, lan ? 'Host a LAN game' : 'Play on this PC'),
    h(
      'form',
      {
        class: 'setup',
        async onsubmit(event) {
          event.preventDefault();
          writeStored(KEY, { options: options(), names: setup.names });
          if (!lan) return app.startLocal({ options: options(), names: setup.names });
          start.disabled = true;
          error.hidden = true;
          try {
            app.enterLobby(await hostGame({ name: setup.names[1] || 'Blue', options: options() }), { fresh: true });
          } catch (problem) {
            error.textContent = problem.message;
            error.hidden = false;
            start.disabled = false;
          }
        },
      },
      h(
        'fieldset',
        { class: 'setup-maps' },
        h('legend', { text: 'Map' }),
        h('div', { class: 'map-grid' }, thumbs.map(([map, canvas]) => card(map.id, map.name, canvas)), card(RANDOM_MAP_ID, 'Random', randomThumb)),
      ),
      middle,
      h(
        'div',
        { class: 'setup-side' },
        h('h2', { text: lan ? 'You' : 'Players' }),
        nameInput(1, lan ? 'Your name' : 'Blue, moves first', 'Blue'),
        !lan && nameInput(2, 'Red', 'Red'),
        lan && h('p', { class: 'hint', text: 'You play Blue and move first. In a rematch the other player moves first.' }),
        segmented('limit', 'Round limit', ROUND_LIMITS.map((n) => [n, n ? String(n) : 'None']), setup.roundLimit, (n) => {
          setup.roundLimit = n;
        }),
        h('p', { class: 'hint', text: 'With a limit, the player with the most supplied cells wins when the rounds run out.' }),
        error,
        start,
      ),
    ),
  );

  return {
    el,
    title: lan ? 'Host a LAN game' : 'Match setup',
    ready() {
      for (const [map, canvas] of thumbs) drawMapThumbnail(canvas, mapFor({ mapId: map.id }));
      refresh();
    },
  };
}
