const test = require('node:test');
const assert = require('node:assert/strict');
const MidiMap = require('../midi.js');

const counts = { behavior: 5, palette: 5 };
function mapped(saved, n = 8) {
  const settings = MidiMap.restore(saved, 56);
  MidiMap.extend(settings.cc, n);
  return settings;
}
function decode(cc, value, settings = mapped()) {
  return MidiMap.decode({ cc, value }, settings, counts);
}

test('accepts only well-formed control changes on the selected MIDI channel', () => {
  for (const message of [[0xb0, 20, 1], [0x91, 20, 1], [0xb1, 23], [0xf8], [0xb1, 255, 0], [0xb1, 22, -1]]) {
    assert.equal(MidiMap.read(message, 2), undefined);
  }
  assert.deepEqual(MidiMap.read([0xb1, 20, 3], 2), { cc: 20, value: 3 });
  assert.deepEqual(MidiMap.read([0xbf, 0, 127], 0), { cc: 0, value: 127 });
});

test('behavior and palette each accept exact independent values', () => {
  for (const [cc, target] of [[20, 'behavior'], [22, 'palette']]) {
    for (let i = 0; i < 5; i++) assert.deepEqual(decode(cc, i), { target, value: i });
    assert.equal(decode(cc, 5), undefined);
    assert.equal(decode(cc, 127), undefined);
  }
});

test('knob mode partitions the full CC range without changing the other selector', () => {
  const settings = mapped({ knob: { palette: true } });
  const seen = new Set();
  for (let value = 0; value < 128; value++) seen.add(decode(22, value, settings).value);
  assert.deepEqual([...seen], [0, 1, 2, 3, 4]);
  assert.equal(decode(22, 127, settings).value, 4);
  assert.equal(decode(20, 127, settings), undefined);
});

test('master, engagement and per-lamp CCs have independent continuous values', () => {
  const settings = mapped();
  const levels = [[21, 'engagement'], [23, 'master']];
  for (let i = 1; i <= 8; i++) levels.push([23 + i, 'lamp' + i]);
  for (const [cc, target] of levels) {
    for (const value of [0, 64, 127]) {
      assert.deepEqual(decode(cc, value, settings), { target, value: value / 127 });
    }
  }
  assert.equal(decode(32, 127, settings), undefined);
});

test('existing settings migrate and survive a save, including CC zero and cleared fields', () => {
  const settings = mapped({ behavior: 22, engagement: 31 });
  assert.equal(settings.cc.behavior, 22);
  assert.equal(settings.cc.engagement, 31);
  assert.equal(new Set(Object.values(settings.cc)).size, 13);
  settings.cc.palette = 0;
  settings.knob.palette = true;
  settings.cc.lamp2 = null;
  const restored = mapped(JSON.parse(JSON.stringify(settings)));
  assert.deepEqual(restored, settings);
  assert.equal(decode(0, 127, restored).value, 4);
  assert.equal(decode(25, 100, restored), undefined);
});

test('resizing keeps assignments unique up to 56 lamps', () => {
  const { cc } = mapped();
  cc.lamp1 = 32;
  MidiMap.extend(cc, 56);
  assert.equal(cc.lamp1, 32);
  assert.equal(new Set(Object.values(cc)).size, 61);
  assert.ok(Object.values(cc).every(value => value >= 0 && value <= 127));
  MidiMap.extend(cc, 2);
  assert.equal(cc.lamp56, 79);
});

test('preset recall is an exact 7-bit slot and preserves previously learned controls', () => {
  for (let slot = 0; slot <= 127; slot++) {
    assert.deepEqual(decode(19, slot), { target: 'preset', value: slot });
  }
  const settings = mapped({ cc: { lamp2: 19, behavior: 61 } });
  assert.equal(settings.cc.lamp2, 19);
  assert.equal(settings.cc.behavior, 61);
  assert.notEqual(settings.cc.preset, 19);
  assert.equal(decode(settings.cc.preset, 77, settings).value, 77);
  assert.equal(decode(19, 77, settings).target, 'lamp2');
});
