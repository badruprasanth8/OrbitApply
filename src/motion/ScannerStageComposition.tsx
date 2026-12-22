import React from 'react';
import { AbsoluteFill, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { ScannerStage } from '../types';

export interface ScannerStageCompositionProps {
  stage: ScannerStage;
  resumeScore: number;
  atsScore: number;
  impactScore: number;
  keywordScore: number;
  structureScore: number;
  wasmMode: 'wasm' | 'js-fallback';
  wasmTimeUs: number;
  jobsFound: number;
  liveApiCount: number;
  avgMatch: number;
  appliedCount: number;
  activeJobTitle?: string;
  activeApplyStep?: number;
  readyToScan: boolean;
  approved: boolean;
  activeTemplateName?: string;
  pageFillPct?: number;
}

const mono: React.CSSProperties = { fontFamily: '"JetBrains Mono", monospace' };
const display: React.CSSProperties = { fontFamily: '"Space Grotesk", sans-serif' };

function useSpringIn(delay = 0) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config: { damping: 200 } });
}

const ScanlineGrid: React.FC = () => {
  const frame = useCurrentFrame();
  const x = (frame * 2.4) % 1200;
  return (
    <AbsoluteFill style={{ overflow: 'hidden', pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'linear-gradient(rgba(16,24,40,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(16,24,40,0.04) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          width: 180,
          left: x - 180,
          background: 'linear-gradient(90deg, transparent, rgba(0,102,204,0.07), transparent)',
        }}
      />
    </AbsoluteFill>
  );
};

const ScoreRing: React.FC<{ score: number; size: number; stroke: number; color: string; delay?: number }> = ({
  score, size, stroke, color, delay = 0,
}) => {
  const s = useSpringIn(delay);
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score)) / 100;
  return (
    <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
      <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(16,24,40,0.12)" strokeWidth={stroke} fill="none" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={color}
        strokeWidth={stroke}
        fill="none"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={circ * (1 - pct * s)}
      />
    </svg>
  );
};

const Bar: React.FC<{ label: string; value: number; color: string; delay: number }> = ({ label, value, color, delay }) => {
  const s = useSpringIn(delay);
  return (
    <div style={{ width: 200 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
        <span style={{ ...mono, fontSize: 10, color: '#5B6470', letterSpacing: 1.5 }}>{label}</span>
        <span style={{ ...mono, fontSize: 10, color }}>{Math.round(value * s)}</span>
      </div>
      <div style={{ height: 5, borderRadius: 3, background: 'rgba(148,163,184,0.12)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${value * s}%`, background: color, borderRadius: 3 }} />
      </div>
    </div>
  );
};

const KineticWord: React.FC<{ text: string; delay: number; size?: number; color?: string }> = ({ text, delay, size = 26, color = '#1F2937' }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ display: 'flex', gap: 1 }}>
      {text.split('').map((ch, i) => {
        const sp = spring({ frame: frame - delay - i * 1.1, fps, config: { damping: 14, stiffness: 200 } });
        return (
          <span
            key={i}
            style={{
              ...display,
              fontSize: size,
              fontWeight: 700,
              color,
              opacity: sp,
              transform: `translateY(${(1 - sp) * 18}px)`,
              display: 'inline-block',
              letterSpacing: 1,
            }}
          >
            {ch === ' ' ? ' ' : ch}
          </span>
        );
      })}
    </div>
  );
};

const WasmPill: React.FC<{ mode: 'wasm' | 'js-fallback'; timeUs: number }> = ({ mode, timeUs }) => {
  const s = useSpringIn(12);
  return (
    <div
      style={{
        ...mono,
        fontSize: 10,
        padding: '4px 10px',
        borderRadius: 99,
        border: `1px solid ${mode === 'wasm' ? 'rgba(52,211,153,0.5)' : 'rgba(251,191,36,0.5)'}`,
        color: mode === 'wasm' ? '#10B981' : '#D97706',
        background: 'rgba(250,248,245,0.9)',
        opacity: s,
        letterSpacing: 1,
      }}
    >
      {mode === 'wasm' ? 'WASM ACTIVE' : 'JS FALLBACK'} · {timeUs} μs
    </div>
  );
};

const ProfileScene: React.FC<ScannerStageCompositionProps> = (p) => {
  const s = useSpringIn(0);
  return (
    <AbsoluteFill style={{ padding: '18px 26px', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 28 }}>
      <ScanlineGrid />
      <div style={{ position: 'relative', width: 130, height: 130, opacity: s }}>
        <ScoreRing score={p.resumeScore} size={130} stroke={9} color="#0066CC" />
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ ...display, fontSize: 30, fontWeight: 700, color: '#1F2937' }}>{Math.round(p.resumeScore * s)}</span>
          <span style={{ ...mono, fontSize: 8, color: '#5B6470', letterSpacing: 2 }}>RESUME</span>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        <Bar label="ATS PARSE" value={p.atsScore} color="#0066CC" delay={6} />
        <Bar label="IMPACT" value={p.impactScore} color="#0066CC" delay={10} />
        <Bar label="KEYWORDS" value={p.keywordScore} color="#10B981" delay={14} />
        <Bar label="STRUCTURE" value={p.structureScore} color="#0066CC" delay={18} />
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
        <KineticWord
          text={p.approved ? 'PROFILE APPROVED — READY TO SCAN' : p.readyToScan ? 'IS THIS RESUME GOOD? READY FOR APPROVAL' : 'WAITING FOR PROFILE'}
          delay={4}
          size={22}
          color={p.approved || p.readyToScan ? '#10B981' : '#5B6470'}
        />
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <WasmPill mode={p.wasmMode} timeUs={p.wasmTimeUs} />
          {p.activeTemplateName && (
            <div
              style={{
                ...mono,
                fontSize: 10,
                letterSpacing: 1,
                padding: '5px 10px',
                borderRadius: 999,
                border: '1px solid rgba(167,139,250,0.4)',
                background: 'rgba(167,139,250,0.12)',
                color: '#8B5CF6',
                opacity: 1,
              }}
            >
              {p.activeTemplateName.toUpperCase()} · A4 FILL {Math.round(p.pageFillPct ?? 0)}%
            </div>
          )}
          <div style={{ ...mono, fontSize: 10, color: '#5B6470', letterSpacing: 1.5, opacity: useSpringIn(16) }}>
            STAGE 01 · PROFILE BUILDER
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const ScanningScene: React.FC<ScannerStageCompositionProps> = (p) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { durationInFrames } = useVideoConfig();
  const rot = (frame / durationInFrames) * 360;
  const s = useSpringIn(0);
  const sources = ['REMOTIVE', 'ARBEITNOW', 'JOBICY', 'LINKEDIN', 'DIRECT ATS'];
  return (
    <AbsoluteFill style={{ padding: '16px 26px', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 26 }}>
      <ScanlineGrid />
      <div style={{ position: 'relative', width: 150, height: 150, opacity: s }}>
        <svg width={150} height={150}>
          {[1, 0.72, 0.44].map((r, i) => (
            <circle key={i} cx={75} cy={75} r={r * 62} stroke="rgba(34,211,238,0.25)" strokeWidth={1} fill="none" />
          ))}
          <line x1={75} y1={13} x2={75} y2={137} stroke="rgba(148,163,184,0.12)" strokeWidth={1} />
          <line x1={13} y1={75} x2={137} y2={75} stroke="rgba(148,163,184,0.12)" strokeWidth={1} />
          <g transform={`rotate(${rot} 75 75)`}>
            <path d="M 75 75 L 75 13 A 62 62 0 0 1 119 31 Z" fill="rgba(34,211,238,0.22)" />
            <line x1={75} y1={75} x2={75} y2={13} stroke="#0066CC" strokeWidth={2} />
          </g>
          <circle cx={75} cy={75} r={4} fill="#0066CC" />
        </svg>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {sources.map((src, i) => {
          const sp = spring({ frame: frame - i * 5, fps, config: { damping: 200 } });
          const scanTick = Math.max(0, Math.min(1, (frame - i * 14) / 40));
          return (
            <div key={src} style={{ display: 'flex', alignItems: 'center', gap: 10, opacity: sp, transform: `translateX(${(1 - sp) * 20}px)` }}>
              <div style={{ width: 7, height: 7, borderRadius: 4, background: scanTick >= 1 ? '#10B981' : '#0066CC', opacity: 0.4 + scanTick * 0.6 }} />
              <span style={{ ...mono, fontSize: 10, color: scanTick >= 1 ? '#10B981' : '#5B6470', letterSpacing: 2, width: 110 }}>{src}</span>
              <div style={{ width: 120, height: 4, background: 'rgba(148,163,184,0.12)', borderRadius: 2, overflow: 'hidden' }}>
                <div style={{ width: `${scanTick * 100}%`, height: '100%', background: scanTick >= 1 ? '#10B981' : '#0066CC' }} />
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
        <KineticWord text="SCANNING LIVE MARKET" delay={2} size={22} color="#0066CC" />
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span style={{ ...display, fontSize: 44, fontWeight: 700, color: '#1F2937' }}>
            {Math.round(p.jobsFound * useSpringIn(10))}
          </span>
          <span style={{ ...mono, fontSize: 11, color: '#5B6470', letterSpacing: 2 }}>JOBS DISCOVERED</span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {Array.from({ length: 24 }).map((_, i) => {
            const on = ((frame * 2 + i * 7) % 48) < 24;
            return <div key={i} style={{ width: 8, height: 14, background: on ? 'rgba(34,211,238,0.7)' : 'rgba(16,24,40,0.12)', borderRadius: 1 }} />;
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const StatTile: React.FC<{ label: string; value: string; accent: string; delay: number }> = ({ label, value, accent, delay }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - delay, fps, config: { damping: 16, stiffness: 160 } });
  return (
    <div
      style={{
        flex: 1,
        padding: '12px 14px',
        borderRadius: 12,
        border: '1px solid rgba(16,24,40,0.12)',
        background: 'rgba(11,16,32,0.75)',
        opacity: s,
        transform: `translateY(${(1 - s) * 24}px) scale(${0.85 + s * 0.15})`,
      }}
    >
      <div style={{ ...mono, fontSize: 9, color: '#5B6470', letterSpacing: 2, marginBottom: 6 }}>{label}</div>
      <div style={{ ...display, fontSize: 30, fontWeight: 700, color: accent }}>{value}</div>
    </div>
  );
};

const ResultsScene: React.FC<ScannerStageCompositionProps> = (p) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const wave = Array.from({ length: 42 }).map((_, i) => {
    const h = 12 + Math.abs(Math.sin(i * 0.55 + (frame / durationInFrames) * Math.PI * 2 * 3)) * 30;
    return h;
  });
  return (
    <AbsoluteFill style={{ padding: '16px 26px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <ScanlineGrid />
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <KineticWord text="MARKET INTELLIGENCE" delay={0} size={20} color="#10B981" />
        <WasmPill mode={p.wasmMode} timeUs={p.wasmTimeUs} />
      </div>
      <div style={{ display: 'flex', gap: 12 }}>
        <StatTile label="JOBS SCANNED" value={String(p.jobsFound)} accent="#1F2937" delay={4} />
        <StatTile label="LIVE API FEED" value={String(p.liveApiCount)} accent="#0066CC" delay={8} />
        <StatTile label="AVG MATCH" value={`${Math.round(p.avgMatch)}%`} accent="#0066CC" delay={12} />
        <StatTile label="AUTO-APPLY READY" value={String(p.appliedCount >= 0 ? p.jobsFound : 0)} accent="#10B981" delay={16} />
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 46, marginTop: 2 }}>
        {wave.map((h, i) => (
          <div key={i} style={{ flex: 1, height: h, background: 'linear-gradient(180deg, rgba(52,211,153,0.7), rgba(34,211,238,0.25))', borderRadius: 2 }} />
        ))}
      </div>
    </AbsoluteFill>
  );
};

const PIPELINE_STEPS = ['WASM MATCH', 'TAILOR NOTE', 'PREPARE ATS', 'SUBMIT'];

const AutoApplyingScene: React.FC<ScannerStageCompositionProps> = (p) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const activeStep = p.activeApplyStep ?? 0;
  return (
    <AbsoluteFill style={{ padding: '16px 26px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <ScanlineGrid />
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <KineticWord text="AUTO-APPLY ENGINE LIVE" delay={0} size={20} color="#e879f9" />
        <div
          style={{
            ...mono,
            fontSize: 10,
            padding: '4px 10px',
            borderRadius: 99,
            border: '1px solid rgba(232,121,249,0.5)',
            color: '#e879f9',
            letterSpacing: 1,
            opacity: useSpringIn(8),
          }}
        >
          SUBMITTED {p.appliedCount}
        </div>
      </div>
      <div style={{ ...mono, fontSize: 12, color: '#5B6470', letterSpacing: 1, opacity: useSpringIn(6) }}>
        ▸ {p.activeJobTitle ?? 'preparing queue…'}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 0, marginTop: 8 }}>
        {PIPELINE_STEPS.map((step, i) => {
          const active = i === activeStep;
          const done = i < activeStep;
          const pulse = active ? 0.6 + 0.4 * Math.sin((frame / durationInFrames) * Math.PI * 2 * 4) : 1;
          return (
            <React.Fragment key={step}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, width: 130 }}>
                <div
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 10,
                    border: `2px solid ${done ? '#10B981' : active ? '#e879f9' : 'rgba(148,163,184,0.3)'}`,
                    background: done ? '#10B981' : active ? `rgba(232,121,249,${0.35 * pulse})` : 'transparent',
                    boxShadow: active ? '0 0 14px rgba(232,121,249,0.6)' : 'none',
                    transform: `scale(${active ? pulse : 1})`,
                  }}
                />
                <span style={{ ...mono, fontSize: 9, letterSpacing: 1.5, color: done ? '#10B981' : active ? '#e879f9' : '#5B6470' }}>
                  {step}
                </span>
              </div>
              {i < PIPELINE_STEPS.length - 1 && (
                <div style={{ flex: 1, height: 2, background: 'rgba(16,24,40,0.12)', position: 'relative', overflow: 'hidden', marginBottom: 24 }}>
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'linear-gradient(90deg, #10B981, #0066CC)',
                      transform: `scaleX(${interpolate(frame, [0, 60], [done ? 1 : active ? 0.5 : 0, done ? 1 : active ? 1 : 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })})`,
                      transformOrigin: 'left',
                    }}
                  />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
      <Sequence from={0} durationInFrames={360}>
        <div style={{ ...mono, fontSize: 9, color: '#475569', letterSpacing: 2 }}>
          STAGE 04 · SEQUENCED SUBMISSION · CONFIRMATION CODES STREAMING
        </div>
      </Sequence>
    </AbsoluteFill>
  );
};

export const ScannerStageComposition: React.FC<ScannerStageCompositionProps> = (props) => {
  return (
    <AbsoluteFill style={{ background: 'rgba(5,8,17,0.35)', borderRadius: 14, overflow: 'hidden' }}>
      {props.stage === 'profile' && <ProfileScene {...props} />}
      {props.stage === 'scanning' && <ScanningScene {...props} />}
      {props.stage === 'results' && <ResultsScene {...props} />}
      {props.stage === 'auto-applying' && <AutoApplyingScene {...props} />}
    </AbsoluteFill>
  );
};
