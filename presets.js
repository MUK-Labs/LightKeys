// The same versioned, address-independent format is used in storage and files.
const PresetBank = (() => {
  const notes = typeof module === 'undefined' ? Piano : require('./notes.js');
  function capture(slot, name, { lights, behavior, engagement, palette, scheme }) {
    const preset = {
      slot, name: name.trim() || 'Preset ' + slot, behavior, engagement, palette, scheme: { ...scheme },
      levels: lights.map(({ values }) => values[0]),
    };
    // Custom colors and a paused instant of Auto cycle use the six emitters.
    if (!palette) preset.colors = lights.map(({ values }) => Array.from(values.slice(1, 7)));
    return preset;
  }

  function merge(previous, incoming) {
    const slots = new Map(previous.map(preset => [preset.slot, preset]));
    for (const preset of incoming) slots.set(preset.slot, preset);
    return [...slots.values()].sort((a, b) => a.slot - b.slot);
  }

  function encode(presets) {
    return JSON.stringify({ format: 'LightKeys', version: 1, presets }, null, 2) + '\n';
  }

  function decode(text, { behaviors, palettes, maxLamps }) {
    let bank;
    try { bank = JSON.parse(text); }
    catch { throw new Error('Choose a valid JSON file.'); }
    if (bank?.format !== 'LightKeys' || bank.version !== 1 || !Array.isArray(bank.presets) ||
        bank.presets.length > 128) throw new Error('Expected a LightKeys preset bank, version 1.');
    const seen = new Set();
    const valid = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
    const bytes = array => Array.isArray(array) && array.every(v => valid(v, 255));
    const presets = bank.presets.map(entry => {
      if (!valid(entry?.slot, 127)) throw new Error('Every preset needs a slot from 0 to 127.');
      const { slot, name, behavior, engagement, palette, levels, colors } = entry;
      if (seen.has(slot)) throw new Error('Duplicate slot ' + slot + '.');
      seen.add(slot);
      if (typeof name !== 'string' || !name.trim() || name.length > 64 ||
          !behaviors.includes(behavior) || !valid(engagement, 127) ||
          !bytes(levels) || !levels.length || levels.length > maxLamps) {
        throw new Error('Invalid settings for slot ' + slot + '.');
      }
      const scheme = entry.scheme === undefined ? notes.defaults() : entry.scheme;
      if (!notes.valid(scheme)) throw new Error('Invalid note settings for slot ' + slot + '.');
      const preset = { slot, name: name.trim(), behavior, engagement, palette,
        scheme: { energy: scheme.energy, color: scheme.color }, levels };
      if (palette === null) {
        if (!Array.isArray(colors) || colors.length !== levels.length ||
            !colors.every(row => bytes(row) && row.length === 6)) {
          throw new Error('Invalid custom colors for slot ' + slot + '.');
        }
        preset.colors = colors;
      } else if (!palettes.includes(palette)) {
        throw new Error('Unknown palette for slot ' + slot + '.');
      }
      return preset;
    });
    return presets.sort((a, b) => a.slot - b.slot);
  }

  return { capture, encode, decode, merge };
})();

if (typeof module !== 'undefined') module.exports = PresetBank;

function createPresets(options) {
  const { current, inputs, apply } = options;
  const get = selector => document.querySelector(selector);
  const dialog = get('#preset-dialog'), confirm = get('#bank-confirm');
  const list = get('#bank-list'), status = get('#bank-status'), error = get('#bank-error');
  const slot = get('#slot'), name = get('#preset-name'), file = get('#bank-file');
  const storageKey = 'lightkeys.presets.v1';
  let bank = [], last = null, noteTimer;

  function warn(text) {
    error.hidden = !text;
    error.textContent = text;
  }

  function read(text) {
    bank = text === null ? [] : PresetBank.decode(text, options);
  }
  try { read(localStorage.getItem(storageKey)); }
  catch { warn('Could not read local presets. Export any new presets before closing.'); }

  function lastRecall(preset) {
    last = preset;
    get('#last-slot').hidden = !preset;
    get('#last-slot').textContent = preset?.slot ?? '';
    get('#presets').title = preset ? 'Last recalled · ' + preset.name : 'Save and recall presets';
  }

  function recall(id, close = false) {
    const preset = bank.find(p => p.slot === id);
    if (!preset) return;
    if (preset.levels.length !== current().lights.length) {
      const message = 'Preset ' + id + ' needs ' + preset.levels.length + ' lamps. Check Edit patch.';
      if (dialog.open) warn(message);
      else {
        const note = get('#recall-note');
        note.textContent = message;
        note.hidden = false;
        clearTimeout(noteTimer);
        noteTimer = setTimeout(() => { note.hidden = true; }, 3500);
      }
      return;
    }
    get('#recall-note').hidden = true;
    apply(preset);
    lastRecall(preset);
    if (close) dialog.close();
  }

  function resetForm() {
    const free = Array.from({ length: 128 }, (_, i) => i).find(id => !bank.some(p => p.slot === id));
    slot.value = free ?? '';
    name.value = '';
  }

  function update(next, message) {
    bank = next;
    if (last && !bank.includes(last)) lastRecall(null);
    try {
      localStorage.setItem(storageKey, PresetBank.encode(bank));
      warn('');
      status.textContent = message;
    } catch {
      warn('Could not save locally. Export JSON to keep this bank before closing.');
      status.textContent = 'Session only';
    }
    draw();
    resetForm();
  }

  function ask(title, text, label, action, replace) {
    get('#confirm-title').textContent = title;
    get('#confirm-text').textContent = text;
    get('#bank-accept').textContent = label;
    get('#bank-accept').onclick = () => { confirm.close(); action(); };
    get('#bank-replace').hidden = !replace;
    get('#bank-replace').onclick = () => { confirm.close(); replace(); };
    confirm.showModal();
  }

  function draw() {
    get('#bank-export').disabled = !bank.length;
    list.replaceChildren();
    if (!bank.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No presets yet. Save this look or import a bank.';
      list.append(empty);
    }
    for (const preset of bank) {
      const row = get('#preset-row').content.firstElementChild.cloneNode(true);
      row.querySelector('.slot-id').textContent = preset.slot;
      row.querySelector('strong').textContent = preset.name;
      const schemes = Object.values(preset.scheme).filter(v => v !== 'off').map(v =>
        v === 'rimsky' ? 'Rimsky-Korsakov' : v[0].toUpperCase() + v.slice(1));
      row.querySelector('small').textContent = [preset.behavior, Math.round(preset.engagement / 127 * 100) + '%',
        preset.palette || 'Custom', preset.levels.length + ' lamps', ...schemes].join(' · ');
      const bars = row.querySelector('.levels');
      for (const level of preset.levels) {
        const bar = document.createElement('i');
        bar.style.height = Math.max(3, level / 2.55) + '%';
        bars.append(bar);
      }
      row.querySelector('.recall').onclick = () => recall(preset.slot, true);
      const remove = row.querySelector('.remove');
      remove.setAttribute('aria-label', 'Delete ' + preset.name);
      remove.onclick = () => ask('Delete preset ' + preset.slot + '?',
        'This removes “' + preset.name + '” from the local bank.', 'Delete',
        () => update(bank.filter(p => p.slot !== preset.slot), 'Preset deleted'));
      list.append(row);
    }
  }

  get('#presets').onclick = () => {
    get('#preset-range').textContent = inputs.presetCC === null ? 'CC unassigned' : 'CC ' + inputs.presetCC + ' · 0–127';
    get('#preset-mic').hidden = !inputs.listening;
    status.textContent = bank.length + ' / 128 slots';
    draw();
    resetForm();
    dialog.showModal();
    list.scrollTop = 0;
  };

  get('#preset-form').onsubmit = event => {
    event.preventDefault();
    const id = slot.valueAsNumber;
    const existing = bank.find(p => p.slot === id);
    const preset = PresetBank.capture(id, name.value.trim() || existing?.name || '', current());
    const save = () => {
      update(PresetBank.merge(bank, [preset]), 'Slot ' + id + ' saved');
      list.children[bank.indexOf(preset)].scrollIntoView({ block: 'nearest' });
    };
    if (existing) ask('Replace preset ' + id + '?', 'Save the current settings over “' + existing.name + '”?', 'Replace', save);
    else save();
  };

  get('#bank-export').onclick = () => {
    const blob = new Blob([PresetBank.encode(bank)], { type: 'application/json' });
    const link = document.createElement('a');
    link.download = 'lightkeys-presets.json';
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };

  get('#bank-import').onclick = () => file.click();
  file.onchange = async () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected) return;
    try {
      if (selected.size > 2000000) throw new Error('Choose a bank smaller than 2 MB.');
      const incoming = PresetBank.decode(await selected.text(), options);
      if (!incoming.length) throw new Error('This bank has no presets.');
      if (!dialog.open) return;
      const overlaps = incoming.filter(p => bank.some(old => old.slot === p.slot)).length;
      const description = bank.length
        ? 'Merge keeps other slots and replaces ' + overlaps + ' matching slots. Replace bank removes all ' +
          bank.length + ' local presets first. Neither option changes the lights.'
        : 'Importing saves these presets on this device. The lights stay as they are.';
      const imported = 'Imported ' + incoming.length;
      ask('Import ' + incoming.length + (incoming.length === 1 ? ' preset?' : ' presets?'),
        description, bank.length ? 'Merge' : 'Import',
        () => update(PresetBank.merge(bank, incoming), imported),
        bank.length ? () => update(incoming, imported) : null);
    } catch (reason) { warn(reason.message); }
  };

  window.addEventListener('storage', event => {
    if (event.key !== storageKey) return;
    try {
      read(event.newValue);
      lastRecall(null);
      if (confirm.open) confirm.close();
      if (dialog.open) {
        draw();
        status.textContent = 'Updated in another tab';
      }
    } catch { warn('Another tab wrote an unreadable bank. Your current presets are unchanged.'); }
  });
  return { recall };
}
