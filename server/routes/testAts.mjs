// test-ats portal routes — extracted verbatim from server/index.mjs as part
// of the file-size decomposition (#160). pure moves, zero behavior change.
// (the e2e run-suite handler stays in index.mjs: it is wired into the durable
// workflow machinery and moves with that domain instead.)

import { getPortalCatalog, renderPortalHtml, portalExists, sendPortalOtp, submitPortal } from '../test-ats/portals.mjs';
import { setStagehandState, incrementOtpVerified } from '../automation/engineStatus.mjs';

export function registerTestAtsRoutes(app) {
app.get('/api/test-ats/catalog', (req, res) => {
  res.json({ ok: true, portals: getPortalCatalog() });
});
app.get('/api/test-ats/:portal', (req, res) => {
  if (!portalExists(req.params.portal)) return res.status(404).json({ ok: false, error: 'unknown_portal' });
  res.type('html').send(renderPortalHtml(req.params.portal));
});
app.post('/api/test-ats/:portal/send-otp', (req, res) => {
  const { email } = req.body || {};
  const result = sendPortalOtp(req.params.portal, email);
  if (result.error) return res.status(400).json({ ok: false, error: result.error });
  setStagehandState('awaiting_otp', {
    activePortal: req.params.portal,
    lastAction: `OTP code delivered to ${email}`,
  });
  res.json(result);
});
app.post('/api/test-ats/:portal/submit', (req, res) => {
  const result = submitPortal(req.params.portal, req.body || {});
  if (result.error) return res.status(400).json({ ok: false, error: result.error });
  if (result.verified) {
    incrementOtpVerified();
    setStagehandState('verified', {
      activePortal: req.params.portal,
      lastAction: result.confirmationCode ? `application confirmed ${result.confirmationCode}` : 'email verified',
    });
  }
  res.json(result);
});
}
