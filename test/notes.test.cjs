const test = require('node:test');
const assert = require('node:assert/strict');
const Piano = require('../notes.js');

function chord(notes, velocity = 100) {
  const player = new Piano.Player();
  for (const note of notes) player.receive('keys', [0x90, note, velocity], 0);
  player.sample(0);
  return player;
}

test('velocity sums attacks, follows dynamics and decays between notes', () => {
  const quiet = chord([60], 25).sample(.03).velocity;
  const loud = chord([60], 120).sample(.03).velocity;
  const player = chord([60, 64, 67], 50);
  const peak = player.sample(.03).velocity;
  assert(0 < quiet && quiet < loud && loud < peak && peak < 1);
  assert(player.sample(1).velocity < .2);
  player.receive('keys', [0x90, 60, 100], 1);
  assert(player.sample(1).velocity > .6);
  assert(player.sample(5).velocity < .001);
});

test('each composer maps all twelve roots and their major and minor inversions', () => {
  for (let root = 0; root < 12; root++) {
    for (const colors of Object.values(Piano.colors)) assert.match(colors[root], /^#[a-f0-9]{6}$/);
    for (const third of [3, 4]) {
      const keys = [48 + root, 48 + root + third, 55 + root];
      for (let inversion = 0; inversion < 3; inversion++) {
        assert.equal(chord(keys).sample(.1).root, root);
        keys.push(keys.shift() + 12);
      }
    }
  }
});

test('staggered attacks settle on a root and releases leave a short tail', () => {
  const player = chord([64]);
  player.receive('keys', [0x90, 67, 55], .02);
  player.receive('keys', [0x90, 72, 81], .03);
  assert.equal(player.sample(.04).root, null);
  assert.equal(player.sample(.12).root, 0);
  player.receive('keys', [0xb0, 123, 0], .15);
  assert.equal(player.sample(.16).root, 0);
  assert.equal(player.sample(.4).root, null);
});

test('note-offs, zero velocity, sustain and panic are scoped to port and channel', () => {
  const player = chord([60, 64]);
  const send = (status, key, value, port = 'keys') => player.receive(port, [status, key, value], .1);
  send(0xb0, 64, 127);
  send(0x80, 60, 64);
  send(0x90, 64, 0);
  send(0x91, 60, 90);
  send(0x90, 60, 90, 'other');
  const state = player.sample(.1);
  assert.equal(state.count, 4);
  assert.deepEqual(state.pitches, [0, 4]);
  send(0xb0, 64, 0);
  assert.equal(player.sample(.1).count, 2);
  send(0xb1, 120, 0);
  assert.equal(player.sample(.1).count, 1);
  send(0x80, 60, 0, 'other');
  assert.equal(player.sample(.1).count, 0);
  assert.equal(send(0xb0, 21, 100), false);
  assert.equal(send(0x90, 60, 128), false);
});

test('Tension responds to note density and interval roughness with a longer release', () => {
  const relaxed = chord([60, 67]).sample(1).tension;
  const tense = chord([60, 61]).sample(1).tension;
  const cluster = chord([60, 61, 62, 66, 67]);
  const first = cluster.sample(1).tension;
  assert(first > tense && tense > relaxed);
  assert(cluster.sample(3).tension > first);
  cluster.receive('keys', [0xb0, 123, 0], 3);
  assert(cluster.sample(4).tension > .3);
  assert(cluster.sample(35).tension < .002);
});

test('a very short note gets a color even when released before the next animation frame', () => {
  const player = new Piano.Player();
  player.receive('piano', [0x90, 62, 100], 0);
  player.receive('piano', [0x80, 62, 0], .01);
  assert.equal(player.sample(.03).count, 0);
  assert.equal(player.sample(.12).root, 2);
  assert.equal(player.sample(.4).root, 2);
  assert.equal(player.sample(.6).root, null);
});
