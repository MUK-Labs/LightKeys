# DMX over Browser

A browser lighting desk for Monet RGBWA+UV PARs in nine-channel mode. It starts in preview and works without a network connection or a lighting interface. The browser can also send one DMX universe through an ENTTEC DMX USB Pro (70304).

## Use the desk

Open `index.html`. Select a scene, move a dimmer, or click a lamp name for all nine channel values. The color swatch controls RGB. Selecting a scene clears white, amber, UV, strobe and presets, leaving the dimmers in place. Auto cycle fades between the scenes. Keep the tab visible during playback.

**Screen light** fills this display with the approximate color of a chosen lamp. It runs locally on each device. Screens do not synchronize over the network. The preview represents UV with violet and omits strobe and onboard programs.

## Connect a rig

1. Close QLC+ and any other software using the adapter. Connect the Pro to the computer and the lamp chain to DMX OUT.
2. Select nine-channel mode on each fixture. In **Edit patch**, match the lamp count and addresses. The default starts are 001, 011, 021, 031, 041, 051, 061 and 071. A spacing of 10 leaves one empty channel between lamps. A spacing of 9 packs them consecutively. The browser remembers the patch locally when storage is available.
3. Use desktop Chrome or Edge. Click **Connect USB**, then **Choose USB port**. Select the Pro’s serial port. After checking for a Pro response, the app sends zeros on all 512 channels. Unused channels remain zero during operation.
4. Turn the master down for a first test. Press **Restore lights**, then raise it gradually. The master scales only each lamp’s dimmer.
5. Press **Blackout** and **Disconnect** before closing the page. A normal disconnect sends a final zero frame. A powered adapter can repeat its last frame if the tab closes unexpectedly.

| Slot within each lamp | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Function | Dimmer | Red | Green | Blue | White | Amber | UV | Strobe | Presets |

The channel editor shows absolute DMX addresses and WLED8 control numbers side by side. Hover over a WLED8 number to see its path. This is a fixed mapping for lamps 1–8. The app does not fetch a spreadsheet or listen for MIDI or OSC. The channel editor exposes raw values for the last two slots because the fixture profile gives no program ranges.

## Run or host

There are no build dependencies. For a local web server, run `python3 -m http.server 8000 --bind 127.0.0.1` in this directory and open [localhost](http://127.0.0.1:8000/). For GitHub Pages, serve `index.html`, `style.css`, `app.js`, `stage.js` and `dmx.js` together over HTTPS. A standalone HTML copy with all styles and scripts embedded also works.

Run `node --test` with Node.js 20 or newer to test the mapping, [ENTTEC message format](https://cdn.enttec.com/pdf/assets/70304/70304_DMX_USB_PRO_API.pdf), and simulated serial connection. Check actual lamps separately.
