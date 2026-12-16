const test = require('node:test');
const assert = require('node:assert/strict');
const Bank = require('../presets.js');
const options = { behaviors: ['Manual', 'Wander'], palettes: ['Ocean'], maxLamps: 56 };
const state = () => ({
  behavior: 'Wander', engagement: 76, palette: 'Ocean', scheme: { energy: 'tension', color: 'scriabin' },
  lights: [0, 255].map(level => ({ values: Uint8Array.of(level, 1, 2, 3, 4, 5, 6, 7, 8) })),
});
const preset = slot => Bank.capture(slot, 'Scene ' + slot, state());
const roundTrip = presets => Bank.decode(Bank.encode(presets), options);

test('snapshots retain manual levels and custom emitters independently of motion and later edits', () => {
  const live = state();
  live.palette = null;
  const saved = Bank.capture(0, '  ', live);
  live.lights[0].values.fill(200);
  live.scheme.energy = 'off';
  assert.equal(saved.name, 'Preset 0');
  assert.equal(saved.scheme.energy, 'tension');
  assert.deepEqual(saved.levels, [0, 255]);
  assert.deepEqual(saved.colors[0], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(roundTrip([saved]), [saved]);
  assert.equal(preset(1).colors, undefined);
});

test('portable banks hold 128 slots, sort by slot, and only merge over matching slots', () => {
  const all = Array.from({ length: 128 }, (_, i) => preset(i));
  assert.deepEqual(roundTrip([...all].reverse()), all);
  const replacement = { ...preset(0), engagement: 0 };
  assert.deepEqual(Bank.merge([preset(5), preset(0)], [replacement, preset(127)]),
    [replacement, preset(5), preset(127)]);
  const old = preset(8);
  delete old.scheme;
  assert.deepEqual(roundTrip([old])[0].scheme, { energy: 'off', color: 'off' });
});

test('invalid banks fail before applying any slots', () => {
  assert.throws(() => Bank.decode('bad JSON', options));
  assert.throws(() => Bank.decode('{"format":"LightKeys","version":2,"presets":[]}', options));
  for (const change of [{ slot: -1 }, { slot: 128 }, { slot: 2 }, { name: '' }, { name: 'a'.repeat(65) },
    { levels: [] }, { levels: Array(57).fill(0) }, { levels: [256] }, { engagement: 127.5 },
    { palette: 'Unknown' }, { behavior: 'Unknown' }, { palette: null, colors: [[1, 2]] },
    { scheme: { energy: 'velocity', color: 'unknown' } }]) {
    assert.throws(() => roundTrip([preset(2), { ...preset(1), ...change }]));
  }
});
