const test = require('node:test');
const assert = require('node:assert/strict');
const DMX = require('../dmx.js');

test('WLED8 control keys map to the nine physical slots per Monet lamp', () => {
  const starts = DMX.patch();
  assert.deepEqual(starts, [1, 11, 21, 31, 41, 51, 61, 71]);
  const keys = [12, 14, 16, 17, 19, 21, 23, 13, 15];
  const names = ['master', 'red', 'green', 'blue', 'white', 'amber', 'uv', 'strobe', 'presets'];
  starts.forEach((start, i) => {
    DMX.mapping(i + 1, start).forEach(({ key, path, channel }, j) => {
      assert.equal(key, keys[j] + i * 12);
      assert.equal(path, '/monet' + (i + 1) + '/' + (j + 1) + '/' + names[j]);
      assert.equal(channel, start + j);
    });
  });
  assert.equal(DMX.mapping(9, 81)[0].key, null);
});

test('patch fits in one universe without collisions', () => {
  assert.deepEqual(DMX.patch(3, 10, 9), [10, 19, 28]);
  assert.equal(DMX.patch(56, 9, 9).at(-1), 504);
  assert.throws(() => DMX.patch(0));
  assert.throws(() => DMX.patch(57, 1, 9));
  assert.throws(() => DMX.patch(52));
  for (const bad of [[0], [1, 9], [505], [7, 7], [1.5], []]) {
    assert.throws(() => DMX.validatePatch(bad));
  }
});

test('master scales dimmers only, gaps stay zero, blackout clears all 512 slots', () => {
  const lights = DMX.patch().map((address, i) => ({
    address, values: [255, 99, 87, 50, 20, 118, 5, 64, i + 1],
  }));
  const data = DMX.universe(lights, 50, false);
  assert.equal(data.length, 512);
  for (const [i, lamp] of lights.entries()) {
    assert.deepEqual(Array.from(data.slice(i * 10, i * 10 + 10)), [128, ...lamp.values.slice(1), 0]);
  }
  assert.ok(data.slice(79).every(x => x === 0));
  assert.deepEqual(DMX.universe(lights, 100, true), new Uint8Array(512));
});

test('Pro label 6 sends start code and 512 data bytes including delimiter values', () => {
  const values = [255, 0x7e, 0xe7, 0, 0, 1, 2, 3, 77];
  const frame = DMX.packet(DMX.universe([{ address: 504, values }], 100, false));
  assert.equal(frame.length, 518);
  assert.deepEqual([...frame.slice(0, 5)], [0x7e, 6, 1, 2, 0]);
  assert.deepEqual([...frame.slice(-10)], [...values, 0xe7]);
  assert.throws(() => DMX.packet(new Uint8Array(79)));
});

function serial(reply, write = () => {}) {
  const port = {
    frames: [],
    async open(options) { assert.equal(options.baudRate, 57600); },
    readable: new ReadableStream({
      start(controller) {
        reply.forEach(chunk => controller.enqueue(Uint8Array.from(chunk)));
        controller.close();
      },
    }),
    writable: new WritableStream({
      write(bytes) { port.frames.push(bytes); return write(bytes); },
    }),
    async close() {
      assert.equal(port.readable.locked || port.writable.locked, false);
      port.closed = true;
    },
  };
  return port;
}

const response = [[0x7e, 5, 2, 0, 0, 0, 0xe7, 0x7e, 3], [5, 0, 1, 1], [9, 1, 40, 0xe7]];
const zeros = DMX.packet(new Uint8Array(512));

test('split Pro reply, initial blackout, coalescing, final blackout and release', async () => {
  const port = serial(response);
  const pro = new DMX.Pro(port, assert.fail);
  await pro.open();
  assert.deepEqual([...port.frames[0]], [0x7e, 3, 2, 0, 0, 0, 0xe7]);
  assert.deepEqual(port.frames[1], zeros);
  for (const level of [22, 33, 44]) pro.send(new Uint8Array(512).fill(level));
  await pro.pending;
  assert.deepEqual(port.frames.slice(2).map(p => p[5]), [22, 44]);
  await pro.close();
  assert.equal(port.closed, true);
  assert.deepEqual(port.frames.at(-1), zeros);
});

test('unrecognized device receives no DMX output', async () => {
  const port = serial([[0x7e, 3, 1, 0, 0, 0xe7]]);
  await assert.rejects(new DMX.Pro(port, assert.fail).open(), /No DMX USB Pro reply/);
  assert.equal(port.frames.length, 1);
  assert.ok(port.closed);
});

test('write failure releases the serial port', async () => {
  const port = serial(response, frame => { if (frame[5]) throw new Error('Unplugged'); });
  let message;
  const pro = new DMX.Pro(port, err => { message = err.message; });
  await pro.open();
  pro.send(new Uint8Array(512).fill(100));
  await pro.pending;
  assert.equal(message, 'Unplugged');
  await pro.close();
  assert.ok(port.closed);
});
