const http = require('http');
function get(path) {
  return new Promise((res, rej) => http.get({ host: '127.0.0.1', port: 4177, path }, (r) => {
    let d = ''; r.on('data', (c) => d += c); r.on('end', () => res(JSON.parse(d)));
  }).on('error', rej));
}
function post(path, body) {
  return new Promise((res, rej) => {
    const data = JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: 4177, path, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (r) => {
      let d = ''; r.on('data', (c) => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch { res(d); } });
    });
    req.on('error', rej); req.write(data); req.end();
  });
}
(async () => {
  const state = await get('/api/state');
  const profiles = state?.profiles ?? [];
  const active = profiles.find(p => p.id === state.activeProfileId) ?? profiles[0];
  const profile = active?.profile ?? state?.profile ?? {};
  console.log('profile:', profile.fullName || 'MISSING', '| skills:', (profile.skills ?? []).length);
  if (!profile.fullName) {
    profile.fullName = 'Maya Chen'; profile.email = 'maya.chen@example.com'; profile.headline = 'Senior Full-Stack Engineer';
    profile.skills = ['typescript','react','node.js','aws','python'];
    profile.experience = [{ role: 'Senior Engineer', company: 'Nova Analytics', duration: '2021-Present', highlights: ['Led migration reducing p95 latency 42%'] }];
  }
  console.log('starting e2e suite (6 portals + OTP round-trips)…');
  const result = await post('/api/e2e/run-suite', { profile, warmupHf: true, sandbox: true });
  console.log(JSON.stringify(result?.summary ?? result, null, 1).slice(0, 800));
  const cases = result?.cases ?? result?.results ?? [];
  for (const c of cases.slice(0, 8)) console.log(` ${c.portal ?? c.id}: ${c.status} ${c.otpVerified ? 'otp✓' : ''} ${c.confirmationCode ?? ''}`);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
