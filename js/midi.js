// Web MIDI input. Every incoming message is parsed and handed to onMessage; the app decides whether it's a
// key, the sustain pedal, or a button the player has assigned to an action.

const MMC = { 1: 'Stop', 2: 'Play', 3: 'Play', 4: 'Fast forward', 5: 'Rewind', 6: 'Record', 9: 'Pause' };
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

// data: the raw bytes. port: { id, name }. Returns { kind, port, channel, number, value, pressed, sig, label }
// or null for messages we never act on (clock, active sensing, aftertouch, …).
// sig identifies "this button on this device"; pressed is true for the press, false for the release.
export function parseMessage(data, port) {
  const [status, a = 0, b = 0] = data;
  const type = status & 0xf0;
  const channel = (status & 0x0f) + 1;
  const base = { port, channel };
  if (type === 0x90 || type === 0x80) {
    const pressed = type === 0x90 && b > 0;
    return { ...base, kind: 'note', number: a, value: b, pressed, sig: `${port.id}|note|${channel}|${a}`,
      label: `${NOTE_NAMES[a % 12]}${Math.floor(a / 12) - 1} key` };
  }
  if (type === 0xb0) {
    return { ...base, kind: 'cc', number: a, value: b, pressed: b > 0, sig: `${port.id}|cc|${channel}|${a}`,
      label: `controller ${a}` };
  }
  if (type === 0xc0) {
    return { ...base, kind: 'program', number: a, value: 0, pressed: true, sig: `${port.id}|program|${channel}|${a}`,
      label: `program ${a + 1}` };
  }
  // MIDI Machine Control: transport buttons on many keyboards (F0 7F <device> 06 <command> F7).
  if (status === 0xf0 && data[1] === 0x7f && data[3] === 0x06) {
    const cmd = data[4];
    return { ...base, kind: 'mmc', number: cmd, value: 0, pressed: true, sig: `${port.id}|mmc|${cmd}`,
      label: `${MMC[cmd] ?? `transport ${cmd}`} button` };
  }
  return null;
}

// Plain MIDI access by default ("use your MIDI devices"): notes, pedal, controllers, pads and program changes.
// System-exclusive access ("control and reprogram your MIDI devices") is asked for only when it's needed:
// some keyboards' transport buttons send MIDI Machine Control, which arrives as system-exclusive messages.
// The app only ever listens; it never sends anything to the keyboard.
let current = null; // { access, onMessage, onStatus, sysex }

export async function connectMidi(onMessage, onStatus, { sysex = false } = {}) {
  if (!navigator.requestMIDIAccess) {
    onStatus({ ok: false, text: 'This browser can’t read MIDI. Use Chrome or Edge.' });
    return;
  }
  let access;
  try {
    access = sysex
      ? await navigator.requestMIDIAccess({ sysex: true }).catch(() => null)
      : await navigator.requestMIDIAccess();
    if (!access) {
      if (current) return; // declined an upgrade: keep the plain connection we already have
      access = await navigator.requestMIDIAccess();
      sysex = false;
    }
  } catch {
    onStatus({ ok: false, text: 'MIDI access was blocked. Allow it in the address bar and reload.' });
    return;
  }
  current = { access, onMessage, onStatus, sysex };

  const refresh = () => {
    const inputs = [...access.inputs.values()];
    inputs.forEach((input) => {
      const port = { id: input.id, name: input.name };
      input.onmidimessage = (e) => {
        const msg = parseMessage(e.data, port);
        if (msg) onMessage(msg);
      };
    });
    onStatus(inputs.length
      ? { ok: true, text: inputs.map((i) => i.name).join(', ') }
      : { ok: false, text: 'No MIDI keyboard found. Plug one in, or use your computer keys.' });
  };
  access.onstatechange = refresh;
  refresh();
}

// Upgrade to system-exclusive access (for transport buttons). Resolves true if granted; plain MIDI keeps
// working either way.
export async function enableSysex() {
  if (!current || current.sysex || !navigator.requestMIDIAccess) return !!current?.sysex;
  const plain = current.access;
  try {
    await connectMidi(current.onMessage, current.onStatus, { sysex: true });
  } catch {
    return false;
  }
  if (current.access === plain) return false; // declined: still on plain access
  // Listen only through the new connection, so nothing arrives twice.
  plain.onstatechange = null;
  for (const input of plain.inputs.values()) input.onmidimessage = null;
  return true;
}
