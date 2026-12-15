// Cache the light distribution. Changing a color or fader only remaps brightness
// to RGB, so cycling palettes doesn't have to recompute the beams and haze.
function createStage(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let frame, maps, lights, master, blackout;
  const bell = x => Math.exp(-x * x);
  const clamp = x => Math.min(1, Math.max(x, 0));
  const mix = (a, b, t) => a + t * (b - a);
  const noise = Float32Array.from({ length: 65536 }, () => Math.random() - .5);
  function fog(x, y) {
    const i = (Math.floor(x) + 256 * Math.floor(y)) & 65535;
    const dx = x % 1;
    const dy = y % 1;
    return mix(mix(noise[i], noise[(i + 1) & 65535], dx),
      mix(noise[(i + 256) & 65535], noise[(i + 257) & 65535], dx), dy);
  }

  function build() {
    const w = canvas.width = Math.min(1680, Math.round(canvas.clientWidth * devicePixelRatio));
    const h = canvas.height = Math.min(920, Math.round(canvas.clientHeight * devicePixelRatio));
    if (!w || !h) return;
    frame = ctx.createImageData(w, h);
    const narrow = clamp((2.9 - w / h) / 1.25);
    const clearance = canvas.clientWidth < 650 ? 43 : canvas.clientWidth < 1130 ? 56 : 32;
    const top = Math.max(.18 + .09 * narrow, clearance / canvas.clientHeight + .06);
    const spacing = (.88 + .08 * narrow) / lights.length;
    const scale = Math.min(1.65, spacing / .218);
    const width = Math.ceil(w * .54 * scale);
    const texture = new Float32Array(w * h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const x = i / w, y = j / h;
        const cloud = .30 * fog(17 * x + 3 * y, 7 * y) + .21 * fog(44 * x, 20 * y + x)
          + .12 * fog(87 * x + 6 * y, 39 * y) + .06 * fog(160 * x, 85 * y);
        const grain = .1 * noise[(j * w + i) & 65535];
        const floor = .32 * fog(x * 65, j) + .23 * fog(x * 235, j) + grain;
        texture[j * w + i] = 1 + grain + mix(cloud, floor, clamp((y - .64) * 15));
      }
    }

    maps = lights.map((_, n) => {
      const position = (n - (lights.length - 1) / 2) * spacing;
      const start = .5 + position * (1 - (.22 - narrow * .19) * Math.min(1, scale * 1.4));
      const end = .5 + position;
      const offset = Math.round(((start + end) * w - width) / 2);
      const light = new Uint16Array(width * h);
      for (let j = 0; j < h; j++) {
        const y = j / h;
        const t = (y - top) / (.765 - top);
        const center = mix(start, end, t);
        const radius = .011 + .093 * Math.max(0, t);
        const dy = (y - top) / (w / h) / scale;
        const mist = bell((t - .84) * 1.6);
        for (let i = Math.max(0, -offset); i < Math.min(width, w - offset); i++) {
          const x = (i + offset) / w;
          const dx = (x - start) / scale;
          const spread = (x - center) / radius / scale;
          const distance = dx * dx + dy * dy;
          const halo = 1.45 * Math.exp(-distance * 720) + .24 * Math.exp(-distance * 80);
          const lens = 11 * bell(dx / .0115) * bell(dy / .0026);
          const poolX = (x - end) / .106 / scale;
          const poolY = (y - .765) / .061;
          const poolR = poolX * poolX + poolY * poolY;
          const pool = 1.8 * Math.exp(-poolR * 1.3) + .52 * Math.exp(-poolR * .57);
          const reflection = y > .765 ? .57 * bell(poolX * 1.7) * bell((y - .765) * 6.7) : 0;
          let beam = 0;
          if (t >= 0 && t < 1.14) {
            const edge = clamp((1.13 - Math.abs(spread)) / (.28 + t * .45));
            const shaft = .68 * bell(spread * 1.5) + .28 * edge + .19 * bell(spread * .78);
            beam = shaft * (1.85 / (1 + t * 5) + .29) * clamp((1.09 - t) * 8);
          }
          const haze = .19 * mist * bell((x - center) / .143 / scale);
          const value = (beam + pool + reflection + haze + halo) * texture[j * w + i] + lens;
          const taper = clamp(Math.min(i, width - i) / (.14 * width));
          light[j * width + i] = Math.round(320 * value * taper);
        }
      }
      return { light, start, top, offset, width, scale };
    });
  }

  function draw() {
    if (!frame) return;
    const { width: w, height: h, data } = frame;
    new Uint32Array(data.buffer).fill(0xff0a0605);
    maps.forEach(({ light, offset, width }, n) => {
      const { values } = lights[n];
      const strength = blackout ? 0 : values[0] * master / 25500;
      if (!strength) return;
      const channels = DMX.preview(values);
      const [red, green, blue] = channels.map(value => {
        const exposure = strength * (value / 255) ** 2;
        const table = new Uint8Array(5120);
        const ratio = Math.exp(-exposure / 320);
        let remaining = 255;
        for (let i = 0; i < table.length; i++) {
          table[i] = 255 - remaining;
          remaining *= ratio;
        }
        return table;
      });
      const first = Math.max(0, -offset), last = Math.min(width, w - offset);
      for (let y = 0; y < h; y++) {
        let p = (y * w + offset + first) * 4;
        for (let x = first; x < last; x++, p += 4) {
          const a = Math.min(5119, light[y * width + x]);
          data[p] += red[a];
          data[p + 1] += green[a];
          data[p + 2] += blue[a];
        }
      }
    });
    ctx.putImageData(frame, 0, 0);
    for (const [i, { start, top, scale }] of maps.entries()) {
      // Dark metal housings, with a little reflected color at the rim.
      const source = lights[i];
      const color = 'rgb(' + DMX.preview(source.values).join(',') + ')';
      const s = Math.min(w * .059 * scale, h * .14);
      ctx.save();
      ctx.translate(start * w, top * h);
      ctx.scale(s, s);
      ctx.rotate((.5 - start) * .86 * scale);
      ctx.fillStyle = '#09090d';
      ctx.fillRect(-.06, -2, .12, 1.38);
      const shell = ctx.createLinearGradient(-.36, 0, .36, 0);
      [[0,'#09090e'], [.18,'#25242e'], [.36,'#131319'], [.78,'#08080c'], [1,'#17171e']]
        .forEach(([pos, c]) => shell.addColorStop(pos, c));
      ctx.fillStyle = shell;
      ctx.fillRect(-.28, -.8, .56, .57);
      ctx.fillRect(-.34, -.33, .68, .28);
      ctx.fillRect(-.37, -.11, .74, .11);
      ctx.fillStyle = color;
      ctx.globalAlpha = blackout ? 0 : Math.sqrt(source.values[0] * master / 25500);
      ctx.beginPath();
      ctx.ellipse(0, 0, .31, .06, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  new ResizeObserver(() => {
    if (lights && (canvas.width !== Math.min(1680, Math.round(canvas.clientWidth * devicePixelRatio)) ||
      canvas.height !== Math.min(920, Math.round(canvas.clientHeight * devicePixelRatio)))) {
      build();
      draw();
    }
  }).observe(canvas);
  return (nextLights, nextMaster, nextBlackout) => {
    lights = nextLights;
    master = nextMaster;
    blackout = nextBlackout;
    if (!frame || maps.length !== lights.length) build();
    draw();
  };
}
