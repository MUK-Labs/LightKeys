'use strict';

const $ = selector => document.querySelector(selector);
const pad = number => String(number).padStart(3, '0');
const hex = rgb => '#' + Array.from(rgb, c => c.toString(16).padStart(2, '0')).join('');
const rgb = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + t * (b[i] - v)));
const preview = createStage($('canvas'));
const storageKey = 'dmx-browser.monet.v1';
const palettes = {
  Spectrum: ['#19d8ff', '#315fff', '#8241ff', '#dc39ff', '#ff3270', '#ffad40'],
  Sunset: ['#ffb239', '#ff4a26', '#e72166', '#8a32ed'],
  Ocean: ['#2841ff', '#008bff', '#1cedfa', '#19daa8'],
  Bloom: ['#a546ff', '#ff4ba2', '#ffb1b1', '#ff638b'],
  White: ['#ffffff'],
};

let lights = [];
let scene = 'Spectrum';
let blackout = false;
let cycle = null;
let device = null;
let controls = [];
const master = $('#master');
const display = $('#display');
const screenLamp = $('#display select');

function palette(name, count) {
  const stops = palettes[name].map(rgb);
  return Array.from({ length: count }, (_, i) => {
    const x = i * (stops.length - 1) / Math.max(1, count - 1);
    return mix(stops[Math.floor(x)], stops[Math.ceil(x)], x % 1);
  });
}

function setColors(colors) {
  lights.forEach(({ values }, i) => {
    values.set(colors[i], 1);
    values.fill(0, 4);
  });
}

function slider(input, value) {
  input.value = value;
  const percent = Math.round(value * 100 / (Number(input.max) || 100)) + '%';
  input.style.setProperty('--value', percent);
  if (input.nextElementSibling?.tagName === 'OUTPUT') input.nextElementSibling.value = percent;
}

const behavior = $('#behavior');
const bpm = $('#bpm');
const seconds = () => performance.now() / 1000;
let engine;
let frameRequest = null;
let previousFrame = -Infinity;
let lastTap = -Infinity;
let tempo = 128;
let listening = false;
for (const [i, name] of Motion.names.entries()) behavior.add(new Option(i + ' · ' + name, i));
const paletteNames = Object.keys(palettes);
let midiDirty = false;
let syncEditor;
const inputs = createInputs({
  counts: { behavior: Motion.names.length, palette: paletteNames.length },
  control(target, value) {
    if (target === 'preset') return presets.recall(value);
    if (target === 'behavior') return selectBehavior(value);
    if (target === 'palette') {
      choosePalette(paletteNames[value]);
    } else if (target === 'master') {
      master.value = value * 100;
    } else {
      const lamp = lights[Number(target.slice(4)) - 1];
      if (!lamp) return;
      lamp.values[0] = Math.round(value * 255);
    }
    // Multiple simultaneous automation lanes share one render and USB write.
    midiDirty = true;
    schedule();
  },
  engage(value, threshold, source, kick) {
    const now = seconds();
    engine.input(value, threshold, now, source);
    if (kick && engine.id === 4) engine.clock.hit(now);
  },
  redraw() {
    midiDirty = true;
    schedule();
  },
  wake() {
    if (listening !== inputs.listening) {
      listening = inputs.listening;
      engine.clock = new Motion.BeatClock(seconds(), tempo);
    }
    describeBehavior();
    schedule();
  },
});

const presets = createPresets({
  inputs, behaviors: Motion.names, palettes: paletteNames, maxLamps: DMX.maxLights,
  current: () => ({ lights, behavior: Motion.names[engine.id], engagement: inputs.engagement,
    palette: scene, scheme: inputs.scheme }),
  apply(preset) {
    stopCycle();
    scene = preset.palette;
    const colors = scene ? palette(scene, lights.length) : preset.colors;
    lights.forEach(({ values }, i) => {
      values.fill(0);
      values[0] = preset.levels[i];
      values.set(colors[i], 1);
    });
    selectBehavior(Motion.names.indexOf(preset.behavior), true);
    inputs.recall(preset.engagement, preset.scheme);
    syncEditor?.();
    render();
  },
});

slider($('#energy'), 64);

function describeBehavior() {
  const hints = [
    'Choose a behavior to turn sound into movement.',
    'Follow a roaming spotlight. Raise Engagement for faster, sharper turns.',
    'Cross ' + inputs.threshold + '% to shift the light. Drop below ' + Math.round(inputs.threshold * .68) + '% to rearm.',
    'Sustained energy brings more lamps in. They linger as the sound fades.',
    listening ? 'Listening for the kick drum.' : 'Set a tempo, tap the beat or send peaks on the Engagement CC.',
  ];
  $('#motion-info').hidden = !engine.id && !listening;
  $('#hint').textContent = hints[engine.id];
  $('#tempo').hidden = engine.id !== 4 || listening;
  $('#metric').textContent = '';
}

function selectBehavior(id, deferRender = false) {
  if (engine?.id === id && engine.count === lights.length) return;
  const previous = engine;
  engine = new Motion.Engine(id, lights.length, seconds(), tempo);
  lastTap = -Infinity;
  if (id && previous?.count === lights.length) engine.gains.set(previous.gains);
  behavior.value = id;
  describeBehavior();
  if (!deferRender) render();
  schedule();
}

behavior.onchange = () => selectBehavior(Number(behavior.value));
bpm.onchange = () => {
  if (bpm.validity.valid && bpm.value) {
    tempo = bpm.valueAsNumber;
    engine.clock = new Motion.BeatClock(seconds(), tempo);
  }
  bpm.value = tempo;
};
$('#tap').onclick = () => {
  const now = seconds();
  const interval = now - lastTap;
  if (interval > 1.05) engine.clock = new Motion.BeatClock(now, tempo);
  if (interval < .28) return;
  engine.clock.hit(now);
  lastTap = now;
  tempo = Math.max(60, Math.min(200, Math.round(60 / engine.clock.period)));
  bpm.value = tempo;
};

function schedule() {
  if (frameRequest === null && (engine.id || inputs.listening || inputs.playing || cycle || midiDirty)) {
    frameRequest = requestAnimationFrame(animate);
  }
}

function animate(timestamp) {
  frameRequest = null;
  if (timestamp - previousFrame >= 32) {
    previousFrame = timestamp;
    const playing = inputs.playing;
    inputs.sample(seconds());
    const now = seconds();
    engine.frame(now, inputs.level, listening);
    let status = '';
    if (engine.id === 2) status = engine.accents + (engine.accents === 1 ? ' hit · ' : ' hits · ') + (engine.armed ? 'Armed' : 'Held');
    if (engine.id === 3) status = 'Density ' + Math.round(engine.density * 100) + '%';
    if (engine.id === 4) {
      const clock = engine.clock;
      if (listening && now - clock.lastHit > 2.15 * clock.period) status = 'Waiting for beat';
      else if (listening && clock.intervals.length) status = Math.round(60 / clock.period) + ' BPM';
      else if (!listening && document.activeElement !== bpm) {
        const measured = Math.round(60 / clock.period);
        if (bpm.valueAsNumber !== measured) bpm.value = measured;
      }
    }
    if ($('#metric').textContent !== status) $('#metric').textContent = status;
    if (cycle) cycle(timestamp);
    if (cycle || midiDirty) {
      if (midiDirty) syncEditor?.();
      midiDirty = false;
      render();
    } else if ((engine.id || playing) && !blackout) {
      output();
    }
  }
  schedule();
}

function render() {
  slider(master, Number(master.value));
  lights.forEach(({ values }, i) => {
    const { card, pick, dim, channels } = controls[i];
    slider(dim, values[0]);
    pick.value = hex(values.slice(1, 4));
    card.style.setProperty('--tint', hex(DMX.preview(values)));
    channels.classList.toggle('effects', Boolean(values[7] || values[8]));
  });
  for (const button of $('#scenes').children) {
    button.setAttribute('aria-pressed', button.dataset.name === scene);
  }
  $('#blackout').setAttribute('aria-pressed', blackout);
  $('#blackout span').textContent = blackout ? 'Restore lights' : 'Blackout';
  $('#preview-label').textContent = blackout ? 'Blackout' : 'Stage preview';
  output();
}

function output() {
  const brightness = Number(master.value);
  const tint = inputs.tint;
  const current = engine.id || tint ? Motion.apply(lights, engine.gains) : lights;
  // Apply the transient color only to the outgoing frame. Palette changes
  // and presets remain editable underneath it, even during held chords.
  if (tint) {
    for (const { values } of current) {
      for (let i = 1; i <= 6; i++) {
        const target = tint.rgb[i - 1] ?? 0;
        values[i] = Math.round(values[i] + (target - values[i]) * tint.amount);
      }
    }
  }
  if (device) device.send(DMX.universe(current, brightness, blackout));
  for (const [i, control] of controls.entries()) {
    const activity = engine.id && !blackout ? current[i].values[0] / 255 : 0;
    control.card.style.setProperty('--motion', activity);
  }
  if (!display.hidden) {
    const { values } = current[Number(screenLamp.value)];
    const power = blackout ? 0 : values[0] * brightness / 25500;
    display.style.background = hex(DMX.preview(values).map(v => Math.round(v * power)));
  } else {
    preview(current, brightness, blackout);
  }
}

function stopCycle() {
  cycle = null;
  $('#cycle').setAttribute('aria-pressed', 'false');
  $('#cycle use').setAttribute('href', '#play');
  $('#cycle span').textContent = 'Auto cycle';
}

function choosePalette(name) {
  stopCycle();
  scene = name;
  setColors(palette(name, lights.length));
}

for (const [index, name] of paletteNames.entries()) {
  const button = document.createElement('button');
  button.dataset.name = name;
  button.title = 'Palette ' + index + ' · ' + name;
  const swatch = document.createElement('span');
  swatch.className = 'palette';
  for (const color of palette(name, 3)) {
    const sample = document.createElement('i');
    sample.style.background = hex(color);
    swatch.append(sample);
  }
  button.append(swatch, name);
  button.onclick = () => { choosePalette(name); render(); };
  $('#scenes').append(button);
}

$('#cycle').onclick = () => {
  if (cycle) return stopCycle();
  $('#cycle').setAttribute('aria-pressed', 'true');
  $('#cycle use').setAttribute('href', '#pause');
  $('#cycle span').textContent = 'Pause cycle';
  const names = paletteNames;
  let from = lights.map(l => DMX.preview(l.values));
  let index = names.indexOf(scene);
  let start = performance.now();
  let to = palette(names[(index + 1) % names.length], lights.length);
  cycle = now => {
    const t = Math.max(0, Math.min(1, (now - start) / 4200));
    setColors(from.map((v, i) => mix(v, to[i], t * t * (3 - 2 * t))));
    scene = null;
    if (t >= 1) {
      index = (index + 1) % names.length;
      scene = names[index];
      start = now;
      from = to;
      to = palette(names[(index + 1) % names.length], lights.length);
    }
  };
  schedule();
};

function loadPatch(addresses) {
  stopCycle();
  inputs.setLampCount(addresses.length);
  const colors = palette(scene || 'Spectrum', addresses.length);
  lights = addresses.map((address, i) => ({
    address, values: lights[i]?.values || Uint8Array.of(255, ...colors[i], 0, 0, 0, 0, 0),
  }));
  if (scene) setColors(colors);
  $('#rig').textContent = addresses.length + ' × Monet 9ch';
  $('#fixtures').replaceChildren();
  screenLamp.replaceChildren();
  controls = lights.map(({ address, values }, i) => {
    const card = $('#fixture').content.firstElementChild.cloneNode(true);
    const label = 'Lamp ' + (i + 1);
    const channels = card.querySelector('.channels');
    const pick = card.querySelector('input[type=color]');
    const dim = card.querySelector('input[type=range]');
    card.querySelector('.lamp-name').textContent = label;
    card.querySelector('.address').textContent = 'CH ' + pad(address) + '–' + pad(address + 8);
    channels.onclick = () => editChannels(i);
    pick.setAttribute('aria-label', label + ' RGB color');
    pick.oninput = () => {
      stopCycle();
      scene = null;
      values.set(rgb(pick.value), 1);
      render();
    };
    dim.max = 255;
    dim.setAttribute('aria-label', label + ' dimmer');
    dim.oninput = () => { values[0] = Number(dim.value); render(); };
    screenLamp.add(new Option(label, i));
    $('#fixtures').append(card);
    return { card, channels, pick, dim };
  });
  if (engine?.count === lights.length) render();
  else selectBehavior(Number(behavior.value));
}

function editChannels(i) {
  stopCycle();
  const { address, values } = lights[i];
  const list = $('#channel-list');
  const fields = [];
  syncEditor = () => fields.forEach(sync => sync());
  $('#channels-dialog').onclose = () => { syncEditor = null; };
  $('#channels-title').textContent = 'Lamp ' + (i + 1) + ' · Monet 9ch';
  $('#channel-info').textContent = blackout
    ? 'Blackout is active. Restore lights to see changes.'
    : 'Values run from 0 to 255. Master scales the dimmer to ' + master.value + '%.' +
      (engine.id ? ' The behavior modulates this level.' : '');
  list.innerHTML = '<small>DMX</small><small>Channel</small><small></small><small>Value</small><small>WLED8</small>';
  DMX.mapping(i + 1, address).forEach(({ name, channel, key, path }, j) => {
    const dmx = document.createElement('small');
    dmx.textContent = pad(channel);
    const title = document.createElement('label');
    title.textContent = name;
    const range = document.createElement('input');
    const number = document.createElement('input');
    const control = document.createElement('small');
    control.textContent = key ?? '—';
    control.title = title.title = path || '';
    range.type = 'range';
    number.type = 'number';
    title.htmlFor = range.id = 'ch' + j;
    number.setAttribute('aria-label', name + ' value');
    range.min = number.min = 0;
    range.max = number.max = 255;
    const sync = () => {
      number.value = values[j];
      slider(range, values[j]);
    };
    range.oninput = number.oninput = e => {
      if (e.target.value === '' || !e.target.validity.valid) return;
      values[j] = Number(e.target.value);
      if (j > 0) scene = null;
      sync();
      render();
    };
    number.onchange = sync;
    number.onblur = sync;
    fields.push(sync);
    sync();
    list.append(dmx, title, range, number, control);
  });
  $('#reset-effects').onclick = () => {
    values.fill(0, 7);
    for (const j of [7, 8]) {
      slider($('#ch' + j), 0);
      $('#ch' + j).nextElementSibling.value = 0;
    }
    render();
  };
  $('#channels-dialog').showModal();
}

master.oninput = render;
$('#blackout').onclick = () => { blackout = !blackout; render(); };
$('#guide').onclick = () => $('#guide-dialog').showModal();
document.querySelectorAll('.cancel').forEach(button => {
  button.onclick = () => button.closest('dialog').close();
});

const count = $('#count'), first = $('#first'), spacing = $('#spacing');
const patchError = $('#patch-dialog [role=alert]');
const addressBox = $('#addresses');
function populate(addresses) {
  count.value = addresses.length;
  first.value = addresses[0];
  spacing.value = Math.max(9, (addresses[1] ?? addresses[0] + 10) - addresses[0]);
  addressBox.replaceChildren();
  for (const [i, address] of addresses.entries()) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'number';
    input.min = 1;
    input.max = 504;
    input.required = true;
    input.value = address;
    label.append('Lamp ' + (i + 1), input);
    addressBox.append(label);
  }
  patchError.hidden = true;
}
$('#patch').onclick = () => {
  populate(lights.map(l => l.address));
  $('#patch-dialog').showModal();
};
$('#defaults').onclick = () => populate(DMX.patch());
function readAddresses() {
  return Array.from(addressBox.querySelectorAll('input'), el => Number(el.value));
}

function readdress(event) {
  if (![count, first, spacing].every(el => el.validity.valid)) return;
  const current = event.target === count ? readAddresses() : [];
  const step = Number(spacing.value);
  const addresses = Array.from({ length: Number(count.value) }, (_, i) =>
    current[i] ?? Number(first.value) + i * step);
  populate(addresses);
  spacing.value = step;
}
for (const field of [count, first, spacing]) field.oninput = readdress;
$('#patch-dialog form').onsubmit = event => {
  event.preventDefault();
  const addresses = readAddresses();
  try {
    DMX.validatePatch(addresses);
  } catch (error) {
    patchError.textContent = error.message;
    patchError.hidden = false;
    return;
  }
  loadPatch(addresses);
  try { localStorage.setItem(storageKey, JSON.stringify(addresses)); }
  catch { notify('This browser could not save the patch for next time.'); }
  $('#patch-dialog').close();
};

const stage = $('#stage');
const displayBar = $('.display-bar');
let hideControls;
function showDisplayControls() {
  displayBar.classList.remove('faded');
  clearTimeout(hideControls);
  hideControls = setTimeout(() => {
    if (displayBar.contains(document.activeElement)) document.activeElement.blur();
    displayBar.classList.add('faded');
  }, 3000);
}
function expand(expanded, screen = false) {
  stage.classList.toggle('expanded', expanded);
  display.hidden = !screen;
  if (screen) showDisplayControls();
  else clearTimeout(hideControls);
  const label = expanded ? 'Exit expanded preview' : 'Expand preview';
  $('#enlarge').title = label;
  $('#enlarge').setAttribute('aria-label', label);
  $('#enlarge use').setAttribute('href', expanded ? '#cross' : '#expand');
  if (expanded && !document.fullscreenElement) stage.requestFullscreen?.().catch(() => {});
  if (!expanded && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  render();
}
$('#screen-light').onclick = () => expand(true, true);
$('#enlarge').onclick = () => expand(!stage.classList.contains('expanded'));
$('#exit-screen').onclick = () => expand(false);
display.onpointermove = display.onpointerdown = showDisplayControls;
screenLamp.onchange = () => { showDisplayControls(); render(); };
document.onfullscreenchange = () => {
  if (!document.fullscreenElement && stage.classList.contains('expanded')) expand(false);
};
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && stage.classList.contains('expanded')) expand(false);
});

const usb = $('#usb');
const statusText = $('.status');
const patchButton = $('#patch');
function notify(message) {
  $('#notice').textContent = message;
  $('#notice').hidden = !message;
}
function connectionState(busy = '') {
  usb.disabled = Boolean(busy);
  patchButton.disabled = Boolean(device || busy);
  patchButton.title = patchButton.disabled ? 'Disconnect USB to edit the patch' : '';
  statusText.classList.toggle('connected', Boolean(device));
  statusText.textContent = device ? 'USB connected' : 'Preview mode';
  $('#usb span').textContent = busy || (device ? 'Disconnect' : 'Connect USB');
}

async function disconnect(lost = false) {
  const pro = device;
  if (!pro) return;
  device = null;
  connectionState('Closing…');
  blackout = true;
  render();
  try { await pro.close(); }
  catch { lost = true; }
  if (lost || pro.failed) notify('USB connection lost. The Pro may still be sending its last output. Check your lamps.');
  connectionState();
}

usb.onclick = () => {
  if (device) return disconnect();
  $('#unsupported').hidden = Boolean(navigator.serial);
  $('#serial-help').hidden = !navigator.serial;
  $('#summary').textContent = 'Monet · 9 channels per lamp\n' + lights.map(l => pad(l.address)).join('  ');
  const effects = lights.flatMap(({ values }, i) => values[7] || values[8] ? [i + 1] : []);
  $('#effect-warning').hidden = !effects.length;
  $('#effect-warning').textContent = 'Restoring lights will activate strobe or preset values on lamp(s) ' + effects.join(', ') + '.';
  $('#connect-dialog').showModal();
};

$('#select').onclick = async () => {
  $('#connect-dialog').close();
  connectionState('Connecting…');
  notify('');
  try {
    const port = await navigator.serial.requestPort();
    const pro = new DMX.Pro(port, () => { if (device === pro) disconnect(true); });
    await pro.open();
    device = pro;
    stopCycle();
    blackout = true;
    render();
  } catch (error) {
    if (error.name !== 'NotFoundError') {
      notify('Could not connect. Close QLC+ and choose the Pro’s USB serial port. ' + error.message);
    }
  } finally {
    connectionState();
  }
};
navigator.serial?.addEventListener('disconnect', event => {
  if (device && event.target === device.port) disconnect(true);
});
// Best effort only. Previous output can persist through an abrupt tab closure.
window.addEventListener('pagehide', () => { if (device) disconnect(); });

let initial = DMX.patch();
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved) {
    DMX.validatePatch(saved);
    initial = saved;
  }
} catch { /* Storage is optional. */ }
loadPatch(initial);
