#!/usr/bin/env node
// Force-install the Intel (x64) macOS native binaries that npm skips on an
// arm64 machine due to os/cpu filtering of optional dependencies. Required
// before building the x64 dmg — without these, sharp/canvas are broken in the
// Intel installer. Invoked by the release workflow and by `npm run dist:mac`
// (via its pre-script) so CI and local builds cannot diverge.
import { execSync } from 'node:child_process';
import fs from 'node:fs';

if (process.platform !== 'darwin') {
  console.log('[mac-x64-natives] not macOS — nothing to do');
  process.exit(0);
}

const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const packages = [
  '@img/sharp-darwin-x64',
  '@img/sharp-libvips-darwin-x64',
  '@napi-rs/canvas-darwin-x64',
];

const specs = [];
for (const name of packages) {
  const entry = lock.packages[`node_modules/${name}`];
  if (entry?.version) specs.push(`${name}@${entry.version}`);
}

if (specs.length === 0) {
  console.log('[mac-x64-natives] no x64 native packages found in lockfile — nothing to do');
  process.exit(0);
}

console.log(`[mac-x64-natives] force-installing: ${specs.join(', ')}`);
execSync(`npm install --no-save --force ${specs.join(' ')}`, { stdio: 'inherit' });

let missing = 0;
for (const spec of specs) {
  const name = spec.slice(0, spec.lastIndexOf('@'));
  if (!fs.existsSync(`node_modules/${name}`)) {
    console.error(`[mac-x64-natives] MISSING after install: ${name}`);
    missing += 1;
  }
}
if (missing > 0) process.exit(1);
console.log('[mac-x64-natives] all x64 native binaries present');
