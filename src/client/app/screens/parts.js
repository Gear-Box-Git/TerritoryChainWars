import { button, h } from '../dom.js';

/** Back button and title at the top of a screen. */
export function screenHead(app, title, { back = () => app.show('menu') } = {}) {
  return h(
    'header',
    { class: 'screen-head' },
    button('Back', { iconName: 'back', variant: 'quiet', onclick: back }),
    h('h1', { text: title }),
  );
}

/** A modal dialog with a title and a close button. It removes itself once closed. */
export function openDialog(title, { className = '', body, onclose }) {
  const dialog = h(
    'dialog',
    { class: className, 'aria-labelledby': 'dialog-title' },
    h(
      'header',
      { class: 'dialog-head' },
      h('h2', { id: 'dialog-title', text: title }),
      button('Close', { iconName: 'close', class: 'icon-button', onclick: () => dialog.close() }),
    ),
    h('div', { class: 'dialog-body' }, body),
  );
  const close = dialog.querySelector('.icon-button');
  close.setAttribute('aria-label', 'Close');
  close.querySelector('span').remove();
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    onclose?.();
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/** A button that acts only when pressed twice, so nothing is lost by a slip. */
export function confirmButton(label, sureLabel, onconfirm, props = {}) {
  let armed = 0;
  const el = button(label, {
    ...props,
    onclick() {
      if (armed) {
        clearTimeout(armed);
        onconfirm();
        return;
      }
      el.classList.add('armed');
      el.querySelector('span').textContent = sureLabel;
      armed = setTimeout(() => {
        armed = 0;
        el.classList.remove('armed');
        el.querySelector('span').textContent = label;
      }, 4000);
    },
  });
  return el;
}
