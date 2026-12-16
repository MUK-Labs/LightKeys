// Inputs are permission-gated independently of USB. Nothing opens on page load.
function createInputs({ control, counts, engage, wake, redraw }) {
  const get = selector => document.querySelector(selector);
  const mic = get('#mic');
  const dialog = get('#input-dialog');
  const gain = get('#gain'), threshold = get('#threshold');
  const mappingKey = 'lightkeys.inputs.v1';
  let saved;
  try { saved = JSON.parse(localStorage.getItem(mappingKey)); }
  catch { /* Defaults also work with storage blocked. */ }
  const settings = {
    ...MidiMap.restore(saved, DMX.maxLights),
    channel: Number.isInteger(saved?.channel) && saved.channel >= 1 && saved.channel <= 16 ? saved.channel : 0,
    port: typeof saved?.port === 'string' ? saved.port : '',
    notePort: typeof saved?.notePort === 'string' ? saved.notePort : '',
    noteChannel: Number.isInteger(saved?.noteChannel) && saved.noteChannel >= 1 && saved.noteChannel <= 16 ? saved.noteChannel : 0,
    scheme: Piano.valid(saved?.scheme) ? saved.scheme : Piano.defaults(),
    gain: Number.isFinite(saved?.gain) ? saved.gain : 0,
    threshold: Number.isFinite(saved?.threshold) ? saved.threshold : 55,
  };

  function save() {
    try {
      localStorage.setItem(mappingKey, JSON.stringify(settings));
      get('#save-error').hidden = true;
      get('#key-save-error').hidden = true;
      get('#map-saved').hidden = false;
    } catch {
      get('#save-error').hidden = false;
      get('#key-save-error').hidden = false;
      get('#map-saved').hidden = true;
    }
  }

  let audio = null;
  let request = 0;
  let manualLevel = Number(get('#energy').value) / 127;
  let level = manualLevel;

  function status(source, message, warning = false) {
    const field = get('#' + source + '-state');
    field.hidden = !message;
    field.textContent = message;
    field.classList.toggle('warning', warning);
    get('#input-state').hidden = get('#mic-state').hidden && get('#midi-state').hidden && get('#key-status').hidden;
  }

  function showLevel(value, source, kick = false) {
    level = value;
    if (source === 'slider' || source === 'midi') manualLevel = value;
    const input = get('#energy');
    const cc = Math.round(level * 127);
    if (input.valueAsNumber !== cc) input.value = cc;
    const pct = Math.round(level * 100) + '%';
    input.style.setProperty('--value', pct);
    input.nextElementSibling.value = pct;
    engage(value, settings.threshold / 100, source, kick);
  }
  get('#energy').oninput = event => showLevel(Number(event.target.value) / 127, 'slider');

  function updateSource() {
    get('#energy').disabled = Boolean(audio?.analyser || keys.driving);
    if (!audio?.analyser) {
      if (keys.driving) showLevel(keys.level, 'keys');
      else if (level !== manualLevel) showLevel(manualLevel, 'slider');
    }
  }
  const keys = createKeys(settings, save, () => {
    updateSource();
    redraw();
  });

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
    status('mic', message, Boolean(message));
    updateSource();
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
    if (keys.active) {
      keys.sample(now);
      if (!audio?.analyser && keys.driving) showLevel(keys.level, 'keys');
    }
    if (!audio?.analyser) return;
    const { analyser, samples, bins, listener, context } = audio;
    analyser.getFloatTimeDomainData(samples);
    analyser.getFloatFrequencyData(bins);
    const result = listener.read(samples, bins, context.sampleRate / analyser.fftSize, now, settings.gain);
    showLevel(result.level, 'mic', result.kick);
  }

  const midi = createMidiController(settings, counts, save, status, (target, value) => {
    if (target !== 'engagement') control(target, value);
    else if (!audio?.analyser && !keys.driving) showLevel(value, 'midi');
    else manualLevel = value;
  }, keys);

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
    settingsReadout();
    dialog.showModal();
  };
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault();
    settings.threshold = threshold.valueAsNumber;
    settings.gain = gain.valueAsNumber;
    save();
    dialog.close();
    wake();
  };
  window.addEventListener('pagehide', () => {
    if (audio) stopMic();
    midi.stop();
  });
  return {
    setLampCount: midi.setLampCount, sample,
    get level() { return level; },
    get listening() { return Boolean(audio?.analyser); },
    get playing() { return keys.active; },
    get tint() { return keys.tint; },
    get scheme() { return settings.scheme; },
    get threshold() { return settings.threshold; },
    get presetCC() { return settings.cc.preset; },
    get engagement() { return Math.round(manualLevel * 127); },
    recall(value, scheme) {
      manualLevel = value / 127;
      if (scheme.energy !== settings.scheme.energy || scheme.color !== settings.scheme.color) keys.setScheme(scheme);
      if (!audio?.analyser && !keys.driving) showLevel(manualLevel, 'preset');
    },
  };
}
