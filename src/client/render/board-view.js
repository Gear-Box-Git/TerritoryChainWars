import { TERRAIN } from '../../engine/index.js';
import { beadRing, isCritical } from './beads.js';
import { choreograph } from './choreography.js';
import { Effects, easeOut } from './effects.js';
import { drawOverlay } from './overlay.js';
import { Sprites } from './sprites.js';
import { COLOR, HEADING_FONT, alpha } from './theme.js';
import { beadLook } from './tiles.js';
import { buildTimeline } from './timeline.js';
import { paintInlay, paintTray } from './tray.js';

export { drawMapThumbnail } from './thumbnail.js';

const TILE_VARIANTS = 6;
const TURN = 280;
const POP = 200;
const FADE = 160;
const INLAY = 420;
/** Time between frames when the nuclei only drift and nothing else moves. */
const IDLE_FRAME = 60;
/** Without a frame for this long, the browser has stopped drawing this page. */
const STALLED = 700;

const NO_OVERLAY = { targets: [], dim: false, focus: -1, forecast: null, perspective: 0 };

/** Draws the board on a canvas and animates what happens on it. */
export class BoardView {
  // What is on show. During an animation this runs behind `#state`.
  cells = [];
  /** Cell size in canvas pixels. */
  u = 1;
  fx;

  #canvas;
  #ctx;
  #settings;
  #onCue;
  #overlay = NO_OVERLAY;
  #state = null;

  #sprites = new Sprites();
  #dpr = 1;
  #tray = null;
  #trayImage = document.createElement('canvas');
  #scene = document.createElement('canvas');
  #sceneStale = true;
  #fade = null;

  /** Movement of single cells: index -> { turn, pop, throb, swell }. */
  #motion = new Map();
  #inlay = { player: 1, start: -Infinity };

  /** Animations waiting for their turn; the first one is running. */
  #jobs = [];
  #clock = 0;
  #lastFrame = 0;
  #wasMoving = false;
  #request = 0;
  #idleTimer = 0;
  #watchdog = 0;
  #observer = null;
  #destroyed = false;

  constructor(canvas, { settings = {}, onCue = () => {} } = {}) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext('2d');
    this.#settings = { ...settings };
    this.#onCue = onCue;
    this.fx = new Effects(this.#sprites);
    document.addEventListener('visibilitychange', this.#onVisibility);
    window.addEventListener('resize', this.#onResize);
    if (window.ResizeObserver) {
      this.#observer = new ResizeObserver(this.#onResize);
      this.#observer.observe(canvas);
    }
    // The counters are drawn as text, which does not make the browser load the font.
    document.fonts?.load(`700 20px ${HEADING_FONT}`).then(() => this.#invalidate(), () => {});
  }

  // ---- Public interface ----

  get busy() {
    return this.#jobs.length > 0;
  }

  setState(state) {
    if (this.#destroyed) return;
    const jobs = this.#dropJobs();
    this.#show(state);
    for (const job of jobs) job.resolve();
  }

  play(events, state) {
    if (this.#destroyed) return Promise.resolve();
    if (!this.#tray || document.hidden || state.cells.length !== this.cells.length) {
      this.setState(state);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.#jobs.push({ events, state, resolve, start: 0, duration: 0, actions: null });
      if (this.#jobs.length === 1) this.#startJob(this.#clock);
      this.#watch();
      this.#invalidate();
    });
  }

  skip() {
    if (!this.busy) {
      this.#dropJobs();
      this.#invalidate();
      return;
    }
    const jobs = this.#dropJobs();
    this.#show(jobs.at(-1).state);
    for (const job of jobs) {
      if (job.actions) for (const action of job.actions) action.outcome?.();
      else if (job.events.some((e) => e.t === 'over')) {
        choreograph(this, buildTimeline(job.events).steps, job.events, job.state)
          .forEach((action) => action.outcome?.());
      }
    }
    for (const job of jobs) job.resolve();
  }

  setOverlay(overlay) {
    this.#overlay = { ...NO_OVERLAY, ...overlay };
    this.#invalidate();
  }

  setSettings(settings) {
    this.#settings = { ...settings };
    this.#sceneStale = true;
    this.#invalidate();
  }

  cellAt(clientX, clientY) {
    if (!this.#tray) return -1;
    const box = this.#canvas.getBoundingClientRect();
    if (!box.width || !box.height) return -1;
    const { x, y } = this.#tray;
    const column = Math.floor((((clientX - box.left) * this.#canvas.width) / box.width - x) / this.u);
    const row = Math.floor((((clientY - box.top) * this.#canvas.height) / box.height - y) / this.u);
    const { width, height } = this.#state;
    return column < 0 || row < 0 || column >= width || row >= height ? -1 : row * width + column;
  }

  cellRect(index) {
    const { x, y } = this.#tray ? this.#corner(index) : { x: 0, y: 0 };
    const size = this.u / this.#dpr;
    return { x: x / this.#dpr, y: y / this.#dpr, width: size, height: size };
  }

  resize() {
    const canvas = this.#canvas;
    if (this.#destroyed || !this.#state || !canvas.clientWidth) return;
    this.#dpr = window.devicePixelRatio || 1;
    const width = Math.round(canvas.clientWidth * this.#dpr);
    const height = Math.round((canvas.clientHeight || canvas.clientWidth) * this.#dpr);
    const { width: columns, height: rows } = this.#state;
    const key = [width, height, columns, rows].join();
    if (this.#tray?.key === key) return;

    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const side = Math.min(width, height);
    const rim = Math.max(8 * this.#dpr, side * 0.02);
    this.u = Math.max(4, Math.floor((side - rim * 2.7) / Math.max(columns, rows)));
    const well = { width: this.u * columns, height: this.u * rows };
    this.#tray = {
      key,
      rim,
      ...well,
      x: Math.floor((width - well.width) / 2),
      y: Math.floor((height - well.height) / 2),
    };
    this.#sprites.setScale(this.u);
    for (const layer of [this.#trayImage, this.#scene]) {
      layer.width = width;
      layer.height = height;
    }
    paintTray(this.#trayImage.getContext('2d'), this.#tray);
    // Effects in flight hold positions of the old size.
    this.fx.clear();
    this.#fade = null;
    this.#sceneStale = true;
    this.#cancelFrame();
    this.#draw(performance.now());
    this.#schedule();
  }

  destroy() {
    if (this.#destroyed) return;
    const jobs = this.#dropJobs();
    this.#destroyed = true;
    this.#cancelFrame();
    clearTimeout(this.#watchdog);
    this.#observer?.disconnect();
    document.removeEventListener('visibilitychange', this.#onVisibility);
    window.removeEventListener('resize', this.#onResize);
    for (const job of jobs) job.resolve();
  }

  // ---- Stage: what the choreography may do ----

  get reduced() {
    return Boolean(this.#settings.reducedMotion);
  }

  get perspective() {
    return this.#overlay.perspective;
  }

  cue(name, detail) {
    this.#onCue(name, detail);
  }

  /** Middle of a cell in canvas pixels. */
  centre(index) {
    const { x, y } = this.#corner(index);
    return { x: x + this.u / 2, y: y + this.u * 0.5 };
  }

  change(index, values) {
    Object.assign(this.cells[index], values);
    this.#sceneStale = true;
  }

  /** Changes a cell: the old one shrivels and the new one grows in its place. */
  capture(now, index, values) {
    const old = { ...this.cells[index], look: { ...this.#lookOf(index), links: 0, notches: 0 } };
    this.change(index, values);
    this.#move(index, { turn: { start: now, length: TURN, old }, swell: null });
  }

  pop(now, index) {
    this.#move(index, { pop: { start: now, length: POP } });
  }

  /** A cell swells or shrinks by `size` for a moment. */
  throb(now, index, size, length) {
    this.#move(index, { throb: { start: now, length, size } });
  }

  /** A tile about to explode strains for a moment. */
  swell(now, index, length) {
    this.#move(index, { swell: { start: now, length: Math.max(length, 60) } });
  }

  still(index) {
    const motion = this.#motion.get(index);
    if (motion) motion.swell = null;
  }

  turnTo(now, player) {
    if (this.#inlay.player !== player) this.#inlay = { player, start: this.reduced ? -Infinity : now };
  }

  /** Fades from the present picture to whatever is changed next. */
  crossfade(now) {
    this.#paintScene();
    const image = this.#fade?.image ?? document.createElement('canvas');
    image.width = this.#scene.width;
    image.height = this.#scene.height;
    image.getContext('2d').drawImage(this.#scene, 0, 0);
    this.#fade = { image, start: now };
  }

  // ---- Playing ----

  #show(state) {
    this.#state = state;
    this.cells = state.cells.map((cell) => ({ ...cell }));
    const player = state.result ? state.result.winner : state.current;
    if (this.#inlay.player !== player) this.#inlay = { player, start: -Infinity };
    this.#sceneStale = true;
    this.resize();
    this.#invalidate();
  }

  /** Ends all animation where it stands and hands back the unfinished jobs. */
  #dropJobs() {
    const jobs = this.#jobs;
    this.#jobs = [];
    this.#motion.clear();
    this.#fade = null;
    this.#inlay.start = -Infinity;
    this.fx.clear();
    this.#sceneStale = true;
    return jobs;
  }

  #startJob(at) {
    const job = this.#jobs[0];
    const { steps, duration } = buildTimeline(job.events, { reducedMotion: this.reduced });
    job.start = at;
    job.duration = duration;
    job.actions = choreograph(this, steps, job.events, job.state);
  }

  #advance() {
    while (this.#jobs.length) {
      const job = this.#jobs[0];
      while (job.actions.length && job.start + job.actions[0].at <= this.#clock) {
        const action = job.actions.shift();
        action.run(job.start + action.at);
        // A cue may have led the app to show another state.
        if (this.#jobs[0] !== job) return;
      }
      const end = job.start + job.duration;
      if (this.#clock < end) return;
      this.#jobs.shift();
      this.#show(job.state);
      if (this.#jobs.length) this.#startJob(end);
      job.resolve();
    }
  }

  /** Finishes animations when the browser stops asking for frames. */
  #watch() {
    clearTimeout(this.#watchdog);
    this.#lastFrame = Math.max(this.#lastFrame, performance.now());
    const check = () => {
      if (!this.busy) return;
      if (performance.now() - this.#lastFrame > STALLED) this.skip();
      else this.#watchdog = setTimeout(check, STALLED);
    };
    this.#watchdog = setTimeout(check, STALLED + 50);
  }

  #onVisibility = () => {
    if (document.hidden) this.skip();
    else this.#invalidate();
  };

  #onResize = () => this.resize();

  // ---- Frames ----

  get #moving() {
    return this.busy || this.#motion.size > 0 || this.fx.active || this.#fade !== null
      || this.#clock < this.#inlay.start + INLAY;
  }

  #invalidate() {
    if (this.#destroyed || !this.#tray || this.#request) return;
    this.#request = requestAnimationFrame(this.#frame);
  }

  #cancelFrame() {
    cancelAnimationFrame(this.#request);
    clearTimeout(this.#idleTimer);
    this.#request = 0;
    this.#idleTimer = 0;
  }

  #frame = (now) => {
    this.#request = 0;
    if (this.#wasMoving) {
      this.#clock += Math.max(0, Math.min(250, now - this.#lastFrame)) * (this.#settings.speed || 1);
    }
    this.#lastFrame = now;
    this.#wasMoving = this.#moving;
    this.#advance();
    if (this.#destroyed) return;
    this.#draw(now);
    this.#schedule();
  };

  #schedule() {
    clearTimeout(this.#idleTimer);
    if (this.#moving) this.#invalidate();
    else if (!this.reduced && this.cells.some((cell) => cell.owner)) {
      this.#idleTimer = setTimeout(() => this.#invalidate(), IDLE_FRAME);
    }
  }

  // ---- Drawing ----

  #corner(index) {
    const { width } = this.#state;
    return {
      x: this.#tray.x + (index % width) * this.u,
      y: this.#tray.y + Math.floor(index / width) * this.u,
    };
  }

  #draw(now) {
    const ctx = this.#ctx;
    const clock = this.#clock;
    this.#dropFinishedMotion();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    const shake = this.fx.shakeOffset(clock);
    // Whole pixels, or seams would show inside the colonies.
    ctx.translate(Math.round(shake.x), Math.round(shake.y));

    if (this.#motion.size) this.#paintBoard(ctx);
    else {
      this.#paintScene();
      ctx.drawImage(this.#scene, 0, 0);
    }
    if (!this.reduced) this.#drawLivingBeads(ctx, now);
    if (this.#fade) {
      const t = (clock - this.#fade.start) / FADE;
      if (t < 1) {
        ctx.globalAlpha = 1 - Math.max(0, t);
        ctx.drawImage(this.#fade.image, 0, 0);
        ctx.globalAlpha = 1;
      } else this.#fade = null;
    }
    paintInlay(ctx, this.#tray, this.#inlay.player, easeOut(Math.min(1, Math.max(0, (clock - this.#inlay.start) / INLAY))));
    this.#drawDanger(ctx, now);

    const grid = { u: this.u, dpr: this.#dpr, columns: this.#state.width, corner: (i) => this.#corner(i), preview: (i, cells) => this.#drawPreview(ctx, i, cells) };
    // Hints belong to the state before or after an animation, not to its middle.
    const { focus, targets, dim, forecast } = this.#overlay;
    drawOverlay(ctx, grid, this.cells, this.#state.bases, this.busy ? { focus } : { focus, targets, dim, forecast });
    this.fx.draw(ctx, clock);
    const { x, y, width } = this.#tray;
    this.fx.drawTally(ctx, clock, { x, y, size: width });
  }

  #paintScene() {
    if (!this.#sceneStale) return;
    this.#sceneStale = false;
    const ctx = this.#scene.getContext('2d');
    ctx.clearRect(0, 0, this.#scene.width, this.#scene.height);
    this.#paintBoard(ctx);
  }

  #paintBoard(ctx) {
    ctx.drawImage(this.#trayImage, 0, 0);
    const bases = this.#state.bases.slice(1);
    this.cells.forEach((_, i) => {
      if (!this.#motion.has(i) && !bases.includes(i)) this.#drawCell(ctx, i, this.reduced);
    });
    for (const i of this.#motion.keys()) if (!bases.includes(i)) this.#drawCell(ctx, i);
    // The flagella of a base reach into the cells around it, which would cover them.
    for (const i of bases) this.#drawCell(ctx, i, this.reduced);
  }

  #lookOf(index) {
    const { cells } = this;
    const cell = cells[index];
    const { width } = this.#state;
    const loose = this.#turning(index);
    const joins = (dx, dy) => {
      if (loose) return false;
      const column = (index % width) + dx;
      if (column < 0 || column >= width) return false;
      const at = index + dx + dy * width;
      const other = cells[at];
      return !this.#turning(at) && other?.owner === cell.owner && other.supplied === cell.supplied;
    };
    let [links, notches] = [0, 0];
    if (cell.owner) {
      const sides = [joins(0, -1), joins(1, 0), joins(0, 1), joins(-1, 0)];
      const corners = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
      sides.forEach((linked, i) => {
        if (!linked) return;
        links |= 1 << i;
        // Corner i lies between side i and the next one, clockwise.
        if (sides[(i + 1) % 4] && !joins(...corners[i])) notches |= 1 << i;
      });
    }
    return {
      terrain: cell.terrain,
      owner: cell.owner,
      supplied: cell.supplied,
      fort: cell.fort,
      links,
      notches,
      variant: cell.owner ? 0 : (index * 7 + Math.floor(index / width) * 3) % TILE_VARIANTS,
      patterns: Boolean(this.#settings.patterns),
    };
  }

  /** @param {boolean} nuclei False leaves them out, to be drawn on every frame instead. */
  #drawCell(ctx, index, nuclei = true) {
    const { x, y } = this.#corner(index);
    const motion = this.#motion.get(index);
    if (!motion) {
      this.#sprites.tile(ctx, this.#lookOf(index), x, y);
      this.#drawBeads(ctx, this.cells[index], x, y, { nuclei });
      return;
    }
    const { u } = this;
    const at = (part) => (part ? Math.min(1, Math.max(0, (this.#clock - part.start) / part.length)) : 1);
    let cell = this.cells[index];
    let look = this.#lookOf(index);
    let scale = 1;
    if (motion.turn) {
      const t = at(motion.turn);
      // Down to a speck, then up a little past full size.
      scale = t < 0.4 ? 1 - 0.75 * (t / 0.4) : 0.25 + 0.75 * easeOut((t - 0.4) / 0.6) + 0.08 * Math.sin(((t - 0.4) / 0.6) * Math.PI);
      if (t < 0.4) {
        cell = motion.turn.old;
        look = motion.turn.old.look;
      }
    }
    if (motion.throb) scale += Math.sin(at(motion.throb) * Math.PI) * motion.throb.size;
    if (motion.swell) scale += 0.12 * at(motion.swell);
    ctx.save();
    ctx.translate(x + u / 2, y + u / 2);
    ctx.scale(scale, scale);
    this.#sprites.tile(ctx, look, -u / 2, -u / 2);
    this.#drawBeads(ctx, cell, -u / 2, -u / 2, { pop: at(motion.pop) });
    ctx.restore();
  }

  /** A forecast: the cell as it will be, a little pale so the present shows through. */
  #drawPreview(ctx, index, cells) {
    const { cells: present } = this;
    this.cells = cells;
    ctx.save();
    ctx.globalAlpha = 0.92;
    this.#drawCell(ctx, index);
    ctx.restore();
    this.cells = present;
  }

  /** Nuclei drift a little all the time, and tremble when one more would burst the cell. */
  #drawLivingBeads(ctx, now) {
    this.cells.forEach((cell, i) => {
      if (!cell.owner || this.#motion.has(i)) return;
      const { x, y } = this.#corner(i);
      const [pace, size] = isCritical(cell) ? [95, 0.02] : [430, 0.014];
      const drift = (k) => [Math.sin(now / pace + k * 2 + i) * size, Math.cos(now / pace + k * 3 + i * 1.7) * size];
      this.#drawBeads(ctx, cell, x, y, { sockets: false, drift });
    });
  }

  #drawBeads(ctx, cell, x, y, { pop = 1, nuclei = true, sockets = true, drift = null }) {
    if (cell.terrain === TERRAIN.BLOCKED) return;
    const { u } = this;
    const energy = Math.max(0, cell.energy);
    const { places, radius } = beadRing(cell.terrain, Math.max(cell.capacity, energy));
    const r = radius * u;
    const look = beadLook(cell.owner, cell.supplied, isCritical(cell));
    places.forEach((place, i) => {
      const [dx, dy] = drift ? drift(i) : [0, 0];
      const [px, py] = [x + u * (0.5 + place.x + dx), y + u * (0.5 + place.y + dy)];
      if (i >= energy) {
        if (sockets) this.#sprites.socket(ctx, cell.owner, cell.supplied, r, px, py);
      } else if (nuclei) {
        const newest = i === Math.min(energy, places.length) - 1;
        this.#sprites.bead(ctx, look, r, px, py, newest ? 1 + 0.55 * (1 - pop) : 1);
      }
    });
    if (nuclei && energy > places.length) {
      ctx.save();
      ctx.font = `700 ${u * 0.28}px ${HEADING_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = u * 0.07;
      ctx.strokeStyle = COLOR.paper;
      ctx.strokeText(energy, x + u / 2, y + u / 2);
      ctx.fillStyle = COLOR.ink;
      ctx.fillText(energy, x + u / 2, y + u / 2);
      ctx.restore();
    }
  }

  /** The slow amber pulse around cells that one more orb would set off. */
  #drawDanger(ctx, now) {
    const { u } = this;
    const strength = this.reduced ? 0.85 : 0.7 + 0.3 * Math.sin(now / 330);
    this.cells.forEach((cell, i) => {
      if (!isCritical(cell) || this.#motion.has(i)) return;
      const { x, y } = this.#corner(i);
      ctx.beginPath();
      ctx.arc(x + u / 2, y + u / 2, u * (cell.terrain === TERRAIN.BASE ? 0.46 : 0.4), 0, Math.PI * 2);
      ctx.strokeStyle = alpha(COLOR.amberDeep, 0.4 * strength);
      ctx.lineWidth = Math.max(2 * this.#dpr, u * 0.055);
      ctx.stroke();
      ctx.strokeStyle = alpha(COLOR.amber, strength);
      ctx.lineWidth = Math.max(1.2 * this.#dpr, u * 0.032);
      ctx.stroke();
    });
  }

  // ---- Movement of single tiles ----

  #move(index, parts) {
    this.#motion.set(index, { ...this.#motion.get(index), ...parts });
  }

  /** A cell that changes hands is on its own until it has grown to full size. */
  #turning(index) {
    const turn = this.#motion.get(index)?.turn;
    return Boolean(turn) && this.#clock < turn.start + turn.length;
  }

  #dropFinishedMotion() {
    for (const [index, motion] of this.#motion) {
      const running = Object.values(motion).some((part) => part && this.#clock < part.start + part.length);
      if (running) continue;
      this.#motion.delete(index);
      this.#sceneStale = true;
    }
  }
}
