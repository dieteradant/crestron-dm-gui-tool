const express = require('express');
const { parseCards, parseEdid, parseHdcp } = require('../ctp/parser');
const { asyncHandler, requirePositiveInt, optionalPositiveInt, safeToken, cardSlot } = require('../http');

function createRouter(commandQueue, deviceCapabilities) {
  const router = express.Router();

  router.get('/cards', asyncHandler(async (req, res) => {
    if (deviceCapabilities) {
      const capabilities = await deviceCapabilities.get();
      res.json({
        cards: capabilities.cards,
        raw: capabilities.raw.cards,
        inputCount: capabilities.inputCount,
        outputCount: capabilities.outputCount,
        model: capabilities.model,
      });
      return;
    }

    const raw = await commandQueue.execute('CARDS', 10000);
    res.json(parseCards(raw));
  }));

  router.get('/edid', asyncHandler(async (req, res) => {
    const raw = await commandQueue.execute('DMEDIDDisplay', 10000);
    res.json(parseEdid(raw));
  }));

  router.get('/edid/input/:port', asyncHandler(async (req, res) => {
    const port = requirePositiveInt(req.params.port, 'port');
    const slot = cardSlot(await deviceCapabilities.get(), 'input', port);
    const raw = await commandQueue.execute(`EDIDINputinfo ${slot}`, 10000);
    res.json({ port, raw });
  }));

  router.get('/edid/output/:port', asyncHandler(async (req, res) => {
    const port = requirePositiveInt(req.params.port, 'port');
    const slot = cardSlot(await deviceCapabilities.get(), 'output', port);
    const raw = await commandQueue.execute(`EDIDOUTPUTinfo ${slot} 0`, 10000);
    res.json({ port, raw });
  }));

  router.post('/edid/copy-tx', asyncHandler(async (req, res) => {
    const source = requirePositiveInt(req.body?.source, 'source');
    const destination = requirePositiveInt(req.body?.destination, 'destination');
    const capabilities = await deviceCapabilities.get();
    const tx = cardSlot(capabilities, 'output', source);
    const rx = cardSlot(capabilities, 'input', destination);
    // Primary transmitter and receiver. Mode 2 adapts to the input card.
    const raw = await commandQueue.executeConfirmed(`COPYTXEDID ${tx} 0 ${rx} 0 2`);
    res.json({ success: true, raw });
  }));

  router.post('/edid/force', asyncHandler(async (req, res) => {
    const port = optionalPositiveInt(req.body?.port, 'port');
    const slot = port && cardSlot(await deviceCapabilities.get(), 'input', port);
    const raw = await commandQueue.executeConfirmed(slot ? `FORCESENTEDId ${slot} 0` : 'FORCESENTEDId');
    res.json({ success: true, raw });
  }));

  router.post('/edid/force-default', asyncHandler(async (req, res) => {
    const port = optionalPositiveInt(req.body?.port, 'port');
    const slot = port && cardSlot(await deviceCapabilities.get(), 'input', port);
    const raw = await commandQueue.executeConfirmed(slot ? `FORCEDEFAULTEDID ${slot} 0 0` : 'FORCEDEFAULTEDID');
    res.json({ success: true, raw });
  }));

  router.get('/edid/lockout', asyncHandler(async (req, res) => {
    const port = optionalPositiveInt(req.query.port, 'port');
    const slot = port && cardSlot(await deviceCapabilities.get(), 'input', port);
    const raw = await commandQueue.executeConfirmed(slot ? `GETEDIDLOCKOUT ${slot}` : 'GETEDIDLOCKOUT', 'The switcher did not answer');
    res.json({ raw });
  }));

  router.post('/edid/lockout', asyncHandler(async (req, res) => {
    const state = safeToken(req.body?.state, 'state');
    const port = optionalPositiveInt(req.body?.port, 'port');
    const slot = port && cardSlot(await deviceCapabilities.get(), 'input', port);
    const raw = await commandQueue.executeConfirmed(slot ? `SETEDIDLOCKOUT ${slot} ${state}` : `SETEDIDLOCKOUT ${state}`);
    res.json({ success: true, raw });
  }));

  router.get('/hdcp', asyncHandler(async (req, res) => {
    const raw = await commandQueue.execute('DMHDCPdisplay', 10000);
    res.json(parseHdcp(raw));
  }));

  router.get('/dm/topology', asyncHandler(async (req, res) => {
    const raw = await commandQueue.execute('REPORTDMnet', 15000);
    res.json({ raw });
  }));

  router.get('/dm/endpoints', asyncHandler(async (req, res) => {
    const raw = await commandQueue.execute('DMENDPOINTtype', 10000);
    res.json({ raw });
  }));

  router.get('/dm/streams', asyncHandler(async (req, res) => {
    const raw = await commandQueue.execute('DUMPDMSTREaminfo', 10000);
    res.json({ raw });
  }));

  return router;
}

module.exports = createRouter;
