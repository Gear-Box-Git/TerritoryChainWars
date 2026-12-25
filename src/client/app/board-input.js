/**
 * Pointer and keyboard input on a board canvas. It only reports which cell the
 * player means; what that does is up to the screen.
 *
 * - `size()`: a state, for its width and height. `home()`: where the keyboard cursor starts.
 * - `onFocus(index, via)`: the cell under the pointer or keyboard cursor, or -1.
 * - `onActivate(index, { secondary, via })`: a click, a second tap, or Enter.
 *
 * On touch the first tap on a cell only focuses it, so the player can see what
 * will happen before a second tap confirms it.
 */
export class BoardInput {
  focus = -1;
  #armed = -1;
  #pointer = 'mouse';
  #abort = new AbortController();

  constructor(canvas, view, { size, home, onFocus, onActivate }) {
    Object.assign(this, { canvas, view, size, home, onFocus, onActivate });
    const on = (type, fn) => canvas.addEventListener(type, fn, { signal: this.#abort.signal });
    on('pointerdown', (e) => {
      this.#pointer = e.pointerType || 'mouse';
    });
    on('pointermove', (e) => {
      if (e.pointerType !== 'touch') this.setFocus(view.cellAt(e.clientX, e.clientY), 'mouse');
    });
    on('pointerleave', (e) => {
      if (e.pointerType !== 'touch') this.setFocus(-1, 'mouse');
    });
    // Reached with the Tab key: show the cell cursor, which is the focus mark here.
    on('focus', () => {
      if (this.focus === -1 && canvas.matches(':focus-visible')) this.setFocus(home(), 'keyboard');
    });
    on('click', (e) => this.#press(view.cellAt(e.clientX, e.clientY), false));
    on('contextmenu', (e) => {
      e.preventDefault();
      // The Menu key and a long press on a touch screen land here too, and must not act.
      if (e.button === 2 && this.#pointer !== 'touch') this.#press(view.cellAt(e.clientX, e.clientY), true);
    });
  }

  #press(index, secondary) {
    if (this.#pointer === 'touch') {
      if (index === -1 || index !== this.#armed) {
        this.#armed = index;
        this.setFocus(index, 'touch', true);
        return;
      }
    }
    if (index === -1) return;
    this.setFocus(index, this.#pointer);
    this.#armed = -1; // On touch, the next move needs its own preview.
    this.onActivate(index, { secondary, via: this.#pointer });
  }

  setFocus(index, via, force = false) {
    if (index === this.focus && !force) return;
    if (via !== 'touch') this.#armed = -1;
    this.focus = index;
    this.onFocus(index, via);
  }

  /** Handles arrow keys, Enter and Space. Returns true if the key was used. */
  key(event) {
    const { width, height } = this.size();
    const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[event.key];
    if (step) {
      this.canvas.focus({ preventScroll: true });
      if (this.focus === -1) {
        this.setFocus(this.home(), 'keyboard');
        return true;
      }
      const x = Math.min(width - 1, Math.max(0, (this.focus % width) + step[0]));
      const y = Math.min(height - 1, Math.max(0, Math.floor(this.focus / width) + step[1]));
      this.setFocus(y * width + x, 'keyboard');
      return true;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const active = document.activeElement;
      if (active !== this.canvas && active !== document.body) return false;
      if (this.focus === -1 || event.repeat) return true;
      this.onActivate(this.focus, { secondary: event.shiftKey, via: 'keyboard' });
      return true;
    }
    return false;
  }

  destroy() {
    this.#abort.abort();
  }
}
