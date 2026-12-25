import { TERRAIN } from '../../engine/index.js';
import { beadRing, isCritical } from './beads.js';
import { choreograph } from './choreography.js';
import { Effects, easeOut } from './effects.js';
import { drawOverlay } from './overlay.js';
import { roundedRect } from './shapes.js';
import { Sprites } from './sprites.js';
import { COLOR, HEADING_FONT, alpha } from './theme.js';
import { beadLook } from './tiles.js';
import { buildTimeline } from './timeline.js';
import { paintInlay, paintTray } from './tray.js';

export { drawMapThumbnail } from './thumbnail.js';

const TILE_VARIANTS = 6;
const FLIP = 260;
const POP = 200;
const FADE = 160;
const INLAY = 420;
/** Time between frames when only the gentle danger pulse is running. */
const PULSE_FRAME = 66;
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

  /** Movement of single tiles: index -> { flip, pop, hop, swell }. */
  #motion = new Map();
  #inlay = { player: 1, start: -Infinity };

  /** Animations waiting for their turn; the first one is running. */
  #jobs = [];
  #clock = 0;
  #lastFrame = 0;
  #wasMoving = false;
  #request = 0;
  #pulseTimer = 0;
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
    return { x: x + this.u / 2, y: y + this.u * 0.485 };
  }

  change(index, values) {
    Object.assign(this.cells[index], values);
    this.#sceneStale = true;
  }

  /** Changes a tile by turning it over. */
  capture(now, index, values) {
    const old = { ...this.cells[index], look: this.#lookOf(index) };
    this.change(index, values);
    this.#move(index, { flip: { start: now, length: FLIP, old }, swell: null });
  }

  pop(now, index) {
    this.#move(index, { pop: { start: now, length: POP } });
  }

  hop(now, index, height, length) {
    this.#move(index, { hop: { start: now, length, height } });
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
    clearTimeout(this.#pulseTimer);
    this.#request = 0;
    this.#pulseTimer = 0;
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
    clearTimeout(this.#pulseTimer);
    if (this.#moving) this.#invalidate();
    else if (!this.reduced && this.cells.some(isCritical)) {
      this.#pulseTimer = setTimeout(() => this.#invalidate(), PULSE_FRAME);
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
    ctx.translate(shake.x, shake.y);

    if (this.#motion.size) this.#paintBoard(ctx);
    else {
      this.#paintScene();
      ctx.drawImage(this.#scene, 0, 0);
    }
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
    this.cells.forEach((_, i) => {
      if (!this.#motion.has(i)) this.#drawCell(ctx, i);
    });
    for (const i of this.#motion.keys()) this.#drawCell(ctx, i);
  }

  #lookOf(index) {
    const { cells } = this;
    const cell = cells[index];
    const { width } = this.#state;
    const joins = (dx, dy) => {
      const column = (index % width) + dx;
      if (column < 0 || column >= width) return false;
      const other = cells[index + dx + dy * width];
      return other?.owner === cell.owner && other.supplied === cell.supplied;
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

  #drawCell(ctx, index) {
    const { x, y } = this.#corner(index);
    const motion = this.#motion.get(index);
    if (!motion) {
      this.#sprites.tile(ctx, this.#lookOf(index), x, y);
      this.#drawBeads(ctx, this.cells[index], x, y);
      return;
    }
    const { u } = this;
    const at = (part) => (part ? Math.min(1, Math.max(0, (this.#clock - part.start) / part.length)) : 1);
    let cell = this.cells[index];
    let look = this.#lookOf(index);
    let [stretch, scale, lift] = [1, 1, 0];
    if (motion.flip) {
      const t = at(motion.flip);
      stretch = Math.max(0.03, Math.abs(Math.cos(t * Math.PI)));
      lift += Math.sin(t * Math.PI) * 0.14;
      if (t < 0.5) {
        cell = motion.flip.old;
        look = motion.flip.old.look;
      }
    }
    if (motion.hop) lift += Math.sin(at(motion.hop) * Math.PI) * motion.hop.height;
    if (motion.swell) scale += 0.09 * at(motion.swell);
    ctx.save();
    ctx.translate(x + u / 2, y + u / 2 - lift * u);
    ctx.scale(stretch * scale, scale);
    this.#sprites.tile(ctx, look, -u / 2, -u / 2);
    this.#drawBeads(ctx, cell, -u / 2, -u / 2, at(motion.pop));
    ctx.restore();
  }

  /** A forecast: the cell as it will be, a little pale so the present shows through. */
  #drawPreview(ctx, index, cells) {
    const { cells: present } = this;
    this.cells = cells;
    ctx.save();
    ctx.globalAlpha = 0.82;
    this.#drawCell(ctx, index);
    ctx.restore();
    this.cells = present;
  }

  #drawBeads(ctx, cell, x, y, pop = 1) {
    if (cell.terrain === TERRAIN.BLOCKED) return;
    const { u } = this;
    const energy = Math.max(0, cell.energy);
    const { places, radius } = beadRing(cell.terrain, Math.max(cell.capacity, energy));
    const r = radius * u;
    const look = beadLook(cell.owner, cell.supplied, isCritical(cell));
    places.forEach((place, i) => {
      const [px, py] = [x + u * (0.5 + place.x), y + u * (0.485 + place.y)];
      if (i >= energy) this.#sprites.socket(ctx, cell.owner, cell.supplied, r, px, py);
      else {
        const newest = i === Math.min(energy, places.length) - 1;
        this.#sprites.bead(ctx, look, r, px, py, newest ? 1 + 0.55 * (1 - pop) : 1);
      }
    });
    if (energy > places.length) {
      ctx.save();
      ctx.font = `700 ${u * 0.34}px ${HEADING_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = u * 0.07;
      ctx.strokeStyle = COLOR.shadow;
      ctx.strokeText(energy, x + u / 2, y + u / 2);
      ctx.fillStyle = COLOR.ink;
      ctx.fillText(energy, x + u / 2, y + u / 2);
      ctx.restore();
    }
  }

  /** The slow amber pulse on tiles that one more orb would set off. */
  #drawDanger(ctx, now) {
    const { u } = this;
    const strength = this.reduced ? 0.85 : 0.7 + 0.3 * Math.sin(now / 330);
    this.cells.forEach((cell, i) => {
      if (!isCritical(cell) || this.#motion.has(i)) return;
      const { x, y } = this.#corner(i);
      const inset = u * (cell.fort ? 0.025 : 0.09);
      const size = u - inset * 2;
      roundedRect(ctx, x + inset, y + inset, size, size - u * 0.02, u * 0.09);
      ctx.strokeStyle = alpha(COLOR.amber, 0.28 * strength);
      ctx.lineWidth = u * 0.13;
      ctx.stroke();
      ctx.strokeStyle = alpha(COLOR.amber, strength);
      ctx.lineWidth = Math.max(1.5 * this.#dpr, u * 0.045);
      ctx.stroke();
    });
  }

  // ---- Movement of single tiles ----

  #move(index, parts) {
    this.#motion.set(index, { ...this.#motion.get(index), ...parts });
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
