import { h, segmented } from '../dom.js';
import { SPEEDS } from '../settings.js';
import { openDialog } from './parts.js';

export function openSettings(app, { onclose } = {}) {
  const { settings, audio } = app;

  const slider = (key, label, onpreview) => {
    const output = h('output', { text: `${Math.round(settings.values[key] * 100)}%` });
    const input = h('input', {
      type: 'range',
      id: `setting-${key}`,
      min: 0,
      max: 100,
      step: 5,
      oninput() {
        settings.set(key, Number(input.value) / 100);
        output.textContent = `${input.value}%`;
      },
      onchange: onpreview,
    });
    input.value = Math.round(settings.values[key] * 100);
    return h('div', { class: 'slider' }, h('label', { for: input.id, text: label }), output, input);
  };

  const toggle = (key, label, hint) =>
    h(
      'label',
      { class: 'switch' },
      h('span', {}, h('strong', { text: label }), h('span', { class: 'hint', text: hint })),
      h('input', {
        type: 'checkbox',
        role: 'switch',
        checked: settings.values[key],
        onchange: (event) => settings.set(key, event.target.checked),
      }),
    );

  const fullscreen =
    document.fullscreenEnabled &&
    h(
      'label',
      { class: 'switch' },
      h('span', {}, h('strong', { text: 'Full screen' }), h('span', { class: 'hint', text: 'F11 does the same.' })),
      h('input', {
        type: 'checkbox',
        role: 'switch',
        checked: Boolean(document.fullscreenElement),
        async onchange(event) {
          try {
            if (event.target.checked) await document.documentElement.requestFullscreen();
            else await document.exitFullscreen();
          } catch {
            event.target.checked = Boolean(document.fullscreenElement);
          }
        },
      }),
    );

  return openDialog('Settings', {
    onclose,
    body: [
      h('div', { class: 'group' }, slider('effects', 'Sound effects', () => audio.play('charge', {})), slider('music', 'Music')),
      h(
        'div',
        { class: 'group' },
        segmented('speed', 'Animation speed', SPEEDS, settings.values.speed, (v) => settings.set('speed', v)),
        toggle('reducedMotion', 'Reduce motion', 'Shows results without shaking, flying or flashing.'),
      ),
      h(
        'div',
        { class: 'group' },
        toggle('forecast', 'Show the result of a move', 'Point at a cell to see what will happen before you click.'),
        toggle('patterns', 'Patterns on cells', 'Marks each side with a shape as well as a colour.'),
        fullscreen,
      ),
    ],
  });
}
