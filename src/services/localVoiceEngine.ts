/**
 * Firefox-style on-demand local voice engine — speech-to-text runs 100% in the
 * browser via @huggingface/transformers (Xenova/whisper-tiny.en, quantized q8,
 * ~39 MB). Zero audio ever leaves the user's machine.
 *
 * The model is NEVER pre-downloaded: the first microphone click triggers the
 * fetch with a real progress callback, then the browser cache serves every
 * subsequent session. Users can reclaim the disk space anytime via
 * deleteCachedVoiceModel().
 */

export type VoiceEngineState =
  | 'unloaded'
  | 'downloading'
  | 'ready'
  | 'recording'
  | 'transcribing'
  | 'error';

export interface VoiceProgress {
  state: VoiceEngineState;
  /** 0..100 while downloading; null otherwise */
  downloadPct: number | null;
  error: string | null;
}

type Transcriber = (audio: Float32Array) => Promise<{ text: string }>;
type PipelineLoader = (onProgress: (pct: number) => void) => Promise<Transcriber>;

const MODEL_ID = 'Xenova/whisper-tiny.en';

/** Default loader — lazily imports transformers.js so the ~1MB library chunk
 * itself also stays out of the initial page bundle. */
const defaultLoader: PipelineLoader = async (onProgress) => {
  const { pipeline, env } = await import('@huggingface/transformers');
  env.allowLocalModels = false;
  // Serve the onnxruntime WASM runtime from the CDN — bundling it through Vite
  // dev server breaks worker resolution, and the CDN copy is byte-identical.
  (env.backends as { onnx?: { wasm?: { wasmPaths?: string } } }).onnx!.wasm!.wasmPaths =
    'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/';
  const transcriber = await pipeline('automatic-speech-recognition', MODEL_ID, {
    dtype: 'q8',
    progress_callback: (p: { status?: string; progress?: number }) => {
      if (p.status === 'progress' && typeof p.progress === 'number') {
        onProgress(Math.round(p.progress));
      }
    },
  });
  return async (audio: Float32Array) => {
    const out = await (transcriber as (a: Float32Array) => Promise<{ text?: string; chunks?: unknown }>)(audio);
    return { text: (out?.text ?? '').trim() };
  };
};

export class LocalVoiceEngine {
  private loader: PipelineLoader;
  private transcriber: Transcriber | null = null;
  private state: VoiceEngineState = 'unloaded';
  private downloadPct: number | null = null;
  private error: string | null = null;
  private listeners = new Set<(p: VoiceProgress) => void>();

  private mediaRecorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private stream: MediaStream | null = null;

  constructor(loader?: PipelineLoader) {
    this.loader = loader ?? defaultLoader;
  }

  getState(): VoiceProgress {
    return { state: this.state, downloadPct: this.downloadPct, error: this.error };
  }

  subscribe(fn: (p: VoiceProgress) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    const snapshot = this.getState();
    for (const fn of this.listeners) fn(snapshot);
  }

  private setState(state: VoiceEngineState, patch: Partial<VoiceProgress> = {}) {
    this.state = state;
    if (patch.downloadPct !== undefined) this.downloadPct = patch.downloadPct;
    if (patch.error !== undefined) this.error = patch.error;
    if (state !== 'downloading' && state !== 'unloaded') this.downloadPct = null;
    this.emit();
  }

  /** Download + warm the model if needed. Resolves when ready to record. */
  async ensureReady(): Promise<void> {
    if (this.transcriber) {
      if (this.state !== 'recording' && this.state !== 'transcribing') this.setState('ready');
      return;
    }
    if (this.state === 'downloading') return; // caller will re-invoke on ready
    this.setState('downloading', { downloadPct: 0, error: null });
    try {
      this.transcriber = await this.loader((pct) => {
        this.downloadPct = pct;
        this.emit();
      });
      this.setState('ready', { error: null });
    } catch (err) {
      this.transcriber = null;
      this.setState('error', { error: err instanceof Error ? err.message : 'Voice model download failed' });
      throw err;
    }
  }

  /** Begin capturing microphone audio. Requires ensureReady() first. */
  async startRecording(): Promise<void> {
    if (!this.transcriber) throw new Error('voice model not ready');
    if (this.state === 'recording') return;

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.chunks = [];
    const recorder = new MediaRecorder(this.stream);
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    this.mediaRecorder = recorder;
    recorder.start(250);
    this.setState('recording');
  }

  /** Stop recording, transcribe locally, return the text. */
  async stopAndTranscribe(): Promise<string> {
    const recorder = this.mediaRecorder;
    if (!recorder || this.state !== 'recording') return '';

    const blob = await new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(this.chunks, { type: recorder.mimeType || 'audio/webm' }));
      recorder.stop();
    });
    this.mediaRecorder = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;

    this.setState('transcribing');
    try {
      const audio = await decodeToMono16k(blob);
      const out = await this.transcriber!(audio);
      this.setState('ready');
      return out.text;
    } catch (err) {
      this.setState('error', { error: err instanceof Error ? err.message : 'Transcription failed' });
      return '';
    }
  }

  /** Cancel an in-flight recording without transcribing. */
  cancelRecording() {
    if (this.mediaRecorder && this.state === 'recording') {
      try { this.mediaRecorder.stop(); } catch { /* already stopped */ }
    }
    this.mediaRecorder = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.transcriber) this.setState('ready');
  }
}

/** Decode any audio blob to 16kHz mono Float32 — Whisper's expected input. */
export async function decodeToMono16k(blob: Blob): Promise<Float32Array> {
  const arrayBuffer = await blob.arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const decoded = await new AudioContext().decodeAudioData(arrayBuffer);
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();
  void ctx;
  return new Float32Array(rendered.getChannelData(0));
}

/** Delete the cached Whisper model so users can reclaim ~39 MB of disk. */
export async function deleteCachedVoiceModel(): Promise<{ cachesDeleted: number }> {
  let cachesDeleted = 0;
  if (typeof caches !== 'undefined') {
    const keys = await caches.keys();
    for (const key of keys) {
      if (/transformers|xenova|huggingface|onnx/i.test(key)) {
        await caches.delete(key);
        cachesDeleted += 1;
      }
    }
  }
  // transformers.js v3 stores model files in the Cache API; some builds also
  // use IndexedDB — clear those databases best-effort.
  if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
    try {
      const dbs = await indexedDB.databases();
      for (const db of dbs) {
        if (db.name && /transformers|xenova|huggingface|onnx/i.test(db.name)) {
          indexedDB.deleteDatabase(db.name);
        }
      }
    } catch { /* databases() unsupported — nothing more we can do */ }
  }
  return { cachesDeleted };
}
