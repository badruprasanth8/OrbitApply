import os from 'node:os';
import { execFile } from 'node:child_process';

let acceleratorsCache = null;
let acceleratorsPending = null;

function detectAccelerators() {
  if (acceleratorsCache) return acceleratorsCache;
  if (acceleratorsPending) return acceleratorsCache; // still detecting; return null for now

  if (os.platform() !== 'win32') {
    acceleratorsCache = {
      npuDetected: false,
      npuName: '',
      gpuName: '',
      onnxRuntime: 'onnxruntime-node / DirectML / WebGPU',
      recommendedHfDevice: 'cpu',
      recommendedModel: 'Xenova/all-MiniLM-L6-v2',
    };
    return acceleratorsCache;
  }

  acceleratorsPending = true;
  const psScript =
    "$candidates = @(Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '\\bNPU\\b|Neural|Ryzen AI|XDNA' } | Select-Object -ExpandProperty Name); " +
    "$npu = ($candidates | Where-Object { $_ -match '\\bNPU\\b' } | Select-Object -First 1); if (-not $npu) { $npu = $candidates | Select-Object -First 1 }; " +
    "$gpu = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Name; " +
    "@{ npu = $npu; gpu = $gpu } | ConvertTo-Json -Compress";
  execFile(
    'powershell',
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    { timeout: 12000 },
    (err, stdout) => {
      let npuName = '';
      let gpuName = '';
      if (!err && stdout) {
        try {
          const parsed = JSON.parse(stdout.trim());
          npuName = parsed.npu ?? '';
          gpuName = parsed.gpu ?? '';
        } catch {
          // leave blank
        }
      }
      const npuDetected = Boolean(npuName);
      acceleratorsCache = {
        npuDetected,
        npuName: npuName || '',
        gpuName: gpuName || '',
        onnxRuntime: 'onnxruntime-node / DirectML / WebGPU',
        recommendedHfDevice: npuDetected ? 'dml' : gpuName ? 'webgpu' : 'cpu',
        recommendedModel: 'Xenova/all-MiniLM-L6-v2',
      };
      acceleratorsPending = null;
    }
  );
  // first call: return optimistic placeholder while detection completes
  acceleratorsCache = {
    npuDetected: false,
    npuName: '',
    gpuName: 'detecting…',
    onnxRuntime: 'onnxruntime-node / DirectML / WebGPU',
    recommendedHfDevice: 'cpu',
    recommendedModel: 'Xenova/all-MiniLM-L6-v2',
    detectionPending: true,
  };
  return acceleratorsCache;
}

export function recommendParallelJobs({ cpuCores, totalRamGb, freeRamGb }) {
  const compute = (coreBudget, ramBudgetGb, minClamp, maxClamp) => {
    const reservedCores = Math.max(2, Math.ceil(cpuCores * 0.2));
    const reservedRamGb = Math.max(2.5, totalRamGb * 0.2);
    const usableCores = Math.max(1, cpuCores - reservedCores);
    const usableRamGb = Math.max(freeRamGb * 0.78, totalRamGb * 0.35) - reservedRamGb * 0; // pool below already excludes reservation via free ram weighting
    const ramPool = Math.max(0.5, Math.max(freeRamGb * 0.78, totalRamGb * 0.35));

    const byCores = Math.floor(usableCores / coreBudget);
    const byRam = Math.floor(ramPool / ramBudgetGb);
    const raw = Math.min(byCores, byRam);
    const recommended = Math.max(minClamp, Math.min(maxClamp, raw));
    return { recommended, usableCores, ramPool, byCores, byRam, reservedCores, reservedRamGb };
  };

  // Stagehand browser workers: heavy (chromium instance each).
  const sh = compute(1.5, 0.75, 1, 12);
  const shMaxSafe = Math.max(sh.recommended, Math.min(16, Math.min(sh.byCores + 2, sh.byRam + 2)));

  // Durable API workers: light HTTP/OTP lanes.
  const api = compute(0.5, 0.18, 1, 16);

  const recommended = sh.recommended;
  const tier = recommended <= 2 ? 'Eco' : recommended <= 4 ? 'Balanced' : recommended <= 7 ? 'Turbo' : 'Hyper';

  const rationale = cpuCores > 0
    ? `${cpuCores} cores: reserve ${sh.reservedCores} for OS/Electron/WebGL -> ${sh.usableCores} usable; ` +
      `each browser worker needs ~1.5 cores -> ${sh.byCores} workers by CPU. ` +
      `RAM pool ${sh.ramPool.toFixed(1)} GB (max(78% of ${freeRamGb.toFixed(1)} GB free, 35% of ${totalRamGb.toFixed(1)} GB total)); ` +
      `~0.75 GB per browser worker -> ${sh.byRam} workers by RAM. ` +
      `Recommended = min(CPU, RAM) clamped 1..12 = ${recommended} (${tier}).`
    : `CPU cores undetectable on this platform — conservative estimate from RAM alone: ` +
      `${recommended} worker${recommended === 1 ? '' : 's'} (${tier}).`;

  return {
    stagehandBrowser: {
      recommended: sh.recommended,
      maxSafe: shMaxSafe,
      coresPerWorker: 1.5,
      ramPerWorkerGb: 0.75,
    },
    durableApi: {
      recommended: api.recommended,
      maxSafe: Math.max(api.recommended, Math.min(16, api.byCores + 4)),
      coresPerWorker: 0.5,
      ramPerWorkerGb: 0.18,
    },
    recommended,
    maxSafe: shMaxSafe,
    tier,
    rationale,
  };
}

export function getSystemResources() {
  const cpus = os.cpus();
  const totalRamGb = os.totalmem() / 1024 ** 3;
  const freeRamGb = os.freemem() / 1024 ** 3;
  // os.cpus() returns [] on some platforms (e.g. Android) — fall back to the
  // scheduler's real parallelism hint before declaring cores undetectable.
  const cpuCores = cpus.length > 0
    ? cpus.length
    : (typeof os.availableParallelism === 'function' ? os.availableParallelism() : 0);
  const rec = recommendParallelJobs({ cpuCores, totalRamGb, freeRamGb });

  return {
    cpu: {
      model: cpus[0]?.model ?? 'unknown',
      cores: cpuCores,
      speedMhz: cpus[0]?.speed ?? 0,
    },
    ram: {
      totalGb: Math.round(totalRamGb * 10) / 10,
      freeGb: Math.round(freeRamGb * 10) / 10,
      usedGb: Math.round((totalRamGb - freeRamGb) * 10) / 10,
    },
    platform: os.platform(),
    arch: os.arch(),
    accelerators: detectAccelerators(),
    recommendation: rec,
    buildpack: {
      bundler: 'rsbuild-rspack-rust',
      transpiler: 'swc-rust',
      css: 'lightningcss-rust',
    },
    sdks: {
      stagehand: '3.7.5',
      dbos: '5.7.0',
    },
  };
}
