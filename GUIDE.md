# LightKeys

A browser lighting desk for Monet RGBWA+UV PARs in nine-channel mode. It starts in preview and works without a network connection or a lighting interface. The browser can also send one DMX universe through an ENTTEC DMX USB Pro (70304).

## Use the desk

Open `index.html`. Select a scene, move a dimmer, or click a lamp name for all nine channel values. The color swatch controls RGB. Selecting a scene clears white, amber, UV, strobe and presets, leaving the dimmers in place. Auto cycle fades between the scenes. Keep the tab visible during playback.

**Screen light** fills this display with the approximate color of a chosen lamp. It runs locally on each device. Screens do not synchronize over the network. The preview represents UV with violet and omits strobe and onboard programs.

## Behaviors

Choose a numbered behavior and move **Engagement**. The chosen palette and Auto cycle control color independently of movement. Lamp faders set upper limits. Each behavior modulates just the dimmer, leaving the other eight channels untouched. Returning to Manual restores the underlying look. Blackout overrides all motion.

| Value | Behavior | How it responds |
| --- | --- | --- |
| 0 | Manual | Use the lamp faders directly. |
| 1 | Wander | A spot travels around the lamp order and wraps around. More engagement tightens the beam and speeds up the unpredictable turns. |
| 2 | Accents | Each rise above 55% shifts emphasis to a neighboring lamp. Drop below about 37% to rearm. Holding a high value gives one hit. |
| 3 | Momentum | Playing steadily brings in more lamps. The density rises with a seven-second time constant and decays with an eighteen-second time constant. |
| 4 | Beat chase | One lamp leads each beat. More energy brings up a second lamp across the rig. Use the BPM field, Tap tempo, pulses on the Engagement CC or a microphone. |

### Microphone

Select a behavior, click **Mic**, and allow microphone access. Try Beat chase with music that has a clear kick drum. The display shows the estimated tempo. The beat detector follows low-frequency attacks, fills short gaps after a steady pulse, then waits in silence. Irregular rhythms, room noise and weak bass can affect tracking. Stop the mic to use Tap tempo or a fixed BPM.

The meter shows the audio envelope. If it stays near zero or full, open the settings button beside MIDI and adjust mic gain. The threshold controls Accents and MIDI beat triggers. Mic analysis is local. LightKeys does not record, upload or play back the audio. Press **Stop mic** to release the input.

## MIDI and Ableton Live

Send MIDI control changes from Live to a MIDI input available in the browser, such as a virtual MIDI port. Click **MIDI** in LightKeys to listen. The default accepts all connected inputs on any channel. Use the same CC port and channel for all the automation lanes below. **Keys** lets you select a different source for notes.

| Default CC | Control | Values |
| --- | --- | --- |
| 19 | Preset | 0–127, the exact saved slot number. Empty slots leave the lights unchanged. |
| 20 | Behavior | 0 Manual, 1 Wander, 2 Accents, 3 Momentum, 4 Beat chase |
| 21 | Engagement | 0–127, from quiet to intense |
| 22 | Palette | 0 Spectrum, 1 Sunset, 2 Ocean, 3 Bloom, 4 White |
| 23 | Master | 0–127, from off to full brightness |
| 24–31 | Lamps 1–8, respectively | 0–127 per dimmer, from off to full brightness |

For example, send CC 20 with value 3 for Momentum and CC 22 with value 2 for Ocean. Raise CC 21 over 20 seconds, then switch CC 22 to 1. The palette changes to Sunset without restarting Momentum. Palette selection stops Auto cycle and applies the same colors as the scene buttons. It leaves the lamp and master faders in place.

Lamp dimmers follow the lamp number in the desk, independent of the DMX start address. By default lamp 1 uses CC 24, lamp 2 uses 25 and each additional lamp gets the next available assignment. A behavior modulates these levels and the master scales the result. Blackout stays in effect until released on the desk.

For Accents or Beat chase, send CC 21 at 127 then 0 on each attack. With Mic enabled, audio takes over Engagement and beat detection. Other CCs keep working.

### Mapping knobs and faders

1. Open **MIDI Learn**. Click **Enable MIDI** to list devices, or click **Learn** beside any target to start directly. Allow access when prompted.
2. Select a device and channel if needed. Move the desired knob or slider. Only CC messages are learned. If the number is taken, choose **Move CC** to unassign the old target or **Cancel** to keep it.
3. You can also enter a CC from 0 to 127 directly or clear a field to remove its assignment. **Reset defaults** restores the standard assignments and selector ranges.
4. Choose **Done** to resume CC control. While the panel is open, CCs on the control route are used for learning only. Piano notes can still drive the lights.

**Number** selects an exact behavior or palette ID from 0 to 4. Other values are ignored. **Knob** splits the full 0–127 travel into five choices. Learning either selector switches it to Knob automatically. Switch back to Number for exact Ableton automation.

Edits are saved automatically in local storage for this browser profile and site. The MIDI device, channel, CC assignments and selector ranges persist across sessions. The offline copy and the hosted site use separate storage. Click **MIDI** again each time you open LightKeys. The mapping is independent of the current lighting levels and no configuration is uploaded.

## Play a piano

1. Select **Wander**. Open **Keys** and click **Enable MIDI**. Choose the piano under **Note input** and the virtual port from Ableton under **CC input**. Each has its own channel selector. For a single controller you can select the same device for both. The CC route also appears in MIDI Learn.
2. Select **Velocity** for Engagement and **Scriabin** for color. Play a chord, hold the pedal and change palettes from Live with CC 22. When you release the chord and pedal, its color fades into the new palette. The on-screen octave works without MIDI hardware.
3. Try the other mappings or switch either one off independently. **Done** closes the panel. The settings stay active. Click **Clear notes** in Keys to reset held notes, pedal and accumulated energy.

| Mapping | What it controls |
| --- | --- |
| Velocity | Each attack adds its velocity to a sum that decays with a 0.42-second time constant. A soft limit keeps loud chords in range. |
| Tension | More attacks, more simultaneous notes and intervals such as minor seconds and tritones increase Engagement. It builds over about 1.35 seconds and decays with a four-second time constant. |
| Scriabin | The estimated root colors the whole rig, with red for C, yellow for D and green for A. |
| Rimsky-Korsakov | The same root estimate uses another scale, with white for C, warm yellow for D and pink for A. |

The two color schemes interpret the descriptions in [Spence and Di Stefano, Table 5](https://pmc.ncbi.nlm.nih.gov/articles/PMC9099070/). The RGB values are artistic approximations. LightKeys scores thirds, fifths and sevenths above candidate roots, with some weight for bass, recent attacks and the previous root. The display estimates the current harmony. An ambiguous chord or a long sustain pedal can give a different root from the one you hear. Both schemes use the same color for a given root in major and minor.

Note-on, note-off, zero-velocity note-on and sustain (CC 64) follow the note route. Pedal state is separate per device and channel. If both routes share an input, that pedal can also trigger a learned CC 64 assignment. Choose separate inputs or channels to isolate them.

Mic takes priority for Engagement, followed by the selected note mapping when the piano is connected, then the slider or CC 21. CC 21 can update the underlying value while another source is active. The color mapping works with all behaviors, including Manual. Movement needs an animated behavior. The faders, master and blackout still apply. The selected palette and lamp colors remain editable under the chord color.

## Preset banks

Open **Presets**, choose a slot from 0 to 127, enter a name and click **Save preset**. For example, save an opening look in slot 7, then send **CC 19 with value 7** from Live to recall it. You can also click **Recall**. MIDI Learn can reassign the preset CC. If an earlier mapping already uses CC 19, LightKeys keeps it and shows the available replacement in Presets.

A preset saves the behavior, base Engagement, palette or custom lamp colors, each lamp's dimmer and both Keys mappings. Live mic and note levels, sounding notes and the phase of a moving behavior are transient. Auto cycle is captured as a still look. Recall stops cycling and clears strobe and onboard programs. It leaves the master, blackout, input devices, CC assignments, patch and tempo alone. The lamp count must match the saved count. The addresses can differ.

Use **Export JSON** to download the whole local bank as `lightkeys-presets.json`. Keep that file with the piece in its repository. On another computer choose **Import** and select the file. **Merge** overwrites matching slot numbers and keeps the others. **Replace bank** loads just the file's slots. Check the confirmation before proceeding. Importing never recalls a look automatically.

The bank stays in local browser storage until changed or cleared. Export a copy before clearing site data or switching browsers, profiles or sites. Device identifiers and MIDI assignments stay local to each setup.

## Connect a rig

1. Close QLC+ and any other software using the adapter. Connect the Pro to the computer and the lamp chain to DMX OUT.
2. Select nine-channel mode on each fixture. In **Edit patch**, match the lamp count and addresses. The default starts are 001, 011, 021, 031, 041, 051, 061 and 071. A spacing of 10 leaves one empty channel between lamps. A spacing of 9 packs them consecutively. The browser remembers the patch locally when storage is available.
3. Use desktop Chrome or Edge. Click **Connect USB**, then **Choose USB port**. Select the Pro’s serial port. After checking for a Pro response, the app sends zeros on all 512 channels. Unused channels remain zero during operation.
4. Turn the master down for a first test. Press **Restore lights**, then raise it gradually. The master scales only each lamp’s dimmer.
5. Press **Blackout** and **Disconnect** before closing the page. A normal disconnect sends a final zero frame. A powered adapter can repeat its last frame if the tab closes unexpectedly.

| Slot within each lamp | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Function | Dimmer | Red | Green | Blue | White | Amber | UV | Strobe | Presets |

The channel editor shows absolute DMX addresses and WLED8 control numbers side by side. Hover over a WLED8 number to see its path. This is a fixed mapping for lamps 1–8. These reference numbers are separate from the MIDI Learn assignments. The channel editor exposes raw values for the last two slots because the fixture profile gives no program ranges.

## Run or host

There are no build dependencies. For a local web server, run `python3 -m http.server 8000 --bind 127.0.0.1` in this directory and open [localhost](http://127.0.0.1:8000/). For GitHub Pages, serve `index.html`, `style.css`, `app.js`, `stage.js`, `behaviors.js`, `midi.js`, `notes.js`, `presets.js`, `inputs.js` and `dmx.js` together over HTTPS. A standalone HTML copy with all styles and scripts embedded also works.

Run `node --test` with Node.js 20 or newer to test the mapping, [ENTTEC message format](https://cdn.enttec.com/pdf/assets/70304/70304_DMX_USB_PRO_API.pdf), and simulated serial connection. Check actual lamps separately.
