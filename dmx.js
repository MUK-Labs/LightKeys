// ENTTEC DMX USB Pro (70304), API v1.44. No browser globals needed for packet tests.
const DMX = (() => {
  // The Monet 6in fixture in 9-channel mode. DMX addresses are one-based.
  const names = ['Dimmer', 'Red', 'Green', 'Blue', 'White', 'Amber', 'UV', 'Strobe', 'Presets'];
  const maxLights = Math.floor(512 / names.length);

  function validatePatch(addresses) {
    if (!Array.isArray(addresses) || !addresses.length || addresses.length > maxLights) {
      throw new Error('Choose between 1 and ' + maxLights + ' lamps.');
    }
    const used = new Map();
    for (const [i, address] of addresses.entries()) {
      if (!Number.isInteger(address) || address < 1 || address > 513 - names.length) {
        throw new Error(`Lamp ${i + 1} needs a start address from 1 to 504.`);
      }
      for (let ch = address; ch < address + names.length; ch++) {
        if (used.has(ch)) throw new Error(`Lamps ${used.get(ch)} and ${i + 1} both use channel ${ch}.`);
        used.set(ch, i + 1);
      }
    }
  }

  function patch(count = 8, start = 1, step = 10) {
    if (!Number.isInteger(count) || count < 1 || count > maxLights) {
      throw new Error(`Choose between 1 and ${maxLights} lamps.`);
    }
    const addresses = Array.from({ length: count }, (_, i) => start + i * step);
    validatePatch(addresses);
    return addresses;
  }

  // WLED8 control keys are spaced by octaves, independently of DMX addresses.
  function mapping(lamp, address) {
    const offsets = [0, 2, 4, 5, 7, 9, 11, 1, 3];
    return names.map((name, index) => ({
      name, channel: address + index,
      key: lamp <= 8 ? lamp * 12 + offsets[index] : null,
      path: lamp <= 8 ? `/monet${lamp}/${index + 1}/${index ? name.toLowerCase() : 'master'}` : null,
    }));
  }

  function universe(lights, master, blackout) {
    const channels = new Uint8Array(512);
    if (blackout) return channels;
    validatePatch(lights.map(light => light.address));
    for (const { address, values } of lights) {
      if (values.length !== names.length) throw new Error('Expected nine channels per lamp.');
      channels.set(values, address - 1);
      channels[address - 1] = Math.round(values[0] * master / 100);
    }
    return channels;
  }

  // Approximate the extra emitters for a display. UV is represented by violet.
  // Strobe and onboard programs are deliberately never flashed in the preview.
  function preview([, r, g, b, white, amber, uv]) {
    return [r + white + amber + uv * .44, g + white + amber * .56, b + white + uv]
      .map(value => Math.min(255, Math.round(value)));
  }

  function packet(channels) {
    if (!(channels instanceof Uint8Array) || channels.length !== 512) {
      throw new Error('Expected 512 DMX channel values.');
    }
    const frame = new Uint8Array(518);
    // Delimiter, label 6, 513-byte length (little-endian), DMX start code.
    frame.set([0x7e, 6, 1, 2, 0]);
    frame.set(channels, 5);
    frame[517] = 0xe7;
    return frame;
  }

  // Ask for widget parameters before sending any output. Serial reads may split
  // a reply, or include input DMX packets preceding it.
  async function checkPro(reader, writer) {
    const timeout = setTimeout(() => reader.cancel().catch(() => {}), 2500);
    const bytes = [];
    try {
      await writer.write(Uint8Array.of(0x7e, 3, 2, 0, 0, 0, 0xe7));
      while (true) {
        const { done, value } = await reader.read();
        if (done) throw new Error('No DMX USB Pro reply. Check the selected port and close QLC+.');
        for (const byte of value) {
          if (bytes.length === 0 && byte !== 0x7e) continue;
          bytes.push(byte);
          if (bytes.length < 4) continue;
          const size = bytes[2] + bytes[3] * 256;
          if (size <= 600 && bytes.length < size + 5) continue;
          if (byte === 0xe7 && bytes[1] === 3 && size === 5) return;
          bytes.length = 0;
        }
      }
    } finally {
      clearTimeout(timeout);
      reader.releaseLock();
    }
  }

  class Pro {
    constructor(port, onError) {
      this.port = port;
      this.onError = onError;
    }

    async open() {
      await this.port.open({ baudRate: 57600 });
      try {
        this.writer = this.port.writable.getWriter();
        await checkPro(this.port.readable.getReader(), this.writer);
        await this.writer.write(packet(new Uint8Array(512)));
      } catch (error) {
        this.writer?.releaseLock();
        await this.port.close().catch(() => {});
        throw error;
      }
    }

    send(channels) {
      if (this.closing) return;
      // Keep at most one waiting frame when a port is slower than the UI.
      this.next = packet(channels);
      if (!this.pending) this.pending = this.flush();
    }

    async flush() {
      try {
        while (this.next) {
          const frame = this.next;
          this.next = null;
          await this.writer.write(frame);
        }
      } catch (error) {
        this.failed = true;
        this.onError(error);
      } finally {
        this.pending = null;
      }
    }

    async close() {
      this.closing = true;
      this.next = null;
      try {
        await this.pending;
        if (!this.failed) await this.writer.write(packet(new Uint8Array(512)));
      } finally {
        this.writer.releaseLock();
        await this.port.close();
      }
    }
  }

  return { names, maxLights, patch, validatePatch, mapping, universe, preview, packet, Pro };
})();

if (typeof module !== 'undefined') module.exports = DMX;
