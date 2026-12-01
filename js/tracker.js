// Turns a stream of key presses and releases into verdicts for one exercise.
// Kept free of DOM and audio so realistic playing can be replayed in tests.
//
// The rule throughout: judge what the player is actually playing, not a log of every key that went down.
//   Chords:    the notes sounding right now (keys down, or lifted under the pedal). Lift a wrong finger,
//              put down the right one, and it counts.
//   Intervals: the latest note together with any of the last few notes, so they can be played one after another.
//   Melodies:  a slip doesn't throw away the notes before it; play the right note, or start again from note 1.
//   Phrases:   step by step, counting keys still held from before (a bass note sustained into the next bar).
// Keys already down when the exercise starts are ignored until they are lifted.
import { judge, matchStep } from './exercises.js';
import { midiOf, pcOf } from './theory.js';

export const SEQUENTIAL = ['sequence', 'steps'];
const RECENT = 4; // how many earlier notes an interval's second note may pair with

export class Tracker {
  constructor(ex, { strict = false, anyKey = false, held = new Set() } = {}) {
    this.ex = ex;
    this.strict = strict || !!ex.exact;
    this.anyKey = anyKey;
    this.held = new Set(held);
    this.stale = new Set(held); // down before this exercise began
    this.pedal = false;
    this.sustained = new Set(); // lifted while the pedal was down: still sounding
    this.recent = [];           // interval: latest presses, oldest first
    this.attempt = [];          // melody: the correct notes so far
    this.step = 0;              // phrase: current step
    this.stepGot = [];          // phrase: notes pressed during the current step
    this.shift = null;          // phrase in any key: semitones from the written key
    this.restrike = null;       // phrase: notes a step finished on without striking, if struck again next
    this.fresh = null;          // melody in any key: a wrong note that may be a fresh start
    this.marks = [];            // notes to colour for the latest verdict
    this.progress = 0;          // phrase steps completed
    this.played = [];           // melody: notes to draw
    this.playedSteps = [];      // phrase: the notes that completed each step, to draw
  }

  // Notes sounding now: keys down, plus keys lifted under the sustain pedal.
  get live() {
    return [...new Set([...this.held, ...this.sustained])].filter((m) => !this.stale.has(m)).sort((a, b) => a - b);
  }

  // A key went down. Returns the verdict ({ status, marks, ... }) or null if it was ignored.
  press(m) {
    this.held.add(m);
    this.stale.delete(m);
    this.sustained.delete(m);
    const kind = this.ex.check;
    const res = kind === 'steps' ? this.pressStep(m)
      : kind === 'sequence' ? this.pressSequence(m)
      : kind === 'interval' ? this.pressInterval(m)
      : judge(this.ex, this.live, this.strict, this.anyKey);
    this.marks = res.marks;
    return res;
  }

  release(m) {
    this.held.delete(m);
    if (this.pedal && !this.stale.has(m)) this.sustained.add(m);
    this.stale.delete(m);
  }

  setPedal(down) {
    this.pedal = down;
    if (!down) this.sustained.clear();
  }

  pressInterval(m) {
    const earlier = this.recent.filter((p) => p !== m);
    this.recent = [...earlier, m].slice(-RECENT);
    for (const p of [...earlier].reverse()) {
      const res = judge(this.ex, [p, m], this.strict, this.anyKey);
      if (res.status === 'right') return res;
    }
    if (!earlier.length) return judge(this.ex, [m], this.strict, this.anyKey);
    return judge(this.ex, [earlier.at(-1), m], this.strict, this.anyKey);
  }

  pressSequence(m) {
    const next = judge(this.ex, [...this.attempt, m], this.strict, this.anyKey);
    if (next.status !== 'wrong') {
      this.attempt = next.status === 'right' ? [] : [...this.attempt, m];
      this.played = [...this.attempt];
      this.fresh = null;
      return next;
    }
    // In any key the first note sets the key, so a slip there would stick. After a wrong note, also try that
    // note as a fresh start: if this one continues the shape from it, carry on from there.
    if (this.anyKey && this.fresh) {
      const again = judge(this.ex, [this.fresh, m], this.strict, true);
      if (again.status !== 'wrong') {
        this.attempt = again.status === 'right' ? [] : [this.fresh, m];
        this.played = [...this.attempt];
        this.fresh = null;
        return again;
      }
    }
    if (this.anyKey) this.fresh = m;
    // Starting over from the first note is fine too.
    if (this.attempt.length && !this.anyKey && judge(this.ex, [m], this.strict).status !== 'wrong') {
      this.attempt = [m];
      this.played = [m];
      return { status: 'pending', marks: [{ midi: m, ok: true }], restarted: true };
    }
    return { ...next, at: this.attempt.length };
  }

  // The left-hand notes of the chord the current step is in: the latest step at or before it that has any.
  currentBass() {
    const shift = this.shift ?? 0;
    for (let j = this.step; j >= 0; j--) {
      const st = this.ex.steps[j];
      const split = (st.split ?? this.ex.split);
      const low = st.notes.map(midiOf).filter((x) => x < split);
      if (low.length) return low.map((x) => x + shift);
    }
    return [];
  }

  pressStep(m) {
    const steps = this.ex.steps;
    if (this.step >= steps.length) return { status: 'pending', marks: [], done: this.step }; // already finished
    // A step can finish on notes that were still sounding (a held bass, a common tone, the pedal). If the player
    // then strikes one of those notes again, it belongs to that finished step, not to the next one.
    if (this.restrike?.has(m)) {
      this.restrike.delete(m);
      return { status: 'pending', marks: [{ midi: m, ok: true }], done: this.step };
    }
    this.restrike = null;
    this.stepGot.push(m);
    let want = steps[this.step].notes.map(midiOf).sort((a, b) => a - b);
    if (this.anyKey && this.shift === null) {
      // The first step fixes the key: wait for as many notes as it has, then measure from its lowest.
      if (this.stepGot.length < want.length) return { status: 'pending', marks: this.stepGot.map((x) => ({ midi: x, ok: true })), done: 0 };
      this.shift = Math.min(...this.stepGot) - want[0];
    }
    want = want.map((x) => x + (this.shift ?? 0));
    const split = (steps[this.step].split ?? this.ex.split) + (this.shift ?? 0); // technique: hands split per step
    const fits = (x) => (this.strict ? want.includes(x) : want.some((w) => pcOf(w) === pcOf(x)));

    // Re-striking the bass of the chord you're on, under the melody, is neither progress nor a mistake.
    if (!fits(m) && m < split && this.currentBass().some((b) => (this.strict ? b === m : pcOf(b) === pcOf(m)))) {
      this.stepGot = this.stepGot.filter((x) => x !== m);
      return { status: 'pending', marks: [], done: this.step };
    }
    if (!fits(m)) {
      this.stepGot = this.stepGot.filter((x) => x !== m);
      return { status: 'wrong', marks: [{ midi: m, ok: false }], hand: m < split ? 'left' : 'right', step: steps[this.step], done: this.step };
    }
    // What counts for this step: notes struck during it, plus keys still held from before at exactly a wanted pitch.
    const sounding = [...new Set([...this.stepGot, ...this.live.filter((x) => want.includes(x))])];
    if (!matchStep(sounding, want, split, this.strict).ok) {
      return { status: 'pending', marks: sounding.map((x) => ({ midi: x, ok: true })), done: this.step };
    }
    this.playedSteps.push([...sounding].sort((a, b) => a - b));
    this.restrike = new Set(sounding.filter((x) => !this.stepGot.includes(x)));
    this.step += 1;
    this.progress = this.step;
    this.stepGot = [];
    return { status: this.step === steps.length ? 'right' : 'pending', marks: [], done: this.step };
  }
}
