// The seat survives a page reload in sessionStorage, which belongs to one window: two
// windows on one PC can hold two seats. Without storage a reload just loses the seat.
const KEY = 'tcw.seat';

export function readSeat() {
  try {
    const { code, token } = JSON.parse(sessionStorage.getItem(KEY)) ?? {};
    return typeof code === 'string' && typeof token === 'string' ? { code, token } : null;
  } catch {
    return null;
  }
}

export function writeSeat(seat) {
  try {
    if (seat) sessionStorage.setItem(KEY, JSON.stringify(seat));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Not remembered.
  }
}
