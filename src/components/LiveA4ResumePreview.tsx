import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Printer, FileDown, Copy, Wand2, Undo2, Redo2, Loader2, Columns2 } from 'lucide-react';
import type { ResumeProfile, ResumeDesignConfig } from '../types';
import { RESUME_TEMPLATES, estimateA4PageFillPct, clampDesignConfig, computeAutoFitConfig, DEFAULT_RESUME_DESIGN } from '../lib/resumeDesign';
import { buildSheetDocumentHtml } from '../../shared/resumeSheet.mjs';
import { resolveCustomization } from '../lib/templatePresets';
import { computeAtsBreakdown } from '../lib/atsBreakdown';
import { AtsScorePill, AtsBreakdownDrawer } from './AtsBreakdown';

function pt(v: number): string {
  return `${v}pt`;
}


export function LiveA4ResumePreview({
  profile,
  design,
  onDesignChange,
  notify,
  scanCtaState,
  scanDisabledReason,
  onScanCta,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  compareBefore,
  onSectionSpark: _onSectionSpark,
}: {
  profile: ResumeProfile;
  design: ResumeDesignConfig;
  onDesignChange: (d: ResumeDesignConfig) => void;
  notify?: (msg: string) => void;
  scanCtaState?: 'disabled' | 'ready' | 'scanning' | 'results';
  scanDisabledReason?: string;
  onScanCta?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  /** previous-revision snapshot — enables the Compare Before/After mirror slider */
  compareBefore?: ResumeProfile | null;
  onSectionSpark?: (sectionKey: string) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState(0.6);
  const [zoomPct, setZoomPct] = useState<number | null>(null); // null = fit-to-pane
  // section-spark hover relied on React-DOM internals; iframe truth-rendering supersedes it
  const [pulseKey, setPulseKey] = useState(0);
  const [editToast, setEditToast] = useState<string | null>(null);

  // edit confirmation: AI Editor dispatches orbit-edit-applied whenever the
  // draft mutates — flash the paper and surface an unmistakable pill
  useEffect(() => {
    let timer: number | null = null;
    const onEdit = (e: Event) => {
      const summary = (e as CustomEvent).detail?.summary ?? 'Resume updated';
      setEditToast(summary);
      setFlashKey((k) => k + 1);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setEditToast(null), 5200);
    };
    window.addEventListener('orbit-edit-applied', onEdit);
    return () => { window.removeEventListener('orbit-edit-applied', onEdit); if (timer) window.clearTimeout(timer); };
  }, []);
  const [compareOn, setCompareOn] = useState(false);

  /* ---- single source of truth: the preview renders the SAME parametric
     inline-styled document that direct-print and the downloaded PDF use —
     one shared engine (shared/resumeSheet.mjs), zero drift by construction ---- */
  const [compiledHtml, setCompiledHtml] = useState<string | null>(null);
  const [beforeHtml, setBeforeHtml] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const beforeIframeRef = useRef<HTMLIFrameElement>(null);
  const [compareSplit, setCompareSplit] = useState(50);
  const [pageCount, setPageCount] = useState(1);
  const [visiblePage, setVisiblePage] = useState(1);

  // the document is self-laying-out: once the inline packer finishes, the
  // iframe exposes __resumePageCount — poll briefly after each compile
  useEffect(() => {
    if (!compiledHtml) return;
    let polls = 0;
    const timer = window.setInterval(() => {
      polls += 1;
      try {
        const n = (iframeRef.current?.contentWindow as unknown as { __resumePageCount?: number } | null)?.__resumePageCount;
        if (n && n >= 1) {
          setPageCount(n);
          window.clearInterval(timer);
        }
      } catch { /* cross-document edge — keep polling */ }
      if (polls > 24) window.clearInterval(timer);
    }, 150);
    return () => window.clearInterval(timer);
  }, [compiledHtml]);
  const [flashKey, setFlashKey] = useState(0);

  useEffect(() => {
    // parametric single-renderer compile — the SAME shared engine builds the
    // document here in the client, in the print path, and in the headless
    // Chromium PDF exporter. no network round-trip, zero drift by construction.
    const timer = window.setTimeout(() => {
      try {
        const customization = resolveCustomization(design, Boolean(profile.showPhoto));
        setCompiledHtml(buildSheetDocumentHtml(profile, customization));
      } catch {
        setCompiledHtml(null);
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [profile, design]);

  useEffect(() => {
    if (!compareOn || !compareBefore) { setBeforeHtml(null); return; }
    try {
      const beforeDesign = clampDesignConfig(compareBefore.design ?? DEFAULT_RESUME_DESIGN);
      setBeforeHtml(buildSheetDocumentHtml(compareBefore, resolveCustomization(beforeDesign, Boolean(compareBefore.showPhoto))));
    } catch {
      setBeforeHtml(null);
    }
  }, [compareOn, compareBefore]);

  // Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) session undo-redo — skipped while typing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (canUndo) { e.preventDefault(); onUndo?.(); }
      } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        if (canRedo) { e.preventDefault(); onRedo?.(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canUndo, canRedo, onUndo, onRedo]);

  // compare mode requires a before snapshot — auto-release when history resets
  useEffect(() => {
    if (!compareBefore && compareOn) setCompareOn(false);
  }, [compareBefore, compareOn]);
  const scale = zoomPct === null ? fitScale : zoomPct / 100;

  // live Page X of N — derived from the scroll position of the preview pane
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const pagePx = 1123 * scale; // A4 ratio reference at CSS density
      if (pagePx <= 0) return;
      const idx = Math.min(pageCount, Math.max(1, Math.floor((el.scrollTop + el.clientHeight * 0.4) / pagePx) + 1));
      setVisiblePage(idx);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => el.removeEventListener('scroll', onScroll);
  }, [scale, pageCount]);
  const zoomIn = () => setZoomPct((z) => Math.min(150, Math.round(((z === null ? fitScale * 100 : z) + 10) / 10) * 10));
  const zoomOut = () => setZoomPct((z) => Math.max(50, Math.round(((z === null ? fitScale * 100 : z) - 10) / 10) * 10));
  const zoomFit = () => setZoomPct(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setFitScale(Math.min(1, (entry.contentRect.width - 4) / 794));
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const signature = `${design.templateId}-${design.leftColumnPct}-${design.columns}`;
  useEffect(() => {
    setPulseKey((k) => k + 1);
  }, [signature]);

  const d = clampDesignConfig(design);
  const fill = estimateA4PageFillPct(profile, d);
  const template = RESUME_TEMPLATES.find((t) => t.id === d.templateId) ?? RESUME_TEMPLATES[0];
  const paper = d.paperTint === 'warm-ivory' ? '#FCFBF7' : '#FFFFFF';
  const [atsOpen, setAtsOpen] = useState(false);
  const atsScore = useMemo(() => computeAtsBreakdown(profile, d, pageCount).score, [profile, d, pageCount]);

  const autoFit = () => {
    if (fill.fillPct <= 100) return;
    const next = computeAutoFitConfig(d);
    if (!next) {
      notify?.('Auto-fit minimums reached — consider trimming content');
      return;
    }
    onDesignChange(next);
    notify?.('Auto-fit applied — tightened margins, line height & font one notch');
  };

  const printInPlace = () => {
    // print ONLY the compiled A4 document inside the isolated iframe — the app
    // sidebar, chat pane and grid chrome can never leak into the printout
    const win = iframeRef.current?.contentWindow;
    if (win) { win.focus(); win.print(); return; }
    // fallback (html still compiling): legacy path
    // direct in-place print — print.css strips all app chrome and forces
    // clean LTR A4 output with exact background colors; zero new tabs
    window.print();
  };

  const [exporting, setExporting] = useState<'pdf' | 'docx' | null>(null);

  const downloadExport = async (kind: 'pdf' | 'docx') => {
    if (exporting) return;
    setExporting(kind);
    try {
      const customization = resolveCustomization(d, Boolean(profile.showPhoto));
      const res = await fetch(`/api/export/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile, design: d, customization, previewPageCount: pageCount }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        notify?.(`Export failed — ${err?.error ?? `HTTP ${res.status}`}`);
        return;
      }
      // read the page-parity verification honestly before downloading
      const parity = res.headers.get('X-Resume-Page-Parity');
      const pdfPages = res.headers.get('X-Resume-Page-Count');
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = disposition.match(/filename="([^"]+)"/);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = match?.[1] ?? `resume.${kind}`;
      a.click();
      URL.revokeObjectURL(a.href);
      if (kind === 'pdf') {
        notify?.(parity === 'true'
          ? `PDF downloaded — ${pdfPages ?? pageCount} page(s), matches preview exactly`
          : parity === 'false'
            ? `PDF downloaded — page count differs from preview (${pdfPages} vs ${pageCount})`
            : 'PDF downloaded — 100% selectable text');
        // anti-rejection pre-flight (#214): an unparseable resume is a silent
        // rejection. round-trip the exact export and warn honestly — fire and
        // forget, the download itself never waits on it.
        fetch('/api/export/ats-self-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profile, design: d, customization }),
        }).then((r) => r.json()).then((j) => {
          if (!j?.ok) return;
          if (j.pass) {
            notify?.('ATS pre-flight passed — your exported resume round-trips cleanly (roles, contact, skills all parse)');
          } else {
            const failed = (j.checks ?? []).filter((c: { pass: boolean }) => !c.pass).map((c: { detail: string }) => c.detail).slice(0, 2).join(' · ');
            notify?.(`ATS pre-flight warning — ${failed}`);
          }
        }).catch(() => { /* pre-flight is advisory — silence is fine */ });
      } else {
        notify?.('Editable Word document downloaded — open in Word or Google Docs');
      }
    } catch {
      notify?.('Export failed — is the resume-scan server running?');
    } finally {
      setExporting(null);
    }
  };


  const copyText = () => {
    const lines = [
      profile.fullName,
      profile.headline,
      [profile.email, profile.phone, profile.location, profile.linkedInUrl, profile.githubUrl, profile.portfolioUrl].filter(Boolean).join(' · '),
      '',
      profile.summary ? `SUMMARY\n${profile.summary}` : '',
      profile.skills.length > 0 ? `SKILLS\n${profile.skills.join(' · ')}` : '',
      ...profile.experience.filter((e) => !e.excluded).map(
        (e) => `${e.role}${e.company ? ` — ${e.company}` : ''} (${e.duration})\n${e.highlights.filter((x, hi) => x && !(Array.isArray(e.excludedHighlights) ? e.excludedHighlights : []).includes(hi)).map((h) => `• ${h}`).join('\n')}`
      ),
      profile.education ? `EDUCATION\n${profile.education}` : '',
      ...(profile.extraSections ?? []).map(
        (sec) => `${sec.title.toUpperCase()}\n${sec.items.map((it) => `${it.heading}${it.subheading ? ` — ${it.subheading}` : ''}\n${it.description}`).join('\n')}`
      ),
    ].filter(Boolean);
    void navigator.clipboard.writeText(lines.join('\n\n'));
    notify?.('Plain-text resume copied to clipboard');
  };

  const fillColor = fill.status === 'overflow' ? 'text-[#D97706]' : fill.status === 'light' ? 'text-[#475569]' : 'text-[#10B981]';

  return (
    <div className="rounded-[10px] bg-[#E9EDF1] overflow-hidden" style={{ boxShadow: 'inset 0 0 0 1px rgba(16,24,40,0.05)', backgroundImage: 'radial-gradient(circle, rgba(100,116,139,0.28) 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
      {/* Floating white toolbar — two independently-wrapping rows so narrow split panes never clip the right edge */}
      <div className="m-3 mb-0 px-3 py-2 bg-white rounded-lg shadow-sm space-y-1.5 min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <span className="px-2 py-0.5 rounded-full bg-[#0052CC]/10 border border-[#0052CC]/25 text-[#0052CC] font-mono text-[11px] tracking-wide shrink-0">
            {template.name}
          </span>
          <AtsScorePill score={atsScore} testId="preview-ats-pill" onClick={() => setAtsOpen(true)} />
          <span className="font-mono text-[11px] tracking-widest text-[#475569] tabular-nums whitespace-nowrap">
            A4 · 794×1123 · Zoom
          </span>
          <span
            data-testid="page-count-indicator"
            className="flex items-center h-5 px-1.5 rounded text-[10px] font-mono font-semibold text-[#475569] bg-[#F1F3F5] whitespace-nowrap"
            title="Discrete A4 pages packed by the off-screen height packer"
          >{`Page ${visiblePage} of ${pageCount}`}</span>
          <span className="flex items-center gap-0.5" data-testid="zoom-controls">
            <button
              onClick={zoomOut}
              disabled={zoomPct !== null && zoomPct <= 50}
              data-testid="zoom-out"
              title="Zoom out (min 50%)"
              className="w-5 h-5 rounded flex items-center justify-center text-[13px] font-bold text-[#475569] hover:bg-[#F1F3F5] transition-colors disabled:opacity-30"
            >
              −
            </button>
            <button
              onClick={zoomFit}
              data-testid="zoom-readout"
              title="Reset to fit-to-pane"
              className="px-1 h-5 rounded font-mono text-[11px] tabular-nums text-[#0F172A] hover:bg-[#F1F3F5] transition-colors min-w-[38px] text-center"
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              onClick={zoomIn}
              disabled={zoomPct !== null && zoomPct >= 150}
              data-testid="zoom-in"
              title="Zoom in (max 150%)"
              className="w-5 h-5 rounded flex items-center justify-center text-[13px] font-bold text-[#475569] hover:bg-[#F1F3F5] transition-colors disabled:opacity-30"
            >
              +
            </button>
            <button
              onClick={zoomFit}
              data-testid="zoom-fit"
              title="Fit to pane width"
              className={`px-1.5 h-5 rounded text-[10px] font-medium transition-colors ${zoomPct === null ? 'bg-[#0F172A] text-white' : 'text-[#475569] hover:bg-[#F1F3F5]'}`}
            >
              Fit
            </button>
          </span>
          <span className={`font-mono text-[11px] tabular-nums whitespace-nowrap ${fillColor}`}>
            Page Fill: {fill.fillPct}% · {fill.pages}pg
          </span>
          {fill.status === 'overflow' && (
            <button
              onClick={autoFit}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFFBEB] text-[11px] font-medium text-[#D97706] hover:brightness-[0.97] transition-all"
              title="Step margins, line height & font down one notch toward a single page"
            >
              <Wand2 size={11} /> Auto-Fit 1 Page
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 min-w-0" data-testid="preview-toolbar-actions">
          {onUndo && (
            <button
              onClick={onUndo}
              disabled={!canUndo}
              data-testid="toolbar-undo"
              title="Undo (Ctrl+Z)"
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#F1F3F5] text-[11px] text-[#0F172A] font-medium hover:bg-[#E2E8F0] transition-colors disabled:opacity-35"
            >
              <Undo2 size={11} /> Undo
            </button>
          )}
          {onRedo && (
            <button
              onClick={onRedo}
              disabled={!canRedo}
              data-testid="toolbar-redo"
              title="Redo (Ctrl+Y)"
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#F1F3F5] text-[11px] text-[#0F172A] font-medium hover:bg-[#E2E8F0] transition-colors disabled:opacity-35"
            >
              <Redo2 size={11} /> Redo
            </button>
          )}
          <button
            onClick={() => setCompareOn((c) => !c)}
            disabled={!compareBefore}
            data-testid="compare-toggle"
            title={compareBefore ? 'Mirror-compare the previous revision against current' : 'Make an edit first — then compare before/after'}
            className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors disabled:opacity-35 ${
              compareOn ? 'bg-[#0052CC] text-white' : 'bg-[#F1F3F5] text-[#0F172A] hover:bg-[#E2E8F0]'
            }`}
          >
            <Columns2 size={11} /> {compareOn ? 'Exit Compare' : 'Compare'}
          </button>
          <button onClick={() => void downloadExport('pdf')} disabled={exporting !== null} data-testid="download-pdf-btn" className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0052CC] text-[11px] text-white font-medium hover:bg-[#0043A8] transition-colors disabled:opacity-50 whitespace-nowrap">
            {exporting === 'pdf' ? <Loader2 size={11} className="animate-spin" /> : <FileDown size={11} />} {exporting === 'pdf' ? 'Rendering…' : 'Download PDF'}
          </button>
          <button onClick={() => void downloadExport('docx')} disabled={exporting !== null} data-testid="download-docx-btn" className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#F1F3F5] text-[11px] text-[#0F172A] font-medium hover:bg-[#E2E8F0] transition-colors disabled:opacity-50 whitespace-nowrap">
            {exporting === 'docx' ? <Loader2 size={11} className="animate-spin" /> : <FileDown size={11} />} {exporting === 'docx' ? 'Building…' : 'Word (.docx)'}
          </button>
          <button onClick={printInPlace} data-testid="print-btn" className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#F1F3F5] text-[11px] text-[#0F172A] font-medium hover:bg-[#E2E8F0] transition-colors whitespace-nowrap">
            <Printer size={11} /> Print
          </button>
          <button onClick={copyText} className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#F1F3F5] text-[11px] text-[#0F172A] hover:bg-[#F1F3F5] transition-colors whitespace-nowrap">
            <Copy size={11} /> Copy Text
          </button>
          {scanCtaState && (
            <button
              onClick={onScanCta}
              disabled={scanCtaState === 'disabled' || scanCtaState === 'scanning'}
              title={scanCtaState === 'disabled' ? scanDisabledReason : undefined}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11px] font-bold text-white transition-all whitespace-nowrap ${
                scanCtaState === 'ready'
                  ? 'hover:brightness-105'
                  : scanCtaState === 'results'
                    ? 'bg-[#0F172A] hover:bg-[#0F172A]/90'
                    : 'opacity-55 cursor-not-allowed'
              }`}
              style={
                scanCtaState === 'ready' || scanCtaState === 'disabled'
                  ? { background: 'linear-gradient(135deg,#0052CC,#0747A6)', boxShadow: '0 6px 18px -4px rgba(236,0,140,0.30)' }
                  : scanCtaState === 'scanning'
                    ? { background: '#0F172A' }
                    : undefined
              }
            >
              {scanCtaState === 'scanning' && <Loader2 size={11} className="animate-spin" />}
              {scanCtaState === 'scanning' ? 'Scanning…' : scanCtaState === 'results' ? 'View Market Results →' : 'Looks Good → Scan Market'}
            </button>
          )}
        </div>
      </div>

      {/* Scaled A4 surface on warm stationery desk — bounding box carries the
          exact scaled pixel dimensions + overflow hidden so the unscaled 794px
          layout width never inflates ancestor flex/grid min-content (the root
          cause of the page-level horizontal overflow). transform: scale() only
          affects paint, never layout — the wrapper is the layout truth. */}
      <div ref={scrollRef} className="p-4 pb-2 overflow-auto relative">
        {editToast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            data-testid="edit-confirmation-pill"
            className="sticky top-2 z-20 mx-auto w-fit flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0F172A] text-white text-[11px] font-medium shadow-lg"
          >
            <span className="w-3.5 h-3.5 rounded-full bg-[#10B981] flex items-center justify-center text-[9px] font-bold shrink-0">✓</span>
            <span className="max-w-[340px] truncate">{editToast}</span>
            <span className="text-[#94A3B8] text-[10px] shrink-0">· Click Compare to inspect</span>
          </motion.div>
        )}
        <div
          ref={wrapRef}
          className="overflow-hidden mx-auto"
          style={{
            height: Math.round(1123 * scale),
            width: Math.round(794 * scale),
            boxShadow: '0 20px 50px rgba(16,24,40,0.12)',
            borderRadius: '2px',
          }}
        >
          <div
            className="resume-a4-page relative"
            style={{
              width: '794px',
              minHeight: '1123px',
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              backfaceVisibility: 'hidden',
              background: paper,
              color: '#0f172a',
              fontSize: pt(d.baseFontPt),
              lineHeight: d.lineHeight,
              overflow: 'hidden',
            }}
          >
            {compareOn && compareBefore && beforeHtml ? (
              /* mirror split: BEFORE (left clip) over AFTER (full) with a draggable divider */
              <div style={{ position: 'absolute', inset: 0 }} data-testid="compare-mirror">
                <iframe
                  ref={iframeRef}
                  srcDoc={compiledHtml ?? ''}
                  title="resume-after"
                  style={{ position: 'absolute', inset: 0, width: '794px', height: '1123px', border: 'none', background: paper }}
                />
                <div style={{ position: 'absolute', inset: 0, width: `${compareSplit}%`, overflow: 'hidden', boxShadow: '3px 0 0 -1px rgba(0,82,204,0.9)' }}>
                  <iframe
                    ref={beforeIframeRef}
                    srcDoc={beforeHtml}
                    title="resume-before"
                    style={{ width: '794px', height: '1123px', border: 'none', background: paper }}
                  />
                </div>
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={compareSplit}
                  onChange={(e) => setCompareSplit(Number(e.target.value))}
                  data-testid="compare-slider"
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'ew-resize', margin: 0 }}
                />
                <span style={{ position: 'absolute', top: 8, left: 8, fontSize: 10, fontWeight: 700, color: '#0052CC', background: 'rgba(255,255,255,0.92)', padding: '2px 7px', borderRadius: 6, pointerEvents: 'none' }}>BEFORE</span>
                <span style={{ position: 'absolute', top: 8, right: 8, fontSize: 10, fontWeight: 700, color: '#0052CC', background: 'rgba(255,255,255,0.92)', padding: '2px 7px', borderRadius: 6, pointerEvents: 'none' }}>AFTER</span>
              </div>
            ) : (
              <iframe
                ref={iframeRef}
                srcDoc={compiledHtml ?? ''}
                title="resume-preview"
                data-testid="preview-iframe"
                style={{ width: '794px', height: '1123px', border: 'none', background: paper, display: 'block' }}
              />
            )}
            {flashKey > 0 && (
              <motion.div
                key={`flash-${flashKey}`}
                initial={{ opacity: 0.28 }}
                animate={{ opacity: 0 }}
                transition={{ duration: 1.4, ease: 'easeOut' }}
                data-testid="edit-highlight-flash"
                style={{
                  position: 'absolute', inset: 0, zIndex: 5,
                  background: `linear-gradient(135deg, ${design.accentColor}22, ${design.accentColor}08)`,
                  border: `2px solid ${design.accentColor}`,
                  borderRadius: 2,
                  pointerEvents: 'none',
                }}
              />
            )}
            {pulseKey > 0 && (
              <motion.div
                key={pulseKey}
                initial={{ opacity: 0.7 }}
                animate={{ opacity: 0 }}
                transition={{ duration: 1.2, ease: 'easeOut' }}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  width: '3px',
                  left: `${design.columns === 'one' ? 50 : design.leftColumnPct}%`,
                  background: 'linear-gradient(180deg, rgba(0,102,204,0.75), rgba(236,0,140,0.75))',
                  boxShadow: '0 0 18px rgba(0,102,204,0.5)',
                  pointerEvents: 'none',
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Floating desk controls */}
      <div className="flex justify-center pb-4">
        <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-white" style={{ boxShadow: '0 1px 2px rgba(16,24,40,0.04), 0 8px 24px -4px rgba(16,24,40,0.05)' }}>
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium text-[#0F172A] hover:bg-[#F1F3F5] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 size={11} /> Undo
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium text-[#0F172A] hover:bg-[#F1F3F5] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 size={11} /> Redo
          </button>
          <span className="w-px h-4 bg-[#F1F3F5]" />
          {(['fit', '100'] as const).map((z) => (
            <button
              key={z}
              onClick={() => (z === 'fit' ? setZoomPct(null) : setZoomPct(100))}
              className={`px-2.5 py-1.5 rounded-full text-[11px] font-medium transition-colors ${
                (z === 'fit' ? zoomPct === null : zoomPct === 100) ? 'bg-[#0F172A] text-white' : 'text-[#475569] hover:bg-[#F1F3F5]'
              }`}
            >
              {z === 'fit' ? 'Fit' : '100%'}
            </button>
          ))}
        </div>
      </div>

      {/* ATS check-by-check breakdown — same drawer as the template gallery */}
      <AtsBreakdownDrawer
        open={atsOpen}
        onClose={() => setAtsOpen(false)}
        profile={profile}
        design={d}
        pageCount={pageCount}
        onAutoFit={fill.status === 'overflow' ? () => { autoFit(); setAtsOpen(false); } : undefined}
        onSwitchToSingleColumn={
          d.columns !== 'one'
            ? () => {
                onDesignChange({ ...d, columns: 'one' });
                setAtsOpen(false);
                notify?.('Switched to single column — strict top-to-bottom reading order');
              }
            : undefined
        }
      />
    </div>
  );
}
