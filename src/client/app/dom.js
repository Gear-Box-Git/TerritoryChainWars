/**
 * Creates an element. `props` holds attributes, `on...` listeners, `class`,
 * `text`, `data` (data attributes) and plain properties such as `value`.
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'data') Object.assign(el.dataset, value);
    else if (key === 'value' || key === 'checked' || key === 'disabled' || key === 'hidden') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

const PATHS = {
  expand: '<rect x="3" y="7" width="10" height="10" rx="1.5"/><path d="M16 12h5m-2.5-2.5L21 12l-2.5 2.5"/>',
  charge: '<circle cx="12" cy="12" r="8"/><path d="M12 8.5v7M8.5 12h7"/>',
  fortify: '<path d="M12 3l7.5 2.8v5.4c0 4.6-3 7.9-7.5 9.8-4.5-1.9-7.5-5.2-7.5-9.8V5.8z"/>',
  attack: '<path d="M5 5l11 11M19 5L8 16M4.5 15.5l4 4M19.5 15.5l-4 4"/>',
  smart: '<path d="M6 3l12 9-5.5 1L16 20l-3 1.2-3.2-6.8L6 18z"/>',
  undo: '<path d="M8 5L4 9l4 4M4 9h10a5.5 5.5 0 010 11H9"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M11 5l-7 7 7 7M4 12h16"/>',
  shuffle: '<path d="M3 7h4l9 10h5M3 17h4l2.5-2.8M13.5 9.8L16 7h5M18.5 4.5L21 7l-2.5 2.5M18.5 14.5L21 17l-2.5 2.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 5V4H4v12h1"/>',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = PATHS[name];
  return svg;
}

export function button(label, { iconName, variant = '', ...props } = {}) {
  return h(
    'button',
    { type: 'button', ...props, class: `button ${variant} ${props.class ?? ''}`.trim() },
    iconName && icon(iconName),
    h('span', { text: label }),
  );
}

/** Radio buttons that look like one control. `options` is `[value, label][]`. */
export function segmented(name, legend, options, value, onchange) {
  return h(
    'fieldset',
    { class: 'segmented' },
    h('legend', { text: legend }),
    h(
      'div',
      { class: 'segments' },
      options.map(([v, label]) =>
        h(
          'label',
          {},
          h('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => onchange(v) }),
          h('span', { text: label }),
        ),
      ),
    ),
  );
}

export function field(label, input, hint) {
  const id = input.id || `field-${(field.count = (field.count ?? 0) + 1)}`;
  input.id = id;
  if (hint) input.setAttribute('aria-describedby', `${id}-hint`);
  return h(
    'div',
    { class: 'field' },
    h('label', { for: id, text: label }),
    input,
    hint && h('p', { class: 'hint', id: `${id}-hint`, text: hint }),
  );
}
