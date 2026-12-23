import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import { Pause, Play, ChevronDown, ChevronUp } from 'lucide-react';
import { ScannerStageComposition, type ScannerStageCompositionProps } from './ScannerStageComposition';
import { formatDuration } from '../lib/format';

const STAGE_LABEL: Record<string, string> = {
  profile: 'PROFILE BUILDER',
  scanning: 'LIVE MARKET SCAN',
  results: 'MARKET INTELLIGENCE',
  'auto-applying': 'AUTO-APPLY ENGINE',
};

function keyMetric(props: ScannerStageCompositionProps): string {
  switch (props.stage) {
    case 'profile':
      return `RESUME ${Math.round(props.resumeScore)}`;
    case 'scanning':
      return `${props.jobsFound} JOBS`;
    case 'results':
      return `AVG ${Math.round(props.avgMatch)}% · ${props.jobsFound} JOBS`;
    case 'auto-applying':
      return `SUBMITTED ${props.appliedCount}`;
    default:
      return '';
  }
}

export function MotionBanner(props: ScannerStageCompositionProps) {
  const playerRef = useRef<PlayerRef>(null);
  const [playing, setPlaying] = useState(true);
  const compactDefault = true;
  const [expanded, setExpanded] = useState(!compactDefault);
  const [userToggled, setUserToggled] = useState(false);

  // Adapt to stage changes unless the user has explicitly chosen a mode
  useEffect(() => {
    if (!userToggled) setExpanded(!compactDefault);
  }, [compactDefault, userToggled]);

  const toggle = () => {
    const p = playerRef.current;
    if (!p) return;
    if (playing) {
      p.pause();
    } else {
      p.play();
    }
    setPlaying(!playing);
  };

  if (!expanded) {
    // Compact telemetry ribbon — airy floating white pill
    const atsColor = props.atsScore >= 70 ? '#10B981' : '#0052CC';
    return (
      <div className="relative bg-white rounded-lg shadow-sm px-4 py-2.5 flex items-center gap-3.5 border border-[#E2E8F0]/60">
        <span className="flex gap-1 shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-red-400/70" />
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400/70" />
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/70" />
        </span>
        {/* ATS score mini ring */}
        <span className="flex items-center gap-1.5 shrink-0">
          <svg width={20} height={20} style={{ transform: 'rotate(-90deg)' }}>
            <circle cx={10} cy={10} r={8} stroke="rgba(16,24,40,0.10)" strokeWidth={2.5} fill="none" />
            <circle
              cx={10} cy={10} r={8}
              stroke={atsColor}
              strokeWidth={2.5}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={2 * Math.PI * 8}
              strokeDashoffset={2 * Math.PI * 8 * (1 - Math.max(0, Math.min(100, props.atsScore)) / 100)}
            />
          </svg>
          <span className="font-mono text-[11px] tabular-nums" style={{ color: atsColor }}>
            ATS {Math.round(props.atsScore)}
          </span>
        </span>
        <span className="w-px h-4 bg-[#E2E8F0] shrink-0" />
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-1.5 h-1.5 rounded-full bg-[#0052CC] animate-pulse-soft shrink-0" />
          <span className="font-mono text-[11px] tracking-[0.18em] text-[#0052CC] whitespace-nowrap">
            {STAGE_LABEL[props.stage] ?? props.stage.toUpperCase()}
          </span>
        </div>
        <span className="px-2 py-1 rounded-lg border border-[#E2E8F0] bg-[#F8F6F2] font-mono text-[11px] text-[#0F172A] tabular-nums whitespace-nowrap">
          {keyMetric(props)}
        </span>
        <span className="font-mono text-[11px] text-[#475569] tabular-nums whitespace-nowrap hidden md:inline">
          WASM {formatDuration(props.wasmTimeUs, 'us')}
        </span>
        {props.activeTemplateName && props.stage === 'profile' && (
          <span className="px-2 py-1 rounded-lg bg-[#0052CC]/10 border border-[#0052CC]/20 font-mono text-[11px] text-[#0052CC] tabular-nums whitespace-nowrap hidden lg:inline">
            {props.activeTemplateName} · Fill {Math.round(props.pageFillPct ?? 0)}%
          </span>
        )}
        {/* CSS equalizer pulse */}
        <span className="hidden sm:flex items-end gap-[3px] h-5 shrink-0" aria-hidden>
          {[0.5, 1, 0.7, 0.9, 0.6].map((d, i) => (
            <span
              key={i}
              className="w-[3px] rounded-sm bg-gradient-to-t from-[#0052CC]/30 to-[#0052CC]/70 animate-pulse-soft"
              style={{ height: `${d * 100}%`, animationDelay: `${i * 0.22}s`, animationDuration: '1.6s' }}
            />
          ))}
        </span>
        <div className="flex-1" />
        <button
          onClick={toggle}
          className="flex items-center gap-1.5 font-mono text-[11px] tracking-widest text-[#475569] hover:text-[#0052CC] transition-colors shrink-0"
        >
          {playing ? <Pause size={11} /> : <Play size={11} />}
        </button>
        <button
          onClick={() => { setExpanded(true); setUserToggled(true); }}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] text-[11px] text-[#0F172A] hover:bg-[#F1F3F5] transition-colors shrink-0"
        >
          <ChevronDown size={11} /> Expand Reel
        </button>
      </div>
    );
  }

  return (
    <div className="relative rounded-lg overflow-hidden border border-[#E2E8F0] bg-white backdrop-blur-xl">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#E2E8F0]">
        <div className="flex items-center gap-3">
          <span className="font-mono text-[11px] tracking-[0.2em] text-[#475569]">REMOTION 60FPS · WEBGL2 · WASM</span>
          <span className="flex gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-red-400/70" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#D97706]/70" />
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/70" />
          </span>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={toggle}
            className="flex items-center gap-1.5 font-mono text-[11px] tracking-widest text-[#475569] hover:text-[#0E7490] transition-colors"
          >
            {playing ? <Pause size={10} /> : <Play size={10} />}
            {playing ? 'PAUSE' : 'PLAY'}
          </button>
          <button
            onClick={() => { setExpanded(false); setUserToggled(true); }}
            className="flex items-center gap-1 font-mono text-[11px] tracking-widest text-[#475569] hover:text-[#0E7490] transition-colors"
          >
            <ChevronUp size={10} /> COMPACT
          </button>
        </div>
      </div>
      <div className="h-[188px]">
        <Player
          ref={playerRef}
          component={ScannerStageComposition as unknown as ComponentType<Record<string, unknown>>}
          inputProps={props as unknown as Record<string, unknown>}
          durationInFrames={360}
          fps={60}
          compositionWidth={960}
          compositionHeight={210}
          autoPlay
          loop
          style={{ width: '100%', height: '100%' }}
          acknowledgeRemotionLicense
        />
      </div>
    </div>
  );
}
