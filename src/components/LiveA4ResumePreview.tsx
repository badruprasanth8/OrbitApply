import { Fragment, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Printer, FileDown, Copy, Wand2, Undo2, Redo2, Loader2, Columns2 } from 'lucide-react';
import type { ResumeProfile, ResumeDesignConfig, ResumeSectionKey } from '../types';
import { RESUME_TEMPLATES, estimateA4PageFillPct, getAutoContrastInk, clampDesignConfig, computeAutoFitConfig, initialsFor, DEFAULT_RESUME_DESIGN } from '../lib/resumeDesign';
import { ResumeIcon, type ResumeIconName } from './ResumeIcons';

const SECTION_ICONS: Record<ResumeSectionKey, ResumeIconName> = {
  summary: 'summary',
  experience: 'experience',
  skills: 'skills',
  projects: 'projects',
  education: 'education',
  certificates: 'certificates',
  languages: 'languages',
  awards: 'awards',
};

const SECTION_TITLES: Record<ResumeSectionKey, string> = {
  summary: 'Summary',
  experience: 'Experience',
  skills: 'Skills',
  projects: 'Projects',
  education: 'Education',
  certificates: 'Certifications',
  languages: 'Languages',
  awards: 'Awards',
};

function pt(v: number): string {
  return `${v}pt`;
}

function fontStack(name: string, fallback: 'serif' | 'sans' | 'mono' = 'sans'): string {
  const fb = fallback === 'serif' ? 'Georgia, serif' : fallback === 'mono' ? 'monospace' : "'DM Sans', 'Segoe UI', sans-serif";
  return `'${name}', ${fb}`;
}

function hexAlpha(hex: string, alphaPct: number): string {
  const a = Math.round((alphaPct / 100) * 255).toString(16).padStart(2, '0');
  return `${hex}${a}`;
}

/** Flat editorial headshot — circular or rounded-square, with initials-monogram fallback (never a broken image). */
function Headshot({
  profile,
  shape,
  sizePx,
  accent,
  onAccent,
}: {
  profile: ResumeProfile;
  shape: 'circle' | 'rounded';
  sizePx: number;
  accent: string;
  onAccent: boolean;
}) {
  const radius = shape === 'circle' ? '50%' : '10%';
  const base: CSSProperties = {
    width: sizePx,
    height: sizePx,
    borderRadius: radius,
    overflow: 'hidden',
    flexShrink: 0,
  };
  if (profile.photoUrl) {
    return (
      <img
        src={profile.photoUrl}
        alt=""
        data-testid="resume-headshot"
        style={{ ...base, objectFit: 'cover', display: 'block', border: onAccent ? '2px solid rgba(255,255,255,0.85)' : '2px solid #F3F4F6' }}
      />
    );
  }
  const mono = initialsFor(profile.fullName);
  if (!mono) return null;
  return (
    <div
      data-testid="resume-headshot-monogram"
      style={{
        ...base,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: onAccent ? 'rgba(255,255,255,0.16)' : hexAlpha(accent, 10),
        border: onAccent ? '2px solid rgba(255,255,255,0.5)' : `2px solid ${hexAlpha(accent, 25)}`,
        color: onAccent ? '#FFFFFF' : accent,
        fontWeight: 700,
        fontSize: sizePx * 0.32,
        letterSpacing: '0.04em',
      }}
    >
      {mono}
    </div>
  );
}

export function A4PageDocument({ profile, design, spark }: { profile: ResumeProfile; design: ResumeDesignConfig; spark?: { hovered: string | null; onHover: (k: string | null) => void; onSpark: (k: string) => void; invScale: number } }) {
  const d = clampDesignConfig(design);
  const ink = getAutoContrastInk(d.accentColor);
  const photoLayout = d.photoLayout ?? 'none';
  const wantsPhoto = photoLayout !== 'none' && profile.showPhoto !== false;
  const nameSize = d.baseFontPt + d.nameOffsetPt;
  const headSize = d.baseFontPt + d.headingOffsetPt;
  const iconStyle = d.headingIconStyle;
  const hidden = new Set(d.hiddenSections ?? []);
  const fontFamily = fontStack(d.fontFamily, d.fontFamily === 'Georgia' || d.fontFamily === 'Source Serif 4' ? 'serif' : d.fontFamily === 'JetBrains Mono' ? 'mono' : 'sans');
  const headingFont = fontStack(d.headingFontFamily ?? 'DM Sans', ['Playfair Display', 'Source Serif 4', 'Georgia'].includes(d.headingFontFamily ?? '') ? 'serif' : 'sans');
  const accent = d.accentColor;
  const tint = hexAlpha(accent, 10);
  const smallPt = Math.max(8, d.baseFontPt - 0.5);

  const baseHeadStyle: CSSProperties = {
    fontFamily: headingFont,
    fontSize: pt(headSize),
    fontWeight: 700,
    letterSpacing: d.headingStyle === 'minimal' ? '0.14em' : '0.08em',
    textTransform: d.headingUppercase ? 'uppercase' : 'none',
    marginBottom: '4pt',
  };

  const sectionHeading = (key: ResumeSectionKey, title: string, onAccent = false) => {
    const color = onAccent ? ink : accent;
    const deco: CSSProperties = (() => {
      switch (d.headingStyle) {
        case 'left-bar':
          return { borderLeft: `3pt solid ${onAccent ? ink : accent}`, paddingLeft: '6pt' };
        case 'pill':
          return {
            background: onAccent ? hexAlpha('#FFFFFF', 14) : tint,
            borderRadius: '8pt',
            padding: '2pt 7pt',
            display: 'inline-flex',
          };
        case 'double-rule':
          return {
            borderTop: `0.5pt solid ${onAccent ? hexAlpha(ink, 40) : '#cbd5e1'}`,
            borderBottom: `0.5pt solid ${onAccent ? hexAlpha(ink, 40) : '#cbd5e1'}`,
            padding: '2.5pt 0',
          };
        case 'minimal':
          return {};
        case 'underline':
        default:
          return {
            borderBottom: `1pt solid ${onAccent ? (ink === '#FFFFFF' ? 'rgba(255,255,255,0.35)' : 'rgba(15,23,42,0.25)') : accent}`,
            paddingBottom: '2pt',
          };
      }
    })();
    return (
      <div style={{ ...baseHeadStyle, color, display: 'flex', alignItems: 'center', gap: '4pt', ...deco }}>
        {iconStyle !== 'none' && (
          <ResumeIcon name={SECTION_ICONS[key] ?? 'custom'} variant={iconStyle === 'filled' ? 'filled' : 'outline'} size={11} color={color} />
        )}
        {title}
      </div>
    );
  };

  const contactRow = (onAccent: boolean) => (
    <div style={{ fontSize: pt(Math.max(8, d.baseFontPt - 1)), color: onAccent ? ink : '#6B7280', opacity: onAccent ? 0.85 : 1, display: 'flex', flexWrap: 'wrap', gap: '3pt 8pt' }}>
      {[
        { icon: 'mail' as const, v: profile.email },
        { icon: 'phone' as const, v: profile.phone },
        { icon: 'mapPin' as const, v: profile.location },
        { icon: 'linkedin' as const, v: profile.linkedInUrl },
        { icon: 'github' as const, v: profile.githubUrl },
        { icon: 'globe' as const, v: profile.portfolioUrl },
      ]
        .filter((x) => x.v)
        .map((x, i) => (
          <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: '2.5pt' }}>
            {iconStyle !== 'none' && <ResumeIcon name={x.icon} variant={iconStyle === 'filled' ? 'filled' : 'outline'} size={9} color={onAccent ? ink : '#6B7280'} />}
            {x.v}
          </span>
        ))}
    </div>
  );

  const dateNode = (date: string) =>
    d.datePosition === 'below' ? null : (
      <span style={{ fontWeight: 400, color: '#6B7280', fontSize: pt(smallPt), float: 'right' }}>{date}</span>
    );
  const dateBelow = (date: string) =>
    d.datePosition === 'below' && date ? (
      <div style={{ color: '#6B7280', fontSize: pt(smallPt) }}>{date}</div>
    ) : null;

  const bulletLine = (h: string, i: number) => {
    if (d.bulletStyle === 'dash')
      return (
        <div key={i} style={{ marginBottom: '1.5pt', paddingLeft: '10pt', textIndent: '-10pt' }}>
          — {h}
        </div>
      );
    if (d.bulletStyle === 'timeline')
      return (
        <div key={i} style={{ marginBottom: '1.5pt', paddingLeft: '10pt', position: 'relative' }}>
          <span style={{ position: 'absolute', left: 0, top: '0.32em', width: '4pt', height: '4pt', borderRadius: '50%', background: accent }} />
          {h}
        </div>
      );
    return (
      <div key={i} style={{ marginBottom: '1.5pt', paddingLeft: '10pt', textIndent: '-10pt' }}>
        • {h}
      </div>
    );
  };

  const skillsBody = (onAccent = false) => {
    if (profile.skills.length === 0) return null;
    if (d.skillStyle === 'inline-dots')
      return <p style={{ margin: 0, color: onAccent ? ink : undefined }}>{profile.skills.join(' · ')}</p>;
    if (d.skillStyle === 'compact-list')
      return (
        <div style={{ columnCount: 2, columnGap: '12pt', color: onAccent ? ink : undefined }}>
          {profile.skills.map((s, si) => (
            <div key={s + si} style={{ marginBottom: '1pt', breakInside: 'avoid' }}>{s}</div>
          ))}
        </div>
      );
    if (d.skillStyle === 'outline-tags')
      return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3pt' }}>
          {profile.skills.map((s, si) => (
            <span
              key={s + si}
              style={{
                padding: '1pt 5pt',
                borderRadius: '8pt',
                border: `0.75pt solid ${onAccent ? ink : accent}`,
                color: onAccent ? ink : accent,
                fontSize: pt(smallPt),
              }}
            >
              {s}
            </span>
          ))}
        </div>
      );
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3pt' }}>
        {profile.skills.map((s) => (
          <span
            key={s}
            style={{
              padding: '1pt 5pt',
              borderRadius: '8pt',
              background: onAccent ? 'rgba(255,255,255,0.16)' : tint,
              color: onAccent ? ink : '#0F172A',
              fontSize: pt(smallPt),
            }}
          >
            {s}
          </span>
        ))}
      </div>
    );
  };

  const renderSectionBody = (key: ResumeSectionKey, onAccent = false): ReactNode => {
    if (hidden.has(key)) return null;
    if (key === 'summary') return profile.summary ? <p style={{ margin: 0 }}>{profile.summary}</p> : null;
    if (key === 'skills') return skillsBody(onAccent);
    if (key === 'experience') {
      if (profile.experience.length === 0) return null;
      const timelineWrap = d.bulletStyle === 'timeline' ? { borderLeft: `0.75pt solid ${hexAlpha(accent, 35)}`, paddingLeft: '6pt', marginLeft: '2pt' } : {};
      return (
        <div>
          {profile.experience.map((e, ei) => (
            <div key={(e.id ?? 'exp') + ei} style={{ marginBottom: '5pt', overflow: 'hidden' }}>
              <div style={{ fontWeight: 700 }}>
                {e.role || 'Role'}
                {e.company ? ` — ${e.company}` : ''} {dateNode(e.duration)}
              </div>
              {dateBelow(e.duration)}
              <div style={{ marginTop: '2pt', ...timelineWrap }}>{e.highlights.filter(Boolean).map(bulletLine)}</div>
            </div>
          ))}
        </div>
      );
    }
    if (key === 'education') return profile.education ? <p style={{ margin: 0 }}>{profile.education}</p> : null;
    const extra = (profile.extraSections ?? []).filter((sec) => sec.key === key);
    if (extra.length > 0) {
      return (
        <div>
          {extra.flatMap((sec) =>
            sec.items.map((item, ii) => (
              <div key={(item.id ?? 'item') + ii} style={{ marginBottom: '4pt', overflow: 'hidden' }}>
                <div style={{ fontWeight: 700 }}>
                  {item.heading}
                  {item.subheading ? ` — ${item.subheading}` : ''} {dateNode(item.date)}
                </div>
                {dateBelow(item.date)}
                {item.description && <div>{item.description}</div>}
              </div>
            ))
          )}
        </div>
      );
    }
    return null;
  };

  const renderSection = (key: ResumeSectionKey, onAccent = false): ReactNode => {
    const body = renderSectionBody(key, onAccent);
    if (!body) return null;
    if (!spark) {
      return (
        <div key={key} style={{ marginBottom: '7pt' }}>
          {sectionHeading(key, SECTION_TITLES[key], onAccent)}
          {body}
        </div>
      );
    }
    const hovered = spark.hovered === key;
    return (
      <div
        key={key}
        data-section={key}
        onMouseEnter={() => spark.onHover(key)}
        onMouseLeave={() => spark.onHover(null)}
        style={{ marginBottom: '7pt', position: 'relative' }}
      >
        {sectionHeading(key, SECTION_TITLES[key], onAccent)}
        {body}
        {hovered && (
          <button
            data-testid={`spark-${key}`}
            onClick={(e) => {
              e.stopPropagation();
              spark.onSpark(key);
            }}
            style={{
              position: 'absolute',
              top: 0,
              right: 0,
              transform: `scale(${spark.invScale})`,
              transformOrigin: 'top right',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 10px',
              borderRadius: '999px',
              border: 'none',
              background: '#0052CC',
              color: '#FFFFFF',
              fontSize: '11px',
              fontWeight: 600,
              fontFamily: 'DM Sans, sans-serif',
              cursor: 'pointer',
              boxShadow: '0 4px 14px -2px rgba(0,82,204,0.45)',
              zIndex: 30,
              whiteSpace: 'nowrap',
            }}
          >
            ⚡ Ask Orbit AI
          </button>
        )}
      </div>
    );
  };

  const headerBlockFor = (onAccentBg: boolean) => (
    <div>
      <div style={{ fontFamily: headingFont, fontSize: pt(nameSize), fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.1, color: onAccentBg ? ink : '#111827' }}>
        {profile.fullName || 'Your Name'}
      </div>
      <div style={{ fontWeight: 500, fontSize: pt(Math.max(8.5, d.baseFontPt + 1.5)), color: onAccentBg ? ink : '#4B5563', opacity: onAccentBg ? 0.85 : 1, marginTop: '1pt' }}>{profile.headline}</div>
    </div>
  );

  /** Header row with optional flush-right rounded-square headshot (72px) — no residual whitespace when hidden. */
  const headerWithPhoto = (onAccentBg: boolean) => {
    const block = headerBlockFor(onAccentBg);
    if (!wantsPhoto || photoLayout !== 'header-right') return block;
    return (
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14pt' }}>
        <div style={{ flex: 1, minWidth: 0 }}>{block}</div>
        <Headshot profile={profile} shape="rounded" sizePx={72} accent={accent} onAccent={onAccentBg} />
      </div>
    );
  };

  const sidebarKeys: ResumeSectionKey[] = ['skills', 'languages', 'certificates'];
  const mainFilter = (k: ResumeSectionKey) => !sidebarKeys.includes(k) && !hidden.has(k);
  const order = Array.from(new Set(d.sectionOrder.length > 0 ? d.sectionOrder : (['summary', 'experience', 'skills', 'education'] as ResumeSectionKey[]))).filter((k) => !hidden.has(k));

  // Sidebar tint vs solid banner per colorMode
  const sidebarBg = d.colorMode === 'soft-tint' ? tint : d.colorMode === 'accent' ? '#FFFFFF' : accent;
  const sidebarOnAccent = d.colorMode === 'banner';
  const sidebarInk = sidebarOnAccent ? ink : '#0F172A';
  const sidebarBorder = d.colorMode !== 'banner' ? `border-right: 0.75pt solid ${hexAlpha(accent, 30)};` : '';
  const sidebarExtra: CSSProperties = d.colorMode !== 'banner' ? { borderRight: `0.75pt solid ${hexAlpha(accent, 30)}` } : {};
  void sidebarBorder;

  // Two-column sidebar layout (atlantic / emerald / terracotta / swiss / silicon)
  if (d.columns === 'two' && d.headerPosition === 'left') {
    const sidebar = (
      <div
        style={{
          width: `${d.leftColumnPct}%`,
          background: sidebarBg,
          color: sidebarInk,
          padding: '24pt 14pt',
          display: 'flex',
          flexDirection: 'column',
          gap: '8pt',
          ...sidebarExtra,
        }}
      >
        {wantsPhoto && photoLayout === 'sidebar-circle' && (
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '2pt' }}>
            <Headshot profile={profile} shape="circle" sizePx={76} accent={accent} onAccent={sidebarOnAccent} />
          </div>
        )}
        <div>
          <div style={{ fontFamily: headingFont, fontSize: pt(nameSize * 0.8), fontWeight: 700, lineHeight: 1.15 }}>{profile.fullName || 'Your Name'}</div>
          <div style={{ opacity: 0.85, fontWeight: 600, marginTop: '2pt' }}>{profile.headline}</div>
        </div>
        <div>
          <div style={{ ...baseHeadStyle, color: sidebarInk, borderBottom: `1pt solid ${sidebarOnAccent ? (ink === '#FFFFFF' ? 'rgba(255,255,255,0.35)' : 'rgba(15,23,42,0.3)') : hexAlpha(accent, 30)}`, paddingBottom: '2pt', display: 'flex', alignItems: 'center', gap: '4pt' }}>
            {iconStyle !== 'none' && <ResumeIcon name="user" variant={iconStyle === 'filled' ? 'filled' : 'outline'} size={11} color={sidebarInk} />}
            Contact
          </div>
          {contactRow(sidebarOnAccent)}
        </div>
        {renderSection('skills', sidebarOnAccent)}
        {renderSection('languages', sidebarOnAccent)}
        {renderSection('certificates', sidebarOnAccent)}
      </div>
    );
    const main = <div style={{ flex: 1, padding: '24pt 18pt' }}>{order.filter(mainFilter).map((k, ki) => <Fragment key={k + ki}>{renderSection(k)}</Fragment>)}</div>;
    return (
      <div style={{ display: 'flex', flexDirection: d.sidebarSide === 'right' ? 'row-reverse' : 'row', minHeight: '1123px', fontFamily, color: '#0F172A' }}>
        {sidebar}
        {main}
      </div>
    );
  }

  // Two-column top-header (tech-mono, coral-horizon)
  if (d.columns === 'two' && d.headerPosition === 'top') {
    const leftCol = (
      <div style={{ width: `${d.leftColumnPct}%` }}>
        {renderSection('skills')}
        {renderSection('certificates')}
        {renderSection('languages')}
        {renderSection('awards')}
      </div>
    );
    const rightCol = <div style={{ flex: 1 }}>{order.filter((k) => !['skills', 'certificates', 'languages', 'awards'].includes(k)).map((k, ki) => <Fragment key={k + ki}>{renderSection(k)}</Fragment>)}</div>;
    return (
      <div style={{ padding: `${d.marginYMm * 2.83}pt ${d.marginXMm * 2.83}pt`, fontFamily }}>
        <div style={{ borderBottom: `1px solid ${accent}`, paddingBottom: '6pt', marginBottom: '8pt' }}>
          {headerWithPhoto(false)}
          <div style={{ marginTop: '3pt' }}>{contactRow(false)}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: d.sidebarSide === 'right' ? 'row-reverse' : 'row', gap: '12pt' }}>
          {leftCol}
          {rightCol}
        </div>
      </div>
    );
  }

  // Editorial mix: band/tint/accent top header + two-col body
  if (d.columns === 'mix') {
    const band =
      d.colorMode === 'banner' ? (
        <div style={{ background: accent, color: ink, padding: '18pt 22pt' }}>
          {headerWithPhoto(true)}
          <div style={{ marginTop: '4pt' }}>{contactRow(true)}</div>
        </div>
      ) : d.colorMode === 'soft-tint' ? (
        <div style={{ background: tint, borderBottom: `1.5pt solid ${accent}`, color: '#0F172A', padding: '18pt 22pt' }}>
          {headerWithPhoto(false)}
          <div style={{ marginTop: '4pt' }}>{contactRow(false)}</div>
        </div>
      ) : (
        <div style={{ borderBottom: `1px solid ${accent}`, padding: '18pt 22pt 10pt' }}>
          {headerWithPhoto(false)}
          <div style={{ marginTop: '4pt' }}>{contactRow(false)}</div>
        </div>
      );
    const leftCol = (
      <div style={{ width: `${d.leftColumnPct}%` }}>
        {renderSection('skills')}
        {renderSection('certificates')}
        {renderSection('languages')}
      </div>
    );
    const rightCol = <div style={{ flex: 1 }}>{order.filter((k) => !['skills', 'certificates', 'languages'].includes(k)).map((k, ki) => <Fragment key={k + ki}>{renderSection(k)}</Fragment>)}</div>;
    return (
      <div style={{ fontFamily, color: '#0F172A' }}>
        {band}
        <div style={{ display: 'flex', flexDirection: d.sidebarSide === 'right' ? 'row-reverse' : 'row', gap: '12pt', padding: '12pt 22pt' }}>
          {leftCol}
          {rightCol}
        </div>
      </div>
    );
  }

  // Single column classic
  return (
    <div style={{ padding: `${d.marginYMm * 2.83}pt ${d.marginXMm * 2.83}pt`, fontFamily }}>
      <div style={{ borderBottom: `1px solid ${accent}`, paddingBottom: '5pt', marginBottom: '8pt' }}>
        {headerWithPhoto(false)}
        <div style={{ marginTop: '3pt' }}>{contactRow(false)}</div>
      </div>
      {order.map((k, ki) => <Fragment key={k + ki}>{renderSection(k)}</Fragment>)}
    </div>
  );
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

  // edit confirmation: Orbit AI dispatches orbit-edit-applied whenever the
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

  /* ---- single source of truth: the preview renders the SAME compiled
     .hbs A4 document that direct-print and the downloaded PDF use. Zero drift
     by construction — there is one renderer, not three. ---- */
  const [compiledHtml, setCompiledHtml] = useState<string | null>(null);
  const [beforeHtml, setBeforeHtml] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const beforeIframeRef = useRef<HTMLIFrameElement>(null);
  const [compareSplit, setCompareSplit] = useState(50);
  const [flashKey, setFlashKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const compile = (prof: ResumeProfile, dsgn: ResumeDesignConfig) =>
        fetch('/api/export/preview-html', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profile: prof, design: dsgn }),
        }).then((r) => r.json()).then((d) => (d?.ok ? d.html : null)).catch(() => null);
      void compile(profile, design).then((html) => { if (!cancelled && html) setCompiledHtml(html); });
    }, 350);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [profile, design]);

  useEffect(() => {
    if (!compareOn || !compareBefore) return;
    let cancelled = false;
    void fetch('/api/export/preview-html', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: compareBefore, design: clampDesignConfig(compareBefore.design ?? DEFAULT_RESUME_DESIGN) }),
    }).then((r) => r.json()).then((d) => { if (!cancelled && d?.ok) setBeforeHtml(d.html); }).catch(() => {});
    return () => { cancelled = true; };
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
      const res = await fetch(`/api/export/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile, design: d }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        notify?.(`Export failed — ${err?.error ?? `HTTP ${res.status}`}`);
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = disposition.match(/filename="([^"]+)"/);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = match?.[1] ?? `resume.${kind}`;
      a.click();
      URL.revokeObjectURL(a.href);
      notify?.(kind === 'pdf' ? 'PDF downloaded — 100% selectable text' : 'Editable Word document downloaded — open in Word or Google Docs');
    } catch {
      notify?.('Export failed — is the OrbitApply server running?');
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
      ...profile.experience.map(
        (e) => `${e.role}${e.company ? ` — ${e.company}` : ''} (${e.duration})\n${e.highlights.filter(Boolean).map((h) => `• ${h}`).join('\n')}`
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
          <span className="font-mono text-[11px] tracking-widest text-[#475569] tabular-nums whitespace-nowrap">
            A4 · 794×1123 · Zoom
          </span>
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
              {scanCtaState === 'scanning' ? 'Scanning…' : scanCtaState === 'results' ? 'View Market Results â†’' : 'Looks Good â†’ Scan Market'}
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
    </div>
  );
}
