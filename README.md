# crestron-dm-gui-tool

Browser-based control surface for Crestron DM-MD matrix switchers.

This project provides a lightweight Node.js server and browser UI for routing, status inspection, EDID and HDCP views, network/system queries, and raw console access over either the device's CTP interface or an SSH shell session.

Current release line: `0.0.3 Beta`

## Screenshots

### Routing Matrix

![Routing matrix screenshot](docs/assets/app-screenshot.png)

[View the phone layout](docs/assets/phone-screenshot.png)

### Card Inventory

![Status view screenshot](docs/assets/status-screenshot.png)

### System View

![System view screenshot](docs/assets/system-screenshot.png)

## Status and Compatibility

- Public release status: initial beta
- Validated targets: `DM-MD8x8`, `DM-MD16x16`
- The UI sizes itself from the connected chassis based on reported model and card layout.
- Response parsing is validated against output formats observed on DM-MD8x8 firmware `v4.102` and DM-MD16x16 prompt/card routing behavior.

## Features

- Video, audio, USB, AV, and AVU routing controls
- Card, status, EDID, HDCP, network, and system views
- Error log and reboot actions
- Raw terminal panel for direct console commands, served locally without a CDN
- Browser UI with live connection status

## Security Model

- There is no authentication or authorization layer in this app.
- The raw command endpoint and terminal view can issue direct device commands.
- Requests from pages of other websites are refused, but anyone who can reach the server can still control the switcher.
- Run it only on a trusted local network or behind your own access controls.
- Do not expose it directly to the public internet.
- CTP console traffic is unencrypted. The SSH transport remembers each switcher's host key on the first connection and refuses a changed key before sending the password. It cannot tell whether the first key is the right one.
- If you find a security issue, follow the disclosure guidance in [SECURITY.md](SECURITY.md).

## Requirements

- Node.js `18+`
- Network reachability from the host running this app to the switcher
- A switcher with CTP access enabled, or SSH console access with valid credentials

## Installation

```bash
git clone https://github.com/dieteradant/crestron-dm-gui-tool.git
cd crestron-dm-gui-tool
npm ci
cp .env.example .env
```

Edit `.env` as needed, then start the server:

```bash
npm start
```

Open `http://localhost:3000` in your browser unless you changed `SERVER_PORT`.

Leave `SWITCHER_HOST` blank to open the connection screen on startup. Enter the switcher address, choose CTP or SSH, and select **Connect**.

## Configuration

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `SWITCHER_HOST` | No | empty | Hostname or IP of the target switcher. Leave blank to start disconnected. |
| `SWITCHER_TRANSPORT` | No | `ctp` | Console transport to use: `ctp` or `ssh`. |
| `SWITCHER_PORT` | No | `41795` for `ctp`, `22` for `ssh` | Port used for the switcher connection. |
| `SWITCHER_USERNAME` | No | empty | SSH username. Required when `SWITCHER_TRANSPORT=ssh`. |
| `SWITCHER_PASSWORD` | No | empty | SSH password. Leave blank if the device accepts an empty password. |
| `SWITCHER_CTP_PASSWORD` | No | empty | Only for a CTP console that asks for a password. CTP sends it in cleartext. |
| `SERVER_HOST` | No | all interfaces | Set to `127.0.0.1` for access only from the same computer. |
| `SERVER_PORT` | No | `3000` | Local port for the Node.js web server. |
| `KNOWN_HOSTS_FILE` | No | `.known-hosts.json` in the app folder | Where the SSH host keys of known switchers are kept. |
| `ALLOWED_ORIGINS` | No | empty | Comma-separated extra addresses the UI is opened from, such as `https://av.example.com`. Only needed behind a reverse proxy that changes the `Host` header. |

## Usage Notes

- Start disconnected if you do not want any default device assumptions in the repo or runtime.
- Use **Connection** in the header (the plug icon on small screens) to point the UI at a different device without restarting the server.
- Leave the port blank to use the selected transport's default. When CTP asks for a password, enter it in the connection form or supply `SWITCHER_CTP_PASSWORD` through the server environment. The app keeps the SSH password separate. If login fails, check the settings and use **Connect** to try again.
- The routing grid uses port numbers. For example, on an 8×8 chassis with output slots 17–24, select output 1 for slot 17. The server looks up installed cards before routing and refuses missing or ambiguous mappings.
- Choose a signal mode and select a cell to route that input to the output at the top of its column. With the grid focused, use the arrow keys to move and Enter to route. Ctrl+1 through Ctrl+7 switch views outside the form and terminal.
- **Output routes** shows the video, audio, and USB inputs for each output together. A dash means the switcher did not report a route. The summary moves below the matrix on smaller screens. **Compact** starts enabled on 16×16 switchers.
- After a route change the grid checks the switcher's routing report. Combined modes require every selected signal to match. A missing reply can mean a change took effect without confirmation. Check the grid before retrying.
- The EDID panel uses the selected input for lockout status. Copy uses transmitter and receiver 0 with adaptation mode 2. Force Default selects preset 0. Check your firmware's command help before changing EDID.
- CPU3 and newer platforms may require `SSH` on port `22` instead of raw CTP on `41795`.
- If a switcher's SSH key changes, for example after it was replaced or reset, the app refuses to connect and shows both keys. Choose `Trust new key` only if you expected the change.
- SSH still requires a username even when the target is configured for an empty password. This app supports blank SSH passwords, but it does not assume anonymous SSH.
- Some newer Crestron platforms can present first-run SSH provisioning prompts such as `Username:`, `Password:`, and `Verify password:` before a console prompt is available.
- The terminal tab is intended for engineering and troubleshooting. It exposes raw device interaction.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to add support for other hardware.

- `npm test` runs the unit and API tests with the built-in Node test runner.
- `npm run lint` checks the codebase with ESLint.
- `npm run smoke` verifies that the server starts without a configured switcher.
- `npm run test:browser` runs a headless browser against local CTP and SSH stand-ins. It uses installed Google Chrome by default. To use Playwright Chromium, run `npx playwright install chromium` and set `BROWSER_CHANNEL=chromium`.
- CI runs unit and startup tests on Node.js 18 and 22, plus lint and the browser test on Node.js 22.

## Known Limitations

- Other hardware families or firmware versions may return different output formats. The app recognizes common command refusals, including `Bad or Incomplete Command`. Only the routing grid verifies the resulting crosspoints.
- The raw terminal shares the console with API commands. Finish interactive commands before using the other panels. Some switchers do not echo typing.
- Dynamic sizing assumes the switcher reports model and card inventory consistently with the current DM-MD command set.
- Failed SSH authentication can trigger controller-side IP blocking on CPU3 and newer systems. Avoid repeated credential guesses from the same host.
- There is no multi-user coordination, access control, or audit trail.

## Legal and Trademark Notice

This project is an independent, unofficial tool. It is not affiliated with, endorsed by, or sponsored by Crestron Electronics, Inc.

Crestron, DigitalMedia, DM-MD8x8, DM-MD16x16, and related marks are trademarks of Crestron Electronics, Inc.

This software is provided as-is, without warranty of any kind. Use it at your own risk, especially on production AV systems.

## Commercial Support

Commercial support, custom integration work, and private adaptations are available at `dieter@adant.io`.

## License

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
