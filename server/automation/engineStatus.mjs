// Live Stagehand/AI engine status tracker.

const status = {
  state: 'idle',
  activePortal: null,
  activeJob: null,
  lastAction: 'engine initialized',
  updatedAt: new Date().toISOString(),
  totalRuns: 0,
  totalOtpVerified: 0,
  groundingViolations: 0,
  lowConfidenceMappings: 0,
  awaitingHumanInput: 0,
  deferredWorkflows: 0,
};

export function setStagehandState(state, extra = {}) {
  status.state = state;
  if ('activePortal' in extra) status.activePortal = extra.activePortal;
  if ('activeJob' in extra) status.activeJob = extra.activeJob;
  if (extra.lastAction) status.lastAction = extra.lastAction;
  status.updatedAt = new Date().toISOString();
}

export function incrementRuns() {
  status.totalRuns++;
  status.updatedAt = new Date().toISOString();
}

export function incrementOtpVerified() {
  status.totalOtpVerified++;
  status.updatedAt = new Date().toISOString();
}

export function incrementGroundingViolations() {
  status.groundingViolations++;
  status.updatedAt = new Date().toISOString();
}

export function incrementLowConfidenceMappings() {
  status.lowConfidenceMappings++;
  status.updatedAt = new Date().toISOString();
}

export function setAwaitingHumanInputCount(count) {
  status.awaitingHumanInput = Math.max(0, Number(count) || 0);
  status.updatedAt = new Date().toISOString();
}

export function setDeferredWorkflowCount(count) {
  status.deferredWorkflows = Math.max(0, Number(count) || 0);
  status.updatedAt = new Date().toISOString();
}

export function getStagehandEngineStatus() {
  return { ...status };
}
