// Times are in seconds. Each behavior produces a gain per lamp, independent of
// the fixture channels, so the same motion applies to the screen and USB.
const Motion = (() => {
  const names = ['Manual', 'Wander', 'Accents', 'Momentum', 'Beat chase'];
  const clamp = x => Math.min(1, Math.max(0, x));
  const follow = (value, target, dt, seconds) =>
    value + (target - value) * -Math.expm1(-dt / seconds);
  const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

  function decodeCC([status, cc, value], settings) {
    if ((status & 0xf0) !== 0xb0 || !Number.isInteger(value) || value < 0 || value > 127) return;
    if (settings.channel && (status & 15) + 1 !== settings.channel) return;
    if (cc === settings.behavior && value < names.length) return { behavior: value };
    if (cc === settings.engagement) return { engagement: value / 127 };
  }

  // Audio is analyzed in memory. Broadband RMS drives engagement, while
  // a separate adaptive low-band detector responds to kick attacks.
  class Listener {
    constructor() {
      this.level = 0;
      this.bass = 0;
      this.previous = 0;
      this.lastHit = -Infinity;
    }

    read(samples, spectrum, binWidth, now, gainDB) {
      const dt = Math.min(.12, Math.max(0, now - (this.time ?? now - .03)));
      this.time = now;
      let sum = 0;
      for (const x of samples) sum += x * x;
      const dB = 10 * Math.log10(sum / samples.length + 1e-12) + gainDB;
      const target = clamp((dB + 57) / 39);
      this.level = follow(this.level, target, dt, target > this.level ? .024 : .135);
      let power = 0;
      for (let k = Math.ceil(35 / binWidth); k * binWidth <= 165; k++) {
        power += 10 ** (spectrum[k] / 10);
      }
      const bass = Math.sqrt(power) * 10 ** (gainDB / 20);
      const kick = now - this.lastHit >= .26 && target > .1 &&
        bass > Math.max(.0015, this.bass * 1.65) && bass > this.previous * 1.12;
      if (kick) this.lastHit = now;
      this.bass = follow(this.bass, bass, dt, .36);
      this.previous = bass;
      return { level: this.level, kick };
    }
  }

  class BeatClock {
    constructor(now, bpm) {
      this.step = -1;
      this.last = -Infinity;
      this.lastHit = -Infinity;
      this.period = 60 / bpm;
      this.next = now;
      this.intervals = [];
    }

    // Reject double triggers. A measured beat corrects the phase of a nearby
    // prediction instead of advancing the lights twice.
    hit(now) {
      const gap = now - this.lastHit;
      if (gap < .26) return;
      if (gap > 1.05) this.intervals = [];
      else {
        this.intervals.push(gap);
        if (this.intervals.length > 6) this.intervals.shift();
        this.period = Math.min(1, Math.max(.3, median(this.intervals)));
      }
      this.lastHit = now;
      if (now - this.last > .16) this.step++;
      this.last = now;
      this.next = now + this.period;
    }

    tick(now, listening) {
      // Wait for a kick in mic mode. Only coast across short gaps once the
      // incoming beat has established a tempo.
      if (listening && (this.intervals.length < 2 || now - this.lastHit > this.period * 2.15)) return;
      if (now < this.next) return;
      const skipped = Math.floor((now - this.next) / this.period);
      this.step += skipped + 1;
      this.last = this.next + skipped * this.period;
      this.next = this.last + this.period;
    }
  }

  class Engine {
    constructor(id, count, now, bpm = 128, random = Math.random) {
      this.id = id;
      this.count = count;
      this.random = random;
      this.time = now;
      this.gains = new Float32Array(count).fill(1);
      this.position = 0;
      this.direction = 1;
      this.speed = 1;
      this.turn = now + .5;
      this.density = 0;
      this.armed = true;
      this.accents = 0;
      this.lastAccent = -Infinity;
      this.focus = 0;
      this.clock = new BeatClock(now, bpm);
    }

    // Process edges on input, including a high/low CC pair between two frames.
    input(level, threshold, now, source) {
      if (level <= threshold * .68) this.armed = true;
      if (!this.armed || level < threshold) return;
      this.armed = false;
      if (this.id === 4 && source === 'midi') this.clock.hit(now);
      if (this.id !== 2 || now - this.lastAccent < .11) return;
      this.accents++;
      this.lastAccent = now;
      const step = this.random() < .25 ? -1 : 1;
      this.focus = (this.focus + step + this.count) % this.count;
    }

    frame(now, level, listening = false) {
      const dt = Math.min(.25, Math.max(0, now - this.time));
      this.time = now;
      const n = this.count;
      if (this.id === 0) return this.gains;
      if (this.id === 1) {
        if (now >= this.turn) {
          if (this.random() < .18 + .52 * level) this.direction *= -1;
          this.speed = .64 + this.random() * .86;
          this.turn = now + (.18 + 2.6 * (1 - level) ** 2) * (.7 + this.random());
        }
        this.position += dt * this.direction * this.speed * (.24 + 6.4 * level ** 2);
      } else if (this.id === 3) {
        this.density = follow(this.density, level, dt, level > this.density ? 7 : 18);
        this.position += dt * (.15 + this.density * .56);
      } else if (this.id === 4) {
        this.clock.tick(now, listening);
      }

      for (let i = 0; i < n; i++) {
        let target;
        if (this.id === 1) {
          const d = Math.abs((this.position - i) % n);
          const distance = Math.min(d, n - d);
          const width = 1.14 - .49 * level;
          target = n === 1 ? .58 + .4 * Math.cos(this.position) :
            .025 + .975 * Math.exp(-((distance / width) ** 2));
        } else if (this.id === 2) {
          const phase = 2 * Math.PI * (i - this.focus) / n;
          const bump = Math.exp(-(now - this.lastAccent) / .32);
          target = .13 + (.45 + .22 * level + .2 * bump) * (.5 + .5 * Math.cos(phase));
        } else if (this.id === 3) {
          // Stagger the lamps spatially. More cross their individual lighting
          // thresholds as the accumulated energy rises.
          const rank = (i * .618034) % 1;
          const wave = Math.sin(i * 2.4 + this.position);
          const active = clamp((this.density - rank + .12 + .075 * wave) * 4);
          target = (.07 + .93 * Math.sqrt(this.density)) * active * (.82 + .18 * wave);
        } else {
          const { last, period, step } = this.clock;
          const pulse = Math.exp(-(now - last) / (period * .52));
          const lead = i === step % n;
          const opposite = i === (step + Math.ceil(n / 2)) % n;
          target = .055 + pulse * (lead ? .55 + .39 * level : opposite ? .56 * level : .1 * level);
        }
        this.gains[i] = follow(this.gains[i], target, dt, this.id === 4 ? .04 : this.id === 2 ? .14 : .065);
      }
      return this.gains;
    }
  }

  function apply(lights, gains) {
    return lights.map(({ address, values }, i) => {
      const copy = values.slice();
      copy[0] = Math.round(copy[0] * gains[i]);
      return { address, values: copy };
    });
  }

  return { names, Engine, Listener, BeatClock, decodeCC, apply };
})();

if (typeof module !== 'undefined') module.exports = Motion;
