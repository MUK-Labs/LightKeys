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

Send MIDI control changes from Live to a MIDI input available in the browser, such as a virtual MIDI port. Click **MIDI** in LightKeys to listen. The default accepts all connected inputs on any channel. Use the same port and channel for all the automation lanes below.

| Default CC | Control | Values |
| --- | --- | --- |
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
4. Choose **Done** to resume MIDI control. While the panel is open, MIDI messages are used for learning only.

**Number** selects an exact behavior or palette ID from 0 to 4. Other values are ignored. **Knob** splits the full 0–127 travel into five choices. Learning either selector switches it to Knob automatically. Switch back to Number for exact Ableton automation.

Edits are saved automatically in local storage for this browser profile and site. The MIDI device, channel, CC assignments and selector ranges persist across sessions. The offline copy and the hosted site use separate storage. Click **MIDI** again each time you open LightKeys. The mapping is independent of the current lighting levels and no configuration is uploaded.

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

There are no build dependencies. For a local web server, run `python3 -m http.server 8000 --bind 127.0.0.1` in this directory and open [localhost](http://127.0.0.1:8000/). For GitHub Pages, serve `index.html`, `style.css`, `app.js`, `stage.js`, `behaviors.js`, `midi.js`, `inputs.js` and `dmx.js` together over HTTPS. A standalone HTML copy with all styles and scripts embedded also works.

Run `node --test` with Node.js 20 or newer to test the mapping, [ENTTEC message format](https://cdn.enttec.com/pdf/assets/70304/70304_DMX_USB_PRO_API.pdf), and simulated serial connection. Check actual lamps separately.
