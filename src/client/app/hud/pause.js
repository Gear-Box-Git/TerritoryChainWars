import { button, h } from '../dom.js';
import { confirmButton, openDialog } from '../screens/parts.js';
import { possessive } from '../wording.js';

export function openPause(app, session, { onResign, onLeave }) {
  const { state, names, you } = session;
  const remote = session.kind !== 'local';
  const loser = you || state.current;
  // A dialog opened from here returns here, so closing it does not drop the player into the match.
  const detour = (open) => () => {
    dialog.close();
    open({ onclose: () => openPause(app, session, { onResign, onLeave }) });
  };
  const leave = () => {
    dialog.close();
    onLeave();
  };
  const dialog = openDialog(remote ? 'Menu' : 'Paused', {
    className: 'pause',
    body: [
      button('Back to the match', { variant: 'primary', autofocus: true, onclick: () => dialog.close() }),
      button('How to play', { onclick: detour((options) => app.openGuide(options)) }),
      button('Settings', { onclick: detour((options) => app.openSettings(options)) }),
      !state.result &&
        confirmButton(you ? 'Resign' : `Resign for ${names[loser]}`, 'Press again to resign', () => {
          dialog.close();
          onResign();
        }),
      remote && !state.result
        ? confirmButton('Leave match', `Press again to leave ${possessive(names[3 - you])} match`, leave)
        : button('Main menu', { onclick: leave }),
      h('p', {
        class: 'hint',
        text: remote
          ? 'The match goes on while this menu is open. If you leave, it ends.'
          : state.result ? '' : 'This match is saved on this PC. You can continue it from the main menu.',
      }),
    ],
  });
  return dialog;
}
