// A player who joins another PC lands on that PC's copy of the page. The link
// that brought them holds their name, the way back and, if they knew it, the game code.

const HOME_KEY = 'tcw.home';

/** Accepts only a link to a server on the player's own PC. Returns its origin, or null. */
export function cleanHome(raw) {
  try {
    const url = new URL(raw);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    return url.protocol === 'http:' && local && url.port ? `${url.origin}/` : null;
  } catch {
    return null;
  }
}

/** Reads an invitation from the address bar and clears it from there. */
export function joinLink(href = location.href) {
  const params = new URL(href).searchParams;
  if (!params.has('join') && !params.has('home')) return null;
  try {
    history.replaceState(null, '', location.pathname);
  } catch {
    // Not possible on some embedded pages. The parameters then stay visible.
  }
  return { code: params.get('join'), name: params.get('name') ?? '', home: cleanHome(params.get('home')) };
}

export function rememberHome(home) {
  try {
    if (home) sessionStorage.setItem(HOME_KEY, home);
    else sessionStorage.removeItem(HOME_KEY);
  } catch {
    // The way back is then simply not offered after a reload.
  }
}

export function homeLink() {
  try {
    const home = cleanHome(sessionStorage.getItem(HOME_KEY));
    return home && new URL(home).origin !== location.origin ? home : null;
  } catch {
    return null;
  }
}
