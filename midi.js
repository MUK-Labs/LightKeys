// Named destinations keep the controller mapping independent of the DMX patch.
const MidiMap = (() => {
  const valid = value => Number.isInteger(value) && value >= 0 && value <= 127;
  const fixed = ['preset', 'behavior', 'engagement', 'palette', 'master'];
  const selectors = ['behavior', 'palette'];

  function targets(count) {
    return fixed.concat(Array.from({ length: count }, (_, i) => 'lamp' + (i + 1)));
  }

  function name(target) {
    return target.startsWith('lamp') ? 'Lamp ' + target.slice(4) :
      target[0].toUpperCase() + target.slice(1);
  }

  function defaults(count) {
    return Object.fromEntries(targets(count).map((target, i) => [target, 19 + i]));
  }

  // Explicit null means unmapped. Keep assignments when lamps leave the patch
  // so they can be restored by increasing the count again.
  function extend(map, count) {
    const used = new Set(Object.values(map));
    const entries = Object.entries(defaults(count));
    for (const [target, cc] of entries) {
      if (!(target in map) && !used.has(cc)) {
        map[target] = cc;
        used.add(cc);
      }
    }
    for (const [target] of entries) {
      if (target in map) continue;
      let cc = 20;
      while (used.has(cc)) cc++;
      map[target] = cc;
      used.add(cc);
    }
    return map;
  }

  function restore(saved, maxLamps) {
    // Migrate the original pair of top-level CC settings without losing user edits.
    const source = saved?.cc ?? { behavior: saved?.behavior, engagement: saved?.engagement };
    const cc = {};
    for (const key of targets(maxLamps)) {
      const value = source[key];
      if (value === null || (valid(value) && !Object.values(cc).includes(value))) cc[key] = value;
    }
    const knob = {};
    for (const key of selectors) knob[key] = saved?.knob?.[key] === true;
    return { cc, knob };
  }

  function read([status, cc, value], channel) {
    if ((status & 0xf0) !== 0xb0 || !valid(cc) || !valid(value)) return;
    if (channel && channel !== (status & 15) + 1) return;
    return { cc, value };
  }

  function owner(map, cc) {
    if (valid(cc)) return Object.keys(map).find(key => map[key] === cc);
  }

  function decode(message, settings, counts) {
    const target = owner(settings.cc, message.cc);
    if (!target) return;
    const { value } = message;
    if (target === 'preset') return { target, value };
    if (selectors.includes(target)) {
      const count = counts[target];
      const index = settings.knob[target] ? Math.floor(value * count / 128) : value;
      if (index < count) return { target, value: index };
    } else {
      return { target, value: value / 127 };
    }
  }

  return { targets, selectors, name, defaults, extend, restore, read, owner, decode };
})();

if (typeof module !== 'undefined') module.exports = MidiMap;

function createMidiController(settings, counts, save, status, control, keys) {
  const get = selector => document.querySelector(selector);
  const toggle = get('#midi'), button = get('#enable-midi');
  const dialog = get('#midi-dialog'), list = get('#map-list');
  const state = get('#learn-state'), cancel = get('#cancel-learn'), move = get('#move-cc');
  const port = get('#midi-port'), channel = get('#midi-channel');
  const notePort = get('#note-port'), noteChannel = get('#note-channel');
  const ccPort = get('#cc-port'), ccChannel = get('#cc-channel');
  const enableKeys = get('#enable-keys');
  const connections = new Set();
  const rows = new Map();
  let access, pending, learning, conflict, lampCount, ccOnline;
  let generation = 0;
  for (const field of [channel, noteChannel, ccChannel]) {
    for (let i = 1; i <= 16; i++) field.add(new Option(i, i));
  }
  channel.value = ccChannel.value = settings.channel;
  noteChannel.value = settings.noteChannel;

  function message(text) {
    state.textContent = text || (access && !ccOnline ? 'Waiting for a CC input…' :
      'Choose a control below to start learning.');
  }

  function cancelLearn(text) {
    learning = null;
    conflict = null;
    move.hidden = cancel.hidden = true;
    for (const [target, row] of rows) {
      row.input.value = settings.cc[target] ?? '';
      row.learn.textContent = 'Learn';
      row.learn.setAttribute('aria-pressed', 'false');
    }
    message(text);
  }

  function assign(target, cc, learned) {
    const other = MidiMap.owner(settings.cc, cc);
    if (other && other !== target) {
      cancelLearn('CC ' + cc + ' controls ' + MidiMap.name(other) + '. Move it to ' + MidiMap.name(target) + '?');
      conflict = { target, cc, other, learned };
      move.hidden = cancel.hidden = false;
      return;
    }
    settings.cc[target] = cc;
    if (learned && MidiMap.selectors.includes(target)) {
      settings.knob[target] = true;
      rows.get(target).mode.value = 'knob';
    }
    save();
    cancelLearn(MidiMap.name(target) + (cc === null ? ' is now unassigned.' : ' mapped to CC ' + cc + '.'));
  }

  move.onclick = () => {
    const { other, target, cc, learned } = conflict;
    settings.cc[other] = null;
    assign(target, cc, learned);
  };
  cancel.onclick = () => cancelLearn();

  function receive(input, event) {
    const ch = (event.data[0] & 15) + 1;
    if ((!settings.notePort || settings.notePort === input.id) &&
        (!settings.noteChannel || settings.noteChannel === ch)) {
      keys.receive(input.id, event.data);
    }
    if (settings.port && settings.port !== input.id) return;
    const msg = MidiMap.read(event.data, settings.channel);
    if (!msg) return;
    // Swallow the entire controller gesture while mapping, including the
    // stream of values that often follows the first message of a knob turn.
    if (dialog.open) {
      if (learning) assign(learning, msg.cc, true);
      return;
    }
    const command = MidiMap.decode(msg, settings, counts);
    if (command) control(command.target, command.value);
  }

  function refreshPorts() {
    const available = Array.from(access?.inputs.values() ?? []).filter(input => input.state !== 'disconnected');
    for (const [field, selected] of [[port, settings.port], [ccPort, settings.port], [notePort, settings.notePort]]) {
      field.replaceChildren(new Option('All inputs', ''));
      for (const input of available) field.add(new Option(input.name || 'MIDI device', input.id));
      if (selected && !available.some(input => input.id === selected)) {
        field.add(new Option('Saved input offline', selected));
      }
      field.value = selected;
    }
    const controllers = available.filter(input => !settings.port || input.id === settings.port);
    ccOnline = controllers.length > 0;
    const keyboards = available.filter(input => !settings.notePort || input.id === settings.notePort);
    const wanted = new Set([...controllers, ...keyboards]);
    for (const input of connections) {
      if (!wanted.has(input)) {
        connections.delete(input);
        input.onmidimessage = null;
        input.close?.().catch(() => {});
      }
    }
    for (const input of wanted) {
      if (connections.has(input)) continue;
      connections.add(input);
      input.onmidimessage = event => receive(input, event);
    }
    keys.connected(keyboards.map(input => input.id));
    toggle.setAttribute('aria-pressed', Boolean(access));
    toggle.title = access ? 'Stop listening for MIDI' : 'Listen for MIDI notes and control changes';
    for (const field of [button, enableKeys]) {
      field.textContent = access ? 'MIDI on' : 'Enable MIDI';
      field.setAttribute('aria-pressed', Boolean(access));
    }
    get('#key-error').hidden = true;
    if (!access) return;
    const label = controllers.length === 1 ? controllers[0].name || 'MIDI' : controllers.length + ' MIDI inputs';
    status('midi', (controllers.length ? 'CC · ' + label : 'Waiting for CC input') +
      (settings.channel ? ' · Channel ' + settings.channel : ' · All channels'), !controllers.length);
    if (learning) promptLearn();
    else if (!conflict) message();
  }

  function stop() {
    generation++;
    if (access) access.onstatechange = null;
    access = null;
    cancelLearn();
    refreshPorts();
    status('midi', '');
  }

  async function enable() {
    if (access) return;
    if (pending) return pending;
    const token = ++generation;
    toggle.disabled = button.disabled = enableKeys.disabled = true;
    pending = (async () => {
      try {
        const handle = await navigator.requestMIDIAccess({ sysex: false });
        if (token !== generation) return;
        access = handle;
        access.onstatechange = refreshPorts;
        refreshPorts();
      } catch {
        if (token !== generation) return;
        stop();
        const error = navigator.requestMIDIAccess ? 'Allow MIDI in site settings and try again.' :
          'Web MIDI unavailable. Try desktop Chrome or Edge.';
        status('midi', error, true);
        get('#key-error').textContent = error;
        get('#key-error').hidden = false;
        message(error);
      }
    })();
    await pending;
    pending = null;
    toggle.disabled = button.disabled = enableKeys.disabled = false;
  }

  function promptLearn() {
    const hint = !access ? 'Allow MIDI access, then move a control for ' :
      !ccOnline ? 'Connect a CC input to learn ' : 'Move a knob or fader for ';
    message(hint + MidiMap.name(learning) + (settings.channel ? ' on channel ' + settings.channel : '') + '.');
  }

  toggle.onclick = button.onclick = enableKeys.onclick = () => access ? stop() : enable();
  port.onchange = channel.onchange = ccPort.onchange = ccChannel.onchange = event => {
    const fromKeys = event.target === ccPort || event.target === ccChannel;
    settings.port = fromKeys ? ccPort.value : port.value;
    settings.channel = Number(fromKeys ? ccChannel.value : channel.value);
    channel.value = ccChannel.value = settings.channel;
    save();
    refreshPorts();
  };
  notePort.onchange = noteChannel.onchange = () => {
    settings.notePort = notePort.value;
    settings.noteChannel = Number(noteChannel.value);
    keys.reset();
    save();
    refreshPorts();
  };
  get('#keys-dialog').addEventListener('beforetoggle', event => {
    if (event.newState === 'open') refreshPorts();
  });

  function addRow(target) {
    const title = MidiMap.name(target);
    const row = document.createElement('div');
    row.className = 'map-row';
    const label = document.createElement('label');
    label.textContent = title;
    if (target === 'engagement') {
      label.setAttribute('aria-label', title);
      label.className = 'energy-label';
    }
    const input = document.createElement('input');
    input.type = 'number';
    input.min = 0;
    input.max = 127;
    input.placeholder = '—';
    label.htmlFor = input.id = (target === 'engagement' ? 'energy' : target) + '-cc';
    input.setAttribute('aria-label', title + ' CC');
    input.onchange = () => {
      if (!input.validity.valid) return cancelLearn('CC numbers must be whole numbers from 0 to 127.');
      assign(target, input.value === '' ? null : input.valueAsNumber, false);
    };
    input.onkeydown = event => {
      if (event.key === 'Enter') input.blur();
    };
    const mode = document.createElement(MidiMap.selectors.includes(target) ? 'select' : 'span');
    if (mode.tagName === 'SELECT') {
      mode.setAttribute('aria-label', title + ' values');
      mode.add(new Option('Number 0–' + (counts[target] - 1), 'number'));
      mode.add(new Option('Knob 0–127', 'knob'));
      mode.value = settings.knob[target] ? 'knob' : 'number';
      mode.onchange = () => {
        settings.knob[target] = mode.value === 'knob';
        save();
        cancelLearn(title + ' uses ' + mode.selectedOptions[0].textContent + '.');
      };
    } else {
      mode.textContent = target === 'preset' ? 'Slot 0–127' : '0–127';
    }
    const learn = document.createElement('button');
    learn.setAttribute('aria-label', 'Learn ' + title);
    learn.onclick = () => {
      if (learning === target) return cancelLearn();
      cancelLearn();
      learning = target;
      promptLearn();
      learn.textContent = 'Listening';
      learn.setAttribute('aria-pressed', 'true');
      cancel.hidden = false;
      enable();
    };
    row.append(label, input, mode, learn);
    list.append(row);
    rows.set(target, { input, learn, mode });
  }

  function drawRows() {
    rows.clear();
    list.innerHTML = '<div class="map-row map-head"><span>Control</span><span>CC</span><span>Values</span></div>';
    for (const target of MidiMap.targets(lampCount)) addRow(target);
    cancelLearn();
  }

  get('#learn').onclick = () => {
    channel.value = settings.channel;
    refreshPorts();
    drawRows();
    dialog.showModal();
    list.scrollTop = 0;
  };
  get('#map-done').onclick = () => {
    if (!conflict) dialog.close();
  };
  dialog.oncancel = event => {
    if (learning || conflict) {
      event.preventDefault();
      cancelLearn();
    }
  };
  dialog.onclose = () => cancelLearn();
  get('#reset-map').onclick = () => {
    settings.cc = MidiMap.defaults(lampCount);
    settings.knob = {};
    drawRows();
    save();
    message('Default CCs and number ranges restored.');
  };
  return {
    stop,
    setLampCount(count) {
      lampCount = count;
      MidiMap.extend(settings.cc, count);
    },
  };
}
