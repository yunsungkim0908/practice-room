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

export async function connectMidi(onMessage, onStatus) {
  if (!navigator.requestMIDIAccess) {
    onStatus({ ok: false, text: 'This browser can’t read MIDI. Use Chrome or Edge.' });
    return;
  }
  let access;
  try {
    // System-exclusive access lets transport buttons that use MIDI Machine Control through; fall back without it.
    access = await navigator.requestMIDIAccess({ sysex: true }).catch(() => navigator.requestMIDIAccess());
  } catch {
    onStatus({ ok: false, text: 'MIDI access was blocked. Allow it in the address bar and reload.' });
    return;
  }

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
