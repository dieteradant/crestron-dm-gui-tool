# Security Policy

## Supported Version

Security fixes, if any, will be handled against the current `main` branch.

## Deployment Expectations

- This project does not include authentication or authorization.
- It is intended for trusted local networks or environments with external access controls.
- Do not expose it directly to the public internet.
- API and WebSocket requests from pages of other websites are refused by comparing the browser's `Origin` with the address the app is opened on. This does not stop DNS rebinding, where a website points its own name at this server, and it is no replacement for access controls.
- CTP console traffic, including any CTP password, is sent in cleartext over TCP port 41795 by default. Prefer SSH. The browser connection also needs HTTPS if credentials travel over an untrusted network.
- The SSH transport trusts a switcher's host key on the first connection, remembers it, and refuses a changed key before authenticating. An attacker who is already in the path on that first connection is not detected. Compare the key in the server log with the device if that matters to you.
- Anyone who can reach the app can also accept a changed key.

## Reporting a Vulnerability

If you find a security issue, do not open a public GitHub issue with exploit details.

Report it privately to `dieter@adant.io` with:

- a short description of the issue
- affected version or commit
- reproduction steps
- any logs or screenshots needed to understand impact
