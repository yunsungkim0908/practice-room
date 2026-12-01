# Practice Room

Music theory and ear training with a MIDI keyboard, in the browser.

**Try it:** https://www.yunsungkim.com/practice-room/ (Chrome or Edge, with a MIDI keyboard plugged in).

## Run

```sh
python3 -m http.server 8765
```

Open http://localhost:8765 in **Chrome or Edge** (Safari and Firefox lack Web MIDI), allow MIDI access, press **Start**.
No keyboard? Click the on-screen keys or type `A W S E D F T G Y H U J K` (Z/X change octave).

## Modes

- **Play chords**: read a chord symbol, play it. Any voicing counts if the bass is right (turn on *Exact octave* for strict).
- **Play intervals**: play a given note and the interval above or below it.
- **Hear intervals / chords / melodies**: listen, then play it back. Melodies are preceded by the key chord.
  Turn on **Any key when listening** to play it back from any note: only the shape (chord type and inversion, interval size, melody degrees) has to match, and no starting note is shown.
- **Hear both hands**: two-hand material played to you, then played back. Choose under *Play*:
  - *Melodies over a bass*: 2- or 4-bar phrases over common progressions (I IV V I, I vi V I, I ii V I, ...), left hand on each downbeat, right-hand melody on top. A mistake tells you the bar, beat and hand, and you carry on from there.
  - *Single chords*: a left-hand bass (root, root + 5th, octaves, or root + 7th) under a right-hand chord. Each hand is checked separately.
  Works with *Any key when listening*.
- **Read both hands**: the same material written on the grand staff with bar lines. Play exactly what's written, in order (rhythm isn't checked); notes turn green as you go and the on-screen keys stay dark.
- **Technique** (Hanon-style, with suggested fingering): scales, arpeggios, broken triads up the scale (1-3-5-3) and chromatic scales (Hanon No. 40 fingering), in any major or harmonic minor key, hands together (an octave apart) or separately, 1 to 4 octaves. Long exercises page through 16 notes at a time, with 8va/8vb for very high or low passages.
- **Free play**: names whatever you hold (triads to 13ths, altered dominants, sus, 6/9, slash chords) and draws it on the staff.

Melodies, phrases and technique can be limited to chosen keys (none chosen means all keys). Items you miss come up more often. The answer is only shown when you ask for it (*Show answer* or Backspace). Practice set, options and stats are saved in the browser.

Sound is a sampled upright piano (FreePats "Upright Piano KW", public domain, stored in `samples/piano/`; see its README). A sustain pedal is understood.

Controls: **Next**, **Replay** and **Show answer** can live on your MIDI keyboard's own buttons or pads: open *Keyboard buttons*, click *Learn*, press the button (transport buttons, controller buttons, pads and program changes all work). Otherwise use `Enter`, `Space` and `Backspace`.

## Code

- `js/theory.js` spelling, intervals, chord and scale definitions
- `js/exercises.js` random exercise generation and answer checking
- `js/chordname.js` chord recognition for held notes
- `js/tracker.js` turns key presses into verdicts (what's sounding, not a log of presses)
- `js/fingering.js` finger suggestions: standard scale rule, Hanon's arpeggio fingering (No. 41), chord shapes, and a cost-based search for melodies
- `js/technique.js` Hanon-style scales, arpeggios and broken triads
- `js/staff.js`, `js/keyboard.js` SVG grand staff and piano
- `js/audio.js` sampled piano (synth fallback), `js/midi.js` Web MIDI input
- `js/app.js` UI and practice flow

Tests: `npm test` (Node 20+, no dependencies).
