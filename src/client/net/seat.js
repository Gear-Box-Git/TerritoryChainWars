// The seat survives a page reload in sessionStorage, which belongs to one window: two
// windows on one PC can hold two seats. Without storage a reload just loses the seat.
const KEY = 'tcw.seat';

export function readSeat() {
  try {
    const { code, token, online } = JSON.parse(sessionStorage.getItem(KEY)) ?? {};
    return typeof code === 'string' && typeof token === 'string' ? { code, token, online: online === true } : null;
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

// The host of an internet match also keeps the match itself, which lives in their page.
const TABLE_KEY = 'tcw.table';

export function readTable() {
  try {
    const table = JSON.parse(sessionStorage.getItem(TABLE_KEY));
    return table?.room?.seats && typeof table.brokerToken === 'string' ? table : null;
  } catch {
    return null;
  }
}

export function writeTable(table) {
  try {
    if (table) sessionStorage.setItem(TABLE_KEY, JSON.stringify(table));
    else sessionStorage.removeItem(TABLE_KEY);
  } catch {
    // A reload ends the match then.
  }
}
