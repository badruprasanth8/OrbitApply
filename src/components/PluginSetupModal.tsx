import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Download, Check, Copy, Puzzle, Loader2, FolderOpen, MousePointerClick, KeyRound } from 'lucide-react';

type DownloadState = 'idle' | 'packaging' | 'downloaded';

/**
 * Plugin Setup & Download — the 1-click extension installer guide.
 * Download triggers the real zip stream plus an animated packaging sequence,
 * then expands a 3-step visual setup stepper with live pairing-code handshake.
 */
export function PluginSetupModal({
  open,
  onClose,
  onPaired,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  onPaired?: () => void;
  notify: (msg: string) => void;
}) {
  const [dlState, setDlState] = useState<DownloadState>('idle');
  const [copied, setCopied] = useState(false);
  const [pairing, setPairing] = useState<{ code: string; expiresAt: number } | null>(null);
  const [paired, setPaired] = useState(false);
  const pollRef = useRef<number | null>(null);

  const refreshPairing = useCallback(async () => {
    try {
      const [codeRes, devRes] = await Promise.all([
        fetch('/api/extension/pairing-code').then((r) => r.json()),
        fetch('/api/extension/devices').then((r) => r.json()),
      ]);
      if (codeRes?.ok) setPairing({ code: codeRes.code, expiresAt: codeRes.expiresAt });
      if (devRes?.ok) {
        const fresh = (devRes.devices ?? []).some(
          (d: { lastSeenAt: string | null }) => d.lastSeenAt && Date.now() - new Date(d.lastSeenAt).getTime() < 120000,
        );
        if (fresh && !paired) {
          setPaired(true);
          onPaired?.();
          notify('Chrome plugin connected — filling is ready');
        }
      }
    } catch { /* backend starting */ }
  }, [paired, notify, onPaired]);

  useEffect(() => {
    if (!open) return;
    void refreshPairing();
    pollRef.current = window.setInterval(() => void refreshPairing(), 3000);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [open, refreshPairing]);

  // Reset the download animation each time the modal opens fresh
  useEffect(() => {
    if (open) {
      setDlState('idle');
      setCopied(false);
    }
  }, [open]);

  const startDownload = () => {
    setDlState('packaging');
    // Kick off the real zip download immediately — the animation plays alongside it.
    const a = document.createElement('a');
    a.href = '/api/extension/download';
    a.download = 'resume-scan-browser-extension.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => setDlState('downloaded'), 1800);
  };

  const copyExtensionsUrl = () => {
    void navigator.clipboard.writeText('chrome://extensions');
    setCopied(true);
    notify('chrome://extensions copied — paste it into a new Chrome tab');
    window.setTimeout(() => setCopied(false), 1800);
  };

  const steps = [
    {
      icon: FolderOpen,
      title: 'Unzip the download',
      body: 'Extract resume-scan-browser-extension.zip anywhere — your Downloads folder is fine.',
    },
    {
      icon: MousePointerClick,
      title: 'Load it in Chrome',
      body: 'Open chrome://extensions, enable Developer mode (top right), click Load unpacked and choose the unzipped folder.',
      action: (
        <button
          onClick={copyExtensionsUrl}
          data-testid="copy-extensions-url"
          className="mt-2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E2E8F0] text-xs font-medium text-[#0052CC] hover:bg-[#EFF6FF] transition-colors"
        >
          {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
          {copied ? 'Copied!' : 'Copy chrome://extensions'}
        </button>
      ),
    },
    {
      icon: KeyRound,
      title: 'Enter the pairing code',
      body: 'Click the resume-scan icon in the Chrome toolbar and type this code:',
    },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          data-testid="plugin-setup-modal"
        >
          <motion.div
            className="w-[min(620px,calc(100vw-40px))] max-h-[88vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-[#E2E8F0]"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-6 pt-5 pb-4 border-b border-[#F1F5F9]">
              <span className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#0052CC] flex items-center justify-center">
                <Puzzle size={19} />
              </span>
              <div className="flex-1">
                <h2 className="text-base font-bold text-[#0F172A] tracking-tight">Get the Chrome Plugin</h2>
                <p className="text-xs text-[#64748B]">Fills applications inside your own browser — you always click submit yourself.</p>
              </div>
              <button onClick={onClose} className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors">
                <X size={16} />
              </button>
            </div>

            <div className="px-6 py-5 space-y-5">
              {/* Download button + animated states */}
              <div>
                <motion.button
                  onClick={startDownload}
                  disabled={dlState === 'packaging'}
                  data-testid="download-plugin-btn"
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#0052CC] text-white text-sm font-semibold shadow-[0_4px_14px_rgba(0,82,204,0.25)] hover:bg-[#0747A6] transition-colors disabled:opacity-80"
                  whileTap={{ scale: 0.98 }}
                >
                  {dlState === 'packaging' ? (
                    <><Loader2 size={16} className="animate-spin" /> Packaging extension…</>
                  ) : dlState === 'downloaded' ? (
                    <><Check size={16} /> Download again (.zip)</>
                  ) : (
                    <><Download size={16} /> Download Chrome Plugin (.zip)</>
                  )}
                </motion.button>

                <AnimatePresence>
                  {dlState === 'packaging' && (
                    <motion.div
                      className="mt-3 h-1.5 rounded-full bg-[#EFF6FF] overflow-hidden"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      <motion.div
                        className="h-full rounded-full bg-[#0052CC]"
                        initial={{ width: '4%' }}
                        animate={{ width: '96%' }}
                        transition={{ duration: 1.7, ease: [0.25, 0.6, 0.35, 1] }}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>

                <AnimatePresence>
                  {dlState === 'downloaded' && (
                    <motion.div
                      className="mt-3 flex items-center gap-2 text-[13px] font-medium text-[#047857]"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      data-testid="download-success"
                    >
                      <motion.span
                        className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center"
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ type: 'spring', stiffness: 500, damping: 15 }}
                      >
                        <Check size={12} strokeWidth={3} />
                      </motion.span>
                      Downloaded! Unzip &amp; load in Chrome
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* 3-step visual stepper — expands after download starts */}
              <AnimatePresence>
                {dlState !== 'idle' && (
                  <motion.div
                    className="space-y-3 overflow-hidden"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                    data-testid="setup-stepper"
                  >
                    {steps.map((step, i) => {
                      const Icon = step.icon;
                      return (
                        <motion.div
                          key={step.title}
                          className="flex gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFC] px-4 py-3.5"
                          initial={{ opacity: 0, x: -14 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: 0.12 * i, duration: 0.3 }}
                        >
                          <div className="flex flex-col items-center">
                            <span className="w-7 h-7 rounded-full bg-[#0052CC] text-white text-xs font-bold flex items-center justify-center shrink-0">
                              {i + 1}
                            </span>
                            {i < steps.length - 1 && <span className="w-px flex-1 bg-[#E2E8F0] mt-1" />}
                          </div>
                          <div className="flex-1 min-w-0 pb-1">
                            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0F172A]">
                              <Icon size={13} className="text-[#0052CC]" /> {step.title}
                            </div>
                            <p className="text-xs text-[#64748B] leading-relaxed mt-0.5">{step.body}</p>
                            {step.action}
                            {i === 2 && (
                              <div className="mt-2.5 flex items-center gap-3 flex-wrap">
                                <div className="font-mono text-xl font-bold tracking-[0.3em] text-[#0052CC] bg-[#EFF6FF] border border-[#0052CC]/20 rounded-lg px-4 py-2" data-testid="modal-pairing-code">
                                  {pairing?.code ?? '······'}
                                </div>
                                <AnimatePresence mode="wait">
                                  {paired ? (
                                    <motion.span
                                      key="paired"
                                      className="flex items-center gap-1.5 text-xs font-semibold text-[#047857]"
                                      initial={{ opacity: 0, scale: 0.8 }}
                                      animate={{ opacity: 1, scale: 1 }}
                                      transition={{ type: 'spring', stiffness: 400, damping: 17 }}
                                      data-testid="pairing-success"
                                    >
                                      <motion.span
                                        className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center"
                                        initial={{ scale: 0, rotate: -90 }}
                                        animate={{ scale: 1, rotate: 0 }}
                                        transition={{ type: 'spring', stiffness: 450, damping: 14 }}
                                      >
                                        <Check size={12} strokeWidth={3} />
                                      </motion.span>
                                      Plugin connected — you're all set!
                                    </motion.span>
                                  ) : (
                                    <motion.span
                                      key="waiting"
                                      className="flex items-center gap-1.5 text-xs text-[#B45309]"
                                      initial={{ opacity: 0 }}
                                      animate={{ opacity: 1 }}
                                      exit={{ opacity: 0 }}
                                      data-testid="pairing-waiting"
                                    >
                                      <motion.span
                                        className="w-2 h-2 rounded-full bg-[#F59E0B]"
                                        animate={{ opacity: [1, 0.25, 1] }}
                                        transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                                      />
                                      Waiting for extension handshake…
                                    </motion.span>
                                  )}
                                </AnimatePresence>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>

              {dlState === 'idle' && (
                <p className="text-xs text-[#64748B] leading-relaxed text-center">
                  One click downloads everything you need — then a 3-step guide walks you through the 2-minute install.
                </p>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
