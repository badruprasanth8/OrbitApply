// Append-only local telemetry for automation quality signals.
// Kept dependency-free and synchronous: telemetry must never block an apply lane.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { incrementLowConfidenceMappings, incrementGroundingViolations } from './engineStatus.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function dataDir() {
  return process.env.ORBIT_DATA_DIR
    ? path.resolve(process.env.ORBIT_DATA_DIR)
    : path.join(__dirname, '..', '..', 'data');
}

function telemetryDir() {
  return path.join(dataDir(), 'telemetry');
}

function lowConfidenceFile() {
  return path.join(telemetryDir(), 'low-confidence-mappings.jsonl');
}

function ensureTelemetryDir() {
  fs.mkdirSync(telemetryDir(), { recursive: true });
}

export function appendTelemetryJsonl(fileName, record) {
  try {
    ensureTelemetryDir();
    const row = { ts: new Date().toISOString(), ...record };
    fs.appendFileSync(path.join(telemetryDir(), fileName), `${JSON.stringify(row)}\n`, 'utf8');
    return row;
  } catch (err) {
    console.warn('[telemetry] append failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Log a low-confidence form-field mapping. This is the canonical grounding
 * signal used when the ONNX/DOM mapper is not confident enough to safely
 * answer without human review.
 */
export function logLowConfidenceMapping({ fieldId, label, portal, jobUrl, confidence, matchedSlot, method }) {
  incrementLowConfidenceMappings();
  incrementGroundingViolations();
  return appendTelemetryJsonl('low-confidence-mappings.jsonl', {
    event: 'low_confidence_field_mapping',
    fieldId: fieldId ?? '',
    label: label ?? '',
    portal: portal ?? 'unknown',
    jobUrl: jobUrl ?? '',
    confidence: confidence ?? 0,
    matchedSlot: matchedSlot ?? null,
    method: method ?? 'unknown',
  });
}

export function readTelemetryJsonl(fileName) {
  try {
    const file = path.join(telemetryDir(), fileName);
    if (!fs.existsSync(file)) return [];
    return fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function countTelemetryEvents(fileName) {
  try {
    const file = path.join(telemetryDir(), fileName);
    if (!fs.existsSync(file)) return 0;
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).length;
  } catch {
    return 0;
  }
}

export function getAutomationTelemetrySummary() {
  return {
    lowConfidenceMappings: countTelemetryEvents('low-confidence-mappings.jsonl'),
    lowConfidenceMappingLog: lowConfidenceFile(),
  };
}
