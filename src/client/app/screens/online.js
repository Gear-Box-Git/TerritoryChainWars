import { joinOnline } from '../../net/internet.js';
import { button, field, h } from '../dom.js';
import { MAX_NAME, cleanName } from '../local-session.js';
import { screenHead } from './parts.js';
import { rememberName, rememberedName } from './setup.js';

/** Joins a friend's internet game by its code, or leads on to hosting one. */
export function onlineScreen(app, { error: firstError } = {}) {
  let stopped = false;

  const name = h('input', {
    type: 'text', maxlength: MAX_NAME, autocomplete: 'off', spellcheck: 'false', placeholder: 'Red', value: rememberedName(),
  });
  const code = h('input', {
    type: 'text', maxlength: 12, autocomplete: 'off', spellcheck: 'false', placeholder: 'BCD-FGH', class: 'code-input', required: true,
  });
  const problem = h('p', { class: 'notice', role: 'alert', hidden: true });
  const status = h('p', { class: 'hint', role: 'status' });
  const submit = h('button', { type: 'submit', class: 'button primary', text: 'Join game' });

  const say = (text) => {
    problem.textContent = text ?? '';
    problem.hidden = !text;
  };
  say(firstError);

  async function join(event) {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    say('');
    status.textContent = 'Connecting to your friend. This can take up to half a minute…';
    try {
      rememberName(cleanName(name.value, ''));
      const lobby = await joinOnline({ code: code.value, name: cleanName(name.value, 'Red') });
      if (stopped) return void lobby.cancel();
      app.audio.play('join');
      app.enterLobby(lobby);
    } catch (error) {
      say(error.message);
      submit.disabled = false;
    }
    status.textContent = '';
  }

  const el = h(
    'main',
    { class: 'page' },
    screenHead(app, 'Play over the internet', { back: () => app.goHome() }),
    h(
      'div',
      { class: 'online' },
      problem,
      h(
        'form',
        { class: 'online-card', onsubmit: join },
        h('h2', { text: 'Join a friend' }),
        h('p', { class: 'hint', text: 'Ask your friend for the code of their game.' }),
        field('Game code', code),
        field('Your name', name),
        submit,
        status,
      ),
      h(
        'section',
        { class: 'online-card' },
        h('h2', { text: 'Host a game' }),
        h('p', { class: 'hint', text: 'Choose the map, then send your friend the code you get.' }),
        button('Set up a match', { onclick: () => app.show('setup', { mode: 'online' }) }),
      ),
      h('p', {
        class: 'hint',
        text: 'Your two PCs connect directly, so each can see the other’s internet address. Play with people you trust.',
      }),
    ),
  );

  return {
    el,
    title: 'Play over the internet',
    ready: () => code.focus(),
    destroy() {
      stopped = true;
    },
  };
}
