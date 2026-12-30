# Changelog

## 0.0.3 Beta - unreleased

- added password prompts for CTP using a separate `SWITCHER_CTP_PASSWORD` setting and stopped automatic retries after login refusal
- added `SERVER_HOST` to allow a loopback-only listener
- fixed paired outputs overwriting each other, mapped routing and EDID ports to installed slots, and checked route changes against the switcher's routing report
- corrected EDID command arguments and added per-input lockout status
- stopped late console replies from confirming the next queued command on switchers without command echo and reported explicit refusals as HTTP 422
- preserved connection form edits during polling and discarded stale grid responses when switching devices
- served the terminal locally, restored terminal subscriptions after reconnect, and added a browser regression test

- added SSH console transport alongside raw CTP
- UI and card inventory now size themselves from the connected chassis, adding DM-MD16x16 support
- redesigned the connection screen, navigation, and responsive routing matrix with a per-output video, audio, and USB summary
- kept keyboard focus during route updates and made the inventory readable on phones
- closed repository gaps: lint, tests, CI smoke test, and dependency security updates
- consolidated the connection state payload and API error handling into shared server helpers
- command completion is now driven solely by the connection's prompt event instead of a duplicated buffer scan in the command queue
- command queue results report `timedOut`/`disconnected`; the routing grid flags incomplete switcher responses instead of silently rendering partial data
- commands queued while disconnected now fail after a bounded wait instead of hanging forever, and the in-flight command completes early when the connection drops
- extracted the Express app into `server/app.js` so the API is testable without hardware; added unit tests for the command queue, API integration tests, and client helper tests
- API endpoints validate ports and ranges against known device capabilities, and string fields that reach CTP command lines reject whitespace and control characters
- requests while the switcher is disconnected now return 503 instead of 500
- CI now runs the test suite and lint on Node.js 18 and 22
- pages of other websites can no longer send commands through the API or the terminal WebSocket; `ALLOWED_ORIGINS` admits extra addresses behind a reverse proxy
- switching to another device refuses commands still waiting for the previous one, and no longer shows the previous device's model and size
- fixed a command's answer getting lost when another command was sent right after a reconnect
- route, EDID, lockout and error log changes report success only when the switcher answered; a timeout or dropped connection now says the change is unconfirmed
- a missing answer no longer shows up as an empty error log or an `OK` lockout state, and a late answer no longer counts for the next command
- updated dependencies to clear all known vulnerabilities
- the SSH transport now remembers each switcher's host key and refuses a changed one before sending the password; the new key can be accepted in the UI
- documented that CTP traffic is cleartext

## 0.0.2 Beta - 2026-04-23

- initial public beta release
- prepared the repository for open-source release
- removed hardcoded device defaults from the public runtime
- added legal, installation, and support documentation
