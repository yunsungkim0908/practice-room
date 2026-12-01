import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMessage } from '../js/midi.js';

const port = { id: 'kbd', name: 'Keystation' };

test('keys, pads and the pedal', () => {
  const on = parseMessage([0x90, 60, 100], port);
  assert.deepEqual([on.kind, on.number, on.pressed, on.label], ['note', 60, true, 'C4 key']);
  assert.equal(parseMessage([0x90, 60, 0], port).pressed, false);   // note-on with velocity 0 is a release
  assert.equal(parseMessage([0x80, 60, 64], port).pressed, false);
  const pad = parseMessage([0x99, 36, 90], port);                    // drum pad on channel 10
  assert.equal(pad.channel, 10);
  assert.notEqual(pad.sig, parseMessage([0x90, 36, 90], port).sig);  // same note, different channel: different button
  const pedal = parseMessage([0xb0, 64, 127], port);
  assert.deepEqual([pedal.kind, pedal.number, pedal.pressed], ['cc', 64, true]);
});

test('transport buttons: controllers, MIDI Machine Control, program changes', () => {
  const cc = parseMessage([0xb0, 115, 127], port);
  assert.deepEqual([cc.kind, cc.pressed, cc.label], ['cc', true, 'controller 115']);
  assert.equal(parseMessage([0xb0, 115, 0], port).pressed, false);
  const play = parseMessage([0xf0, 0x7f, 0x7f, 0x06, 0x02, 0xf7], port);
  assert.deepEqual([play.kind, play.label, play.pressed], ['mmc', 'Play button', true]);
  assert.equal(parseMessage([0xf0, 0x7f, 0x00, 0x06, 0x01, 0xf7], port).label, 'Stop button');
  assert.equal(parseMessage([0xc0, 4], port).label, 'program 5');
  // The same button on two devices is two different buttons.
  assert.notEqual(cc.sig, parseMessage([0xb0, 115, 127], { id: 'pads', name: 'Pads' }).sig);
});

test('messages that are never buttons are ignored', () => {
  assert.equal(parseMessage([0xf8], port), null);        // clock
  assert.equal(parseMessage([0xfe], port), null);        // active sensing
  assert.equal(parseMessage([0xd0, 40], port), null);    // channel pressure
  assert.equal(parseMessage([0xe0, 0, 64], port), null); // pitch bend
});
