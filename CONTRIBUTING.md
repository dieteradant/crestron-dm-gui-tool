# Contributing

You need Node.js 18 or newer. Run `npm ci`, then `npm run dev`; without a `.env` the app starts disconnected.

Before opening a pull request, run what CI runs:

```bash
npm run lint
npm test
npm run smoke
npm run test:browser
```

The browser check uses installed Chrome by default. The tests need no switcher. `test/helpers/fake-switcher.js` is a stand-in on loopback.

## Supporting other hardware or firmware

1. Capture the real output of `VER`, `CARDS` and `DUMPDMROUTEInfo`. Remove serial numbers, hostnames and addresses you do not want to publish.
2. Extend `server/ctp/parser.js`.
3. Add the captured output as a case in `test/parser.test.js`.
4. Check that the routing grid shows the right number of inputs and outputs.

## Pull requests

- Keep each one to a single change, with tests for parser and routing behavior.
- Update the README and changelog when behavior or configuration changes.
- Discuss new production dependencies first.

Report security problems privately, as described in [SECURITY.md](SECURITY.md).
