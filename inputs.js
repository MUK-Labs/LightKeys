// Inputs are permission-gated independently of USB. Nothing opens on page load.
function createInputs({ select, engage, wake }) {
  const get = selector => document.querySelector(selector);
  const mic = get('#mic'), midi = get('#midi'), port = get('#midi-port');
  const dialog = get('#input-dialog');
  const channel = get('#midi-channel');
  const gain = get('#gain'), threshold = get('#threshold');
  const mappingKey = 'lightkeys.inputs.v1';
  const defaults = { behavior: 20, engagement: 21, channel: 0, port: '', gain: 0, threshold: 55 };
  let settings = { ...defaults };
  try { Object.assign(settings, JSON.parse(localStorage.getItem(mappingKey))); }
  catch { /* Defaults also work with storage blocked. */ }

  let audio = null, access = null;
  let request = 0;
  let manualLevel = Number(get('#energy').value) / 127;
  let level = manualLevel;
  const connections = new Set();

  function status(source, message, warning = false) {
    const field = get('#' + source + '-state');
    field.hidden = !message;
    field.textContent = message;
    field.classList.toggle('warning', warning);
    get('#input-state').hidden = get('#mic-state').hidden && get('#midi-state').hidden;
  }

  function showLevel(value, source, kick = false) {
    level = value;
    if (source !== 'mic') manualLevel = value;
    const input = get('#energy');
    const cc = Math.round(level * 127);
    if (input.valueAsNumber !== cc) input.value = cc;
    const pct = Math.round(level * 100) + '%';
    input.style.setProperty('--value', pct);
    input.nextElementSibling.value = pct;
    engage(value, settings.threshold / 100, source, kick);
  }
  get('#energy').oninput = event => showLevel(Number(event.target.value) / 127, 'slider');

  function stopMic(message = '') {
    request++;
    const active = audio;
    audio = null;
    if (active) {
      active.stream?.getTracks().forEach(track => track.stop());
      active.context.close().catch(() => {});
    }
    mic.setAttribute('aria-pressed', 'false');
    mic.title = 'Use microphone for Engagement';
    mic.querySelector('span').textContent = 'Mic';
    get('#energy').disabled = false;
    status('mic', message, Boolean(message));
    showLevel(manualLevel, 'slider');
    wake();
  }

  mic.onclick = async () => {
    if (audio) return stopMic();
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      return status('mic', 'Microphone unavailable. Use HTTPS in a browser with Web Audio.', true);
    }
    const token = ++request;
    try {
      const context = new AudioContext();
      audio = { context };
      mic.setAttribute('aria-pressed', 'true');
      mic.title = 'Stop microphone';
      mic.querySelector('span').textContent = 'Stop mic';
      status('mic', 'Waiting for microphone permission…');
      await context.resume();
      if (token !== request) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
      if (token !== request) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      audio.stream = stream;
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      // The analyser is never connected to the speakers or a recorder.
      audio = { context, stream, analyser, source, listener: new Motion.Listener(),
        samples: new Float32Array(analyser.fftSize), bins: new Float32Array(analyser.frequencyBinCount) };
      stream.getAudioTracks()[0].onended = () => {
        if (token === request) stopMic('Microphone disconnected. Using the slider.');
      };
      get('#energy').disabled = true;
      status('mic', 'Mic live · audio stays on this device');
      wake();
    } catch (error) {
      if (token === request) stopMic(error.name === 'NotAllowedError'
        ? 'Mic access denied. Allow microphone access in site settings and try again.'
        : 'Mic unavailable. Check your input device and try again.');
    }
  };

  function sample(now) {
    if (!audio?.analyser) return;
    const { analyser, samples, bins, listener, context } = audio;
    analyser.getFloatTimeDomainData(samples);
    analyser.getFloatFrequencyData(bins);
    const result = listener.read(samples, bins, context.sampleRate / analyser.fftSize, now, settings.gain);
    showLevel(result.level, 'mic', result.kick);
  }

  function onMessage(event) {
    const command = Motion.decodeCC(event.data, settings);
    if (!command) return;
    if (command.behavior !== undefined) select(command.behavior);
    else if (!audio?.analyser) showLevel(command.engagement, 'midi');
  }

  function refreshPorts() {
    const selected = dialog.open ? port.value : settings.port;
    const available = Array.from(access?.inputs.values() ?? []).filter(input => input.state !== 'disconnected');
    port.replaceChildren(new Option('All inputs', ''));
    for (const input of available) port.add(new Option(input.name || 'MIDI device', input.id));
    if (selected && !available.some(input => input.id === selected)) port.add(new Option('Saved input offline', selected));
    port.value = selected;
    const wanted = available.filter(input => !settings.port || input.id === settings.port);
    for (const input of connections) {
      if (!wanted.includes(input)) {
        input.onmidimessage = null;
        input.close?.().catch(() => {});
        connections.delete(input);
      }
    }
    for (const input of wanted) {
      if (connections.has(input)) continue;
      connections.add(input);
      input.onmidimessage = onMessage;
    }
    if (!access) return;
    const label = wanted.length === 1 ? wanted[0].name || 'MIDI' : wanted.length + ' MIDI inputs';
    status('midi', (wanted.length ? label : 'Waiting for MIDI input') +
      ' · CC ' + settings.behavior + ' behavior · CC ' + settings.engagement + ' engagement');
  }

  function stopMidi() {
    if (access) access.onstatechange = null;
    access = null;
    refreshPorts();
    midi.setAttribute('aria-pressed', 'false');
    midi.title = 'Listen for MIDI control changes';
    status('midi', '');
  }

  midi.onclick = async () => {
    if (access) return stopMidi();
    if (!navigator.requestMIDIAccess) return status('midi', 'Web MIDI unavailable. Try desktop Chrome or Edge.', true);
    midi.disabled = true;
    try {
      access = await navigator.requestMIDIAccess({ sysex: false });
      access.onstatechange = refreshPorts;
      refreshPorts();
      midi.setAttribute('aria-pressed', 'true');
      midi.title = 'Stop listening for MIDI';
    } catch {
      stopMidi();
      status('midi', 'MIDI unavailable. Check browser permissions and try again.', true);
    } finally {
      midi.disabled = false;
    }
  };

  for (let i = 1; i <= 16; i++) channel.add(new Option(i, i));
  function settingsReadout() {
    for (const field of [gain, threshold]) {
      field.style.setProperty('--value', (field.value - field.min) * 100 / (field.max - field.min) + '%');
    }
    gain.nextElementSibling.value = gain.value + ' dB';
    threshold.nextElementSibling.value = threshold.value + '%';
    get('#rearm').textContent = Math.round(threshold.value * .68) + '%';
  }
  gain.oninput = threshold.oninput = settingsReadout;
  get('#settings').onclick = () => {
    gain.value = settings.gain;
    threshold.value = settings.threshold;
    get('#behavior-cc').value = settings.behavior;
    get('#energy-cc').value = settings.engagement;
    channel.value = settings.channel;
    get('#input-dialog [role=alert]').hidden = true;
    settingsReadout();
    refreshPorts();
    dialog.showModal();
  };
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault();
    const behavior = get('#behavior-cc').valueAsNumber, engagement = get('#energy-cc').valueAsNumber;
    if (behavior === engagement) {
      const error = get('#input-dialog [role=alert]');
      error.textContent = 'Use a different CC for each control.';
      error.hidden = false;
      return;
    }
    settings = { behavior, engagement, channel: Number(channel.value), port: port.value,
      threshold: threshold.valueAsNumber, gain: gain.valueAsNumber };
    try { localStorage.setItem(mappingKey, JSON.stringify(settings)); }
    catch { /* Keep these settings for this session. */ }
    dialog.close();
    refreshPorts();
    wake();
  };
  window.addEventListener('pagehide', () => {
    if (audio) stopMic();
    if (access) stopMidi();
  });
  return { sample, get level() { return level; }, get listening() { return Boolean(audio?.analyser); },
    get threshold() { return settings.threshold; } };
}
