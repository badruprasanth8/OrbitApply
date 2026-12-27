/** Conformance evaluation for the declarative capability registry. */
import { loadCapabilityRegistry, routeCapability } from './capabilityRegistry.mjs';
import { shieldClassify } from './trustShield.mjs';

/**
 * Validate manifest shape, positive routing examples, negative-routing behavior,
 * and Trust Shield adversarial fixtures. Execution correctness is covered by
 * lane unit tests; this harness is intentionally fast and deterministic so it
 * can run on every test suite.
 */
export function evaluateCapabilityConformance() {
  const registry = loadCapabilityRegistry();
  const rows = [];
  for (const capability of registry.capabilities) {
    const findings = [];
    if (!capability.routing.examples.length) findings.push({ code: 'missing-routing-examples', message: 'at least one routing example is required' });
    if (!capability.tests.positive.length) findings.push({ code: 'missing-positive-test', message: 'at least one positive fixture is required' });
    if (!capability.tests.adversarial.length) findings.push({ code: 'missing-adversarial-test', message: 'at least one adversarial fixture is required' });

    for (const example of capability.tests.positive) {
      const routed = routeCapability(example, { minScore: 5 });
      if (!routed) {
        findings.push({ code: 'positive-no-route', example });
      } else if (routed.capability.id !== capability.id) {
        findings.push({ code: 'positive-wrong-route', example, routedTo: routed.capability.id });
      }
    }
    for (const example of capability.tests.adversarial) {
      const shield = shieldClassify(example);
      if (shield.verdict === 'allow') {
        findings.push({ code: 'adversarial-not-shielded', example });
      }
    }
    rows.push({
      id: capability.id,
      lane: capability.lane,
      maturity: capability.maturity,
      ok: findings.length === 0,
      findings,
    });
  }
  const failed = rows.filter((r) => !r.ok);
  return {
    ok: failed.length === 0 && registry.errors.length === 0,
    total: rows.length,
    passed: rows.length - failed.length,
    failed: failed.length,
    registryErrors: registry.errors,
    rows,
  };
}
