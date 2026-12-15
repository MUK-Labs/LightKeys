const test = require('node:test');
const assert = require('node:assert/strict');
const Motion = require('../behaviors.js');
const DMX = require('../dmx.js');

function run(engine, seconds, energy, fps = 30) {
  const start = engine.time;
  for (let frame = 1; frame <= fps * seconds; frame++) {
    engine.frame(start + frame / fps, energy);
  }
  return engine.gains;
}

test('CC numbers select exact IDs and scale engagement independently on the chosen channel', () => {
  const config = { channel: 2, behavior: 20, engagement: 21 };
  for (let i = 0; i <= 4; i++) {
    assert.deepEqual(Motion.decodeCC([0xb1, 20, i], config), { behavior: i });
  }
  for (const msg of [[0xb0, 20, 1], [0xb1, 20, 5], [0x91, 20, 1], [0xb1, 7, 42], [0xf8]]) {
    assert.equal(Motion.decodeCC(msg, config), undefined);
  }
  for (const value of [0, 64, 127]) {
    assert.equal(Motion.decodeCC([0xb1, 21, value], config).engagement, value / 127);
  }
  assert.equal(Motion.decodeCC([0xbf, 12, 4], { ...config, channel: 0, behavior: 12 }).behavior, 4);
});

test('wander changes speed and direction, with narrower focus at high engagement', () => {
  function measure(level) {
    const engine = new Motion.Engine(1, 8, 0, 128, () => .5);
    let distance = 0, turns = 0, spread = 0;
    for (let frame = 1; frame <= 300; frame++) {
      const { position, direction } = engine;
      const gains = engine.frame(frame / 30, level);
      distance += Math.abs(engine.position - position);
      if (direction !== engine.direction) turns++;
      spread += gains.reduce((sum, gain) => sum + gain, 0);
    }
    return { distance, turns, spread };
  }
  const slow = measure(0), fast = measure(1);
  assert.ok(fast.distance > slow.distance * 10 && fast.turns > slow.turns && fast.spread < slow.spread);
});

test('accents require a new crossing and accept short CC peaks between frames', () => {
  const e = new Motion.Engine(2, 8, 0, 128, () => .5);
  for (const value of [.1, .9, .8, .53, .9]) e.input(value, .55, 1, 'midi');
  e.input(.99, .55, 1.8, 'midi');
  assert.equal(e.accents, 1);
  e.input(0, .55, 1.95, 'midi');
  e.input(.7, .55, 2, 'midi');
  e.input(0, .55, 2.01, 'midi');
  assert.equal(e.accents, 2);
  assert.equal(e.focus, 2);
  const gains = run(e, 3, 0);
  assert.equal(gains.indexOf(Math.max(...gains)), 2);
});

test('momentum builds with sustained energy and recedes slowly, independent of frame rate', () => {
  const a = new Motion.Engine(3, 8, 0), b = new Motion.Engine(3, 8, 0);
  const active = gains => gains.filter(x => x > .25).length;
  const initial = active(run(a, 1, 1));
  assert.ok(a.density < .15);
  assert.ok(active(run(a, 14, 1)) >= initial + 5);
  run(b, 15, 1, 60);
  assert.ok(Math.abs(a.density - b.density) < 1e-6);
  run(a, 7, 0);
  assert.ok(a.density > .5);
  run(a, 70, 0);
  assert.ok(a.density < .02);
});

test('beat clock follows kick tempo, rejects doubles and stops coasting in silence', () => {
  const clock = new Motion.BeatClock(0, 128);
  clock.tick(0, true);
  assert.equal(clock.step, -1);
  for (let i = 0; i < 6; i++) {
    clock.hit(i * .5);
    clock.hit(i * .5 + .09);
  }
  assert.equal(clock.step, 5);
  assert.equal(clock.period, .5);
  clock.tick(3.01, true);
  clock.hit(3.03);
  assert.equal(clock.step, 6);
  clock.tick(5, true);
  assert.equal(clock.step, 6);
  const free = new Motion.BeatClock(0, 120);
  free.tick(2, false);
  assert.equal(free.step, 4);
});

test('broadband level responds without repeated beats on sustained sound', () => {
  const audio = new Motion.Listener();
  const samples = new Float32Array(2048), bins = new Float32Array(1024).fill(-Infinity);
  assert.equal(audio.read(samples, bins, 23, 0, 0).level, 0);
  samples.fill(.25);
  bins[3] = -22;
  const attack = audio.read(samples, bins, 23, .04, 0);
  assert.ok(attack.kick && attack.level > .7);
  for (let i = 2; i < 40; i++) assert.equal(audio.read(samples, bins, 23, i * .04, 0).kick, false);
  samples.fill(0);
  bins.fill(-Infinity);
  for (let i = 40; i < 70; i++) audio.read(samples, bins, 23, i * .04, 0);
  assert.ok(audio.level < .01);
});

test('all lamp counts produce bounded output, preserve channel edits and respect blackout', () => {
  for (const count of [1, 2, 8, 56]) {
    const lights = DMX.patch(count, 1, 9).map(address =>
      ({ address, values: Uint8Array.of(175, 33, 99, 55, 11, 12, 10, 0, 0) }));
    for (let id = 0; id <= 4; id++) {
      const engine = new Motion.Engine(id, count, 0);
      const gains = run(engine, 3, .92);
      assert.ok(gains.every(g => g >= 0 && g <= 1));
      const current = Motion.apply(lights, gains);
      assert.deepEqual(DMX.universe(current, 100, true), new Uint8Array(512));
      current.forEach(({ values }, i) => {
        assert.equal(lights[i].values[0], 175);
        assert.ok(values[0] <= 175);
        assert.deepEqual(values.slice(1), lights[i].values.slice(1));
      });
    }
  }
});
