// MIDI notes are an input to the desk, independent of the selected behavior.
const Piano = (() => {
  const pitchNames = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  // RGB interpretations of the descriptions in Spence & Di Stefano, Table 5.
  // Both are indexed chromatically from C and applied to the inferred root.
  const colors = {
    scriabin: ['#ff2525', '#8841ff', '#ffe132', '#8ca6c3', '#b6e4ff', '#ab1022',
      '#218aff', '#ff805a', '#b32cfa', '#43ee62', '#7897b8', '#95d6ff'],
    rimsky: ['#ffffff', '#924532', '#ffdd6e', '#506589', '#164be7', '#44db53',
      '#79a591', '#da9c48', '#9283ac', '#ff95cb', '#4b4570', '#204389'],
  };
  const valid = scheme => ['off', 'velocity', 'tension'].includes(scheme?.energy) &&
    ['off', ...Object.keys(colors)].includes(scheme?.color);
  const defaults = () => ({ energy: 'off', color: 'off' });
  const byte = v => Number.isInteger(v) && v >= 0 && v <= 127;

  // Score each sounding pitch class for thirds, fifths and sevenths above it.
  // Bass, recent attacks and continuity break ties, including ambiguous dyads.
  function findRoot(weights, bass, previous) {
    const intervals = [1.4, -.4, .08, .9, .92, .08, .12, 1, .03, .17, .45, .34];
    let best = -Infinity, choice = null;
    for (let root = 0; root < 12; root++) {
      if (!weights[root]) continue;
      let score = (root === bass ? .23 : 0) + (root === previous ? .12 : 0);
      for (let i = 0; i < 12; i++) score += weights[(root + i) % 12] * intervals[i];
      if (score > best) { best = score; choice = root; }
    }
    return choice;
  }

  // A musical control curve, with the largest weights for seconds and tritones.
  function tension(pitches) {
    const roughness = [0, 1, .52, .14, .12, .04, .85];
    let sum = 0, pairs = 0;
    for (let i = 0; i < pitches.length; i++) {
      for (let j = 0; j < i; j++) {
        const d = Math.abs(pitches[i] - pitches[j]);
        sum += roughness[Math.min(d, 12 - d)];
        pairs++;
      }
    }
    return pairs ? sum / pairs : 0;
  }

  class Player {
    constructor() {
      this.parts = new Map();
      this.velocity = this.density = this.momentum = 0;
      this.root = this.candidate = null;
      this.time = null;
    }

    // Keep pedal and key state separate for every port and MIDI channel.
    receive(port, [status, key, value], now) {
      if (!byte(key) || !byte(value)) return false;
      const type = status & 0xf0;
      if (type !== 0x80 && type !== 0x90 && !(type === 0xb0 && [64, 120, 121, 123].includes(key))) return false;
      const id = typeof port === 'symbol' ? port : port + ':' + (status & 15);
      let part = this.parts.get(id);
      if (!part) {
        part = { port, pedal: false, keys: new Map(), recent: new Map() };
        this.parts.set(id, part);
      }
      this.decay(now);
      if (type === 0xb0) {
        part.pedal = key === 64 && value >= 64;
        if (key === 120 || key === 123) {
          part.keys.clear();
          part.recent.clear();
        }
        else if (!part.pedal) {
          for (const [k, note] of part.keys) if (!note.down) part.keys.delete(k);
        }
      } else if (type === 0x90 && value > 0) {
        part.keys.set(key, { down: true, time: now });
        part.recent.set(key, now);
        this.velocity = Math.min(4, this.velocity + value / 127);
        this.density = Math.min(12, this.density + 1);
      } else if (part.pedal && part.keys.has(key)) {
        part.keys.get(key).down = false;
      } else {
        part.keys.delete(key);
      }
      return true;
    }

    decay(now) {
      const dt = this.time === null ? 0 : Math.max(0, now - this.time);
      this.time = now;
      this.velocity *= Math.exp(-dt / .42);
      this.density *= Math.exp(-dt / 1.65);
    }

    sample(now) {
      this.decay(now);
      const dt = Math.max(0, now - (this.frame ?? now));
      this.frame = now;
      let lowest = Infinity, count = 0;
      const weights = Array(12).fill(0);
      for (const { keys } of this.parts.values()) {
        for (const [key, note] of keys) {
          const weight = (note.down ? .8 : .18) + .35 * Math.exp(-(now - note.time) / .55);
          weights[key % 12] = Math.max(weights[key % 12], weight);
          lowest = Math.min(lowest, key);
          count++;
        }
      }
      const pitches = pitchNames.map((_, i) => i).filter(i => weights[i]);
      // Remember short strikes for root inference only. A staccato note can
      // start and end between animation frames, even on the on-screen keys.
      for (const { recent } of this.parts.values()) {
        for (const [key, time] of recent) {
          const age = now - time;
          if (age >= .32) recent.delete(key);
          else weights[key % 12] = Math.max(weights[key % 12], .75 * (1 - age / .32));
        }
      }
      const next = findRoot(weights, lowest % 12, this.root);
      if (next !== this.candidate) {
        this.candidate = next;
        this.since = now;
      }
      // Group slightly staggered attacks and bridge short rests between chords.
      if (now - this.since >= (next === null ? .18 : .055)) this.root = next;
      const target = Math.min(1, count * .07 + this.density * .065 + tension(pitches) * .46);
      this.momentum += (target - this.momentum) * -Math.expm1(-dt / (target > this.momentum ? 1.35 : 4));
      return { pitches, count, root: this.root, velocity: -Math.expm1(-1.3 * this.velocity), tension: this.momentum };
    }
  }

  return { pitchNames, colors, valid, defaults, Player };
})();
if (typeof module !== 'undefined') module.exports = Piano;

function createKeys(settings, save, changed) {
  const get = selector => document.querySelector(selector);
  const now = () => performance.now() / 1000;
  const dialog = get('#keys-dialog'), keyboard = get('#keyboard');
  const energy = get('#key-energy'), color = get('#key-color');
  const monitor = get('#key-monitor'), button = get('#keys');
  const screen = Symbol('screen');
  let player = new Piano.Player(), ports = [], demo = false;
  let active = false, level = 0, tint = null, lastFrame;
  const enabled = () => settings.scheme.energy !== 'off' || settings.scheme.color !== 'off';
  const driving = () => settings.scheme.energy !== 'off' && (ports.length > 0 || demo);

  function describe() {
    energy.value = settings.scheme.energy;
    color.value = settings.scheme.color;
    get('#energy-description').textContent = {
      off: 'Use the slider, a CC or Mic for Engagement.',
      velocity: 'Each attack adds its velocity. Closely spaced notes build up and fade quickly.',
      tension: 'Dense playing and tense intervals build Engagement, then fade over several seconds.',
    }[energy.value];
    get('#color-description').textContent = color.value === 'off'
      ? 'Keep the selected palette.'
      : 'The estimated chord root colors the lamps. Release the keys to return to the palette.';
    button.classList.toggle('configured', enabled());
    get('#key-setup').textContent = !ports.length
      ? 'Enable MIDI and connect a keyboard, or play the keys below to try it.'
      : 'Play your keyboard or the keys below. Mic takes priority over note energy.';
    get('#key-status').hidden = !enabled();
    const names = [energy, color].filter(field => field.value !== 'off').map(field => field.selectedOptions[0].text);
    const port = get('#note-port').selectedOptions[0]?.text;
    const channel = settings.noteChannel ? ' · Ch ' + settings.noteChannel : '';
    get('#key-status').textContent = ports.length ? 'Keys · ' + port + channel + ' · ' + names.join(' + ')
      : names.join(' + ') + ' · waiting for notes';
    get('#key-status').classList.toggle('warning', !ports.length);
    get('#input-state').hidden = get('#mic-state').hidden && get('#midi-state').hidden && !enabled();
  }

  function sample(time) {
    const data = player.sample(time);
    const { pitches, root, count } = data;
    const { energy, color } = settings.scheme;
    level = data[energy] || 0;
    const target = root !== null && Piano.colors[color]?.[root];
    const dt = Math.max(0, time - (lastFrame ?? time));
    lastFrame = time;
    if (target || tint) {
      const rgb = target && [1, 3, 5].map(i => parseInt(target.slice(i, i + 2), 16));
      tint ??= { rgb, amount: 0 };
      if (target) tint.rgb = tint.rgb.map((v, i) => v + (rgb[i] - v) * -Math.expm1(-dt / .085));
      tint.amount += ((target ? 1 : 0) - tint.amount) * -Math.expm1(-dt / (target ? .08 : .15));
      if (!target && tint.amount < .003) tint = null;
    }
    const label = root === null ? '' : 'Root ≈ ' + Piano.pitchNames[root];
    const text = [label, count + (count === 1 ? ' note' : ' notes'),
      energy !== 'off' ? Math.round(level * 100) + '%' : ''].filter(Boolean).join(' · ');
    if (monitor.textContent !== text) monitor.textContent = text;
    const indicator = get('#key-root');
    indicator.hidden = !target;
    if (indicator.textContent !== label) indicator.textContent = label;
    for (const element of [monitor, indicator]) element.style.setProperty('--key-color', target || 'var(--accent)');
    if (dialog.open) {
      for (const [i, key] of [...keyboard.children].entries()) key.classList.toggle('played', pitches.includes(i));
    }
    active = Boolean(count || player.candidate !== null || root !== null || tint || level > .001);
  }

  function reset() {
    player = new Piano.Player();
    active = demo = false;
    tint = lastFrame = null;
    sample(now());
    describe();
    changed();
  }

  function setScheme(scheme) {
    settings.scheme = { ...scheme };
    if (scheme.color === 'off') tint = null;
    save();
    describe();
    sample(now());
    changed();
  }
  energy.onchange = color.onchange = () => setScheme({ energy: energy.value, color: color.value });
  button.onclick = () => {
    dialog.showModal();
    describe();
    sample(now());
  };
  get('#clear-keys').onclick = reset;
  dialog.onclose = () => {
    if (!demo) return;
    demo = false;
    player.parts.delete(screen);
    sample(now());
    changed();
  };

  function receive(port, data) {
    if (!enabled() && !dialog.open && !active) return;
    const time = now();
    if (!player.receive(port, data, time)) return;
    if (!active) player.frame = time;
    active = true;
    changed();
  }
  // An octave for auditioning both mappings without MIDI access.
  let white = 0;
  for (const [i, name] of Piano.pitchNames.entries()) {
    const key = document.createElement('button');
    key.textContent = name;
    key.setAttribute('aria-label', 'Play ' + name);
    if (name.length === 2) {
      key.className = 'black-key';
      key.style.left = (white * 100 / 7) + '%';
    } else white++;
    const play = value => {
      demo = true;
      receive(screen, [0x90, 60 + i, value]);
    };
    key.onpointerdown = event => {
      event.preventDefault();
      key.setPointerCapture(event.pointerId);
      play(96);
    };
    key.onlostpointercapture = () => play(0);
    key.onkeydown = event => {
      if (!event.repeat && [' ', 'Enter'].includes(event.key)) play(96);
    };
    key.onkeyup = event => {
      if ([' ', 'Enter'].includes(event.key)) play(0);
    };
    key.onblur = () => { if (demo) play(0); };
    keyboard.append(key);
  }

  describe();
  return {
    receive, reset, setScheme, sample,
    connected(next) {
      const missing = ports.filter(id => !next.includes(id));
      ports = next;
      if (missing.length && !next.length) return reset();
      for (const [id, part] of player.parts) if (missing.includes(part.port)) player.parts.delete(id);
      describe();
      changed();
    },
    get driving() { return driving(); },
    get active() { return active; },
    get tint() { return tint; },
    get level() { return level; },
  };
}
