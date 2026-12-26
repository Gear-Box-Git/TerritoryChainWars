import { Broker, SERVICE, newId } from './broker.js';

/** Every browser takes messages of this size. Longer texts are sent in parts. */
const PART = 16_000;
/** No honest message comes near this. */
const MAX_TEXT = 4_000_000;
/** How long to look for this PC's own addresses, and for a way through to the other PC. */
const GATHER_MS = 3000;
const REACH_MS = 15_000;
const GOODBYE_MS = 1000;

const NOBODY = 'No open game has that code. Check it with the host, who has to keep the game open.';
const NO_WAY = 'The game was found, but your two networks do not allow a direct connection. It often works from another network, for example a phone hotspot on one of the PCs.';

export const brokerId = (code) => `territory-chain-wars-${code}`;

/**
 * A direct connection to another PC that acts like a WebSocket. Each part starts with
 * a sign: `+` for more to come, `.` for the end of a text, `!` for a close code.
 */
export class PeerSocket {
  onopen = null;
  onmessage = null;
  onclose = null;
  #pc;
  #channel = null;
  #parts = '';
  #done = false;
  #cleanups = [];

  constructor(pc, { maxText = MAX_TEXT } = {}) {
    this.#pc = pc;
    this.maxText = maxText;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.fail(this.isOpen ? undefined : NO_WAY);
    };
  }

  get isOpen() {
    return !this.#done && this.#channel?.readyState === 'open';
  }

  /** Something to tidy up when this ends. */
  onEnd(fn) {
    if (this.#done) fn();
    else this.#cleanups.push(fn);
  }

  use(channel) {
    this.#channel = channel;
    channel.onopen = () => this.#done || this.onopen?.();
    channel.onclose = () => this.fail();
    channel.onmessage = ({ data }) => this.#receive(data);
    if (channel.readyState === 'open') queueMicrotask(channel.onopen);
  }

  send(text) {
    if (!this.isOpen) return;
    for (let at = 0; at < text.length || at === 0; at += PART) {
      const last = at + PART >= text.length;
      this.#channel.send((last ? '.' : '+') + text.slice(at, at + PART));
    }
  }

  /** With a code, the other side learns why. What was sent before still arrives. */
  close(code) {
    if (this.#done) return;
    if (code && this.isOpen) this.#channel.send(`!${code}`);
    this.#end({ code });
  }

  /** Ends the connection from this side's point of view. `problem` is for the player. */
  fail(problem) {
    if (!this.#done) this.#end({ problem });
  }

  #receive(data) {
    if (this.#done || typeof data !== 'string') return;
    const text = data.slice(1);
    if (data[0] === '!') return void this.#end({ code: Number(text) });
    this.#parts += text;
    if (this.#parts.length > this.maxText) return void this.fail();
    if (data[0] !== '.') return;
    const whole = this.#parts;
    this.#parts = '';
    this.onmessage?.({ data: whole });
  }

  #end(detail) {
    this.#done = true;
    this.#channel?.close();
    // Closing the whole connection at once would lose the last words.
    setTimeout(() => this.#pc.close(), GOODBYE_MS);
    this.#cleanups.forEach((fn) => fn());
    this.onclose?.(detail);
  }
}

/** Sets the local half of the connection, with every address found in good time. */
async function describe(pc) {
  await pc.setLocalDescription();
  if (pc.iceGatheringState !== 'complete') {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, GATHER_MS);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState !== 'complete') return;
        clearTimeout(timer);
        resolve();
      });
    });
  }
  const { type, sdp } = pc.localDescription;
  return { type, sdp };
}

const newConnection = () => new RTCPeerConnection({ iceServers: SERVICE.iceServers });

/** Connects to the PC that hosts the game with this code. */
export function dial(code) {
  const pc = newConnection();
  const socket = new PeerSocket(pc);
  socket.use(pc.createDataChannel('match'));
  const broker = new Broker(`${brokerId('guest')}-${newId()}`);
  socket.onEnd(() => broker.close());

  const connect = async () => {
    await broker.open();
    const connectionId = `dc_${newId()}`;
    const reply = new Promise((resolve) => {
      broker.addEventListener('message', ({ detail }) => {
        if (detail.src === brokerId(code)) resolve(detail);
      });
    });
    broker.send('OFFER', brokerId(code), {
      sdp: await describe(pc), type: 'data', connectionId, label: 'match', reliable: true, serialization: 'raw',
    });
    const { type, payload } = await reply;
    if (type !== 'ANSWER') return socket.fail(NOBODY); // EXPIRE or LEAVE
    await pc.setRemoteDescription(payload.sdp);
    const timer = setTimeout(() => socket.isOpen || socket.fail(NO_WAY), REACH_MS);
    socket.onEnd(() => clearTimeout(timer));
    return undefined;
  };
  connect().catch((error) => socket.fail(error.code ? error.message : NO_WAY));
  return socket;
}

/** Answers somebody who dials. Returns the connection, which opens once they are through. */
export function answer(broker, { src, payload }, options) {
  const pc = newConnection();
  const socket = new PeerSocket(pc, options);
  pc.ondatachannel = ({ channel }) => socket.use(channel);
  const timer = setTimeout(() => socket.isOpen || socket.fail(), REACH_MS + GATHER_MS);
  socket.onEnd(() => clearTimeout(timer));
  const connect = async () => {
    await pc.setRemoteDescription(payload.sdp);
    broker.send('ANSWER', src, { sdp: await describe(pc), type: 'data', connectionId: payload.connectionId });
  };
  connect().catch(() => socket.fail());
  return socket;
}
