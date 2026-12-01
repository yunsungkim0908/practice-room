// Piano sound: recorded Salamander Grand Piano samples (one every minor third, A1 to C8),
// each note pitched from the nearest sample. Until they load, or if they can't, a small synth stands in.
const SAMPLE_URL = 'https://tonejs.github.io/audio/salamander/';
const SAMPLE_NOTES = [];
for (let m = 33; m <= 108; m += 3) SAMPLE_NOTES.push(m); // A1, C2, D♯2, F♯2, ... C8
const SAMPLE_NAMES = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];
const samples = new Map(); // midi -> AudioBuffer
let loading = null;

let ctx = null;
let master = null;
const live = new Map(); // midi -> voice, for notes played by hand
let scheduled = [];

function ensure() {
  if (!ctx) {
    ctx = new AudioContext();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  loadSamples();
  return ctx;
}

// Resolves when the piano samples are in (or have failed and the synth will be used).
export function ready() {
  ensure();
  return loading;
}

function loadSamples() {
  loading ??= Promise.all(SAMPLE_NOTES.map(async (m) => {
    try {
      const name = `${SAMPLE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;
      const res = await fetch(`${SAMPLE_URL}${name}.mp3`);
      samples.set(m, await ctx.decodeAudioData(await res.arrayBuffer()));
    } catch { /* offline: the synth covers this note */ }
  }));
}

function sampleVoice(midi, when, velocity) {
  const near = SAMPLE_NOTES.reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a));
  const buffer = samples.get(near);
  if (!buffer) return null;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = 2 ** ((midi - near) / 12);
  const out = ctx.createGain();
  out.gain.setValueAtTime(0.9 * velocity, when);
  src.connect(out).connect(master);
  src.start(when);
  return { out, oscs: [src] };
}

function voice(midi, when, velocity = 0.8) {
  return sampleVoice(midi, when, velocity) ?? synthVoice(midi, when, velocity);
}

function synthVoice(midi, when, velocity) {
  const f = 440 * 2 ** ((midi - 69) / 12);
  const out = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.min(f * 8, 12000), when);
  filter.frequency.exponentialRampToValueAtTime(Math.max(f * 1.5, 300), when + 1.5);
  filter.connect(out).connect(master);

  // Lower notes ring longer, like real strings.
  const decay = 2.6 - (midi - 36) / 40;
  const peak = 0.32 * velocity;
  out.gain.setValueAtTime(0, when);
  out.gain.linearRampToValueAtTime(peak, when + 0.006);
  out.gain.exponentialRampToValueAtTime(peak * 0.35, when + 0.25);
  out.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(decay, 0.9));

  const oscs = [[1, 'triangle', 1], [2, 'sine', 0.45], [3, 'sine', 0.18], [4.01, 'sine', 0.08]].map(([mult, type, amp]) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = f * mult;
    g.gain.value = amp;
    o.connect(g).connect(filter);
    o.start(when);
    o.stop(when + 3);
    return o;
  });
  return { out, oscs };
}

function release(v, at) {
  v.out.gain.cancelScheduledValues(at);
  v.out.gain.setTargetAtTime(0.0001, at, 0.08);
  v.oscs.forEach((o) => o.stop(at + 0.6));
}

export function noteOn(midi, velocity = 0.8) {
  ensure();
  if (live.has(midi)) release(live.get(midi), ctx.currentTime);
  live.set(midi, voice(midi, ctx.currentTime, velocity));
}

export function noteOff(midi) {
  const v = live.get(midi);
  if (!v) return;
  live.delete(midi);
  release(v, ctx.currentTime + 0.05);
}

export function stopPlayback() {
  if (!ctx) return;
  scheduled.forEach((v) => release(v, ctx.currentTime));
  scheduled = [];
}

// events: [{ midis: [...], at: seconds, dur: seconds }]. Returns total length in seconds.
export function play(events) {
  ensure();
  stopPlayback();
  const t0 = ctx.currentTime + 0.08;
  let end = 0;
  for (const e of events) {
    for (const m of e.midis) {
      const v = voice(m, t0 + e.at, 0.7);
      release(v, t0 + e.at + e.dur);
      scheduled.push(v);
    }
    end = Math.max(end, e.at + e.dur);
  }
  return end;
}
