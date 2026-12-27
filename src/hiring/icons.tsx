import {
  Archive, ArrowLeftRight, Building2, CalendarDays, ChevronRight, CircleCheck, CircleHelp, CircleX, ClipboardList, Copy,
  Download, Eye, EyeOff, FileUp, Filter, FolderKanban, Grid3x3, Handshake, History, LayoutDashboard, Loader2, MapPin,
  Plus, Quote, RefreshCw, Search, Settings, ShieldAlert, ShieldCheck, Trash2, UserCheck, UserRound, Users, UsersRound,
} from 'lucide-react';

export const HIRING_ICONS = {
  candidateWorkspace: UserRound, employerWorkspace: Building2, switchWorkspace: ArrowLeftRight,
  home: LayoutDashboard, projects: FolderKanban, jds: ClipboardList, people: Users, matches: Grid3x3,
  vendors: Handshake, audit: ShieldCheck, settings: Settings,
  client: Building2, team: UsersRound, upload: FileUp, duplicate: Copy, injection: ShieldAlert,
  pass: CircleCheck, fail: CircleX, unknown: CircleHelp, evidence: Quote, owner: UserCheck,
  location: MapPin, availability: CalendarDays, search: Search, filter: Filter, add: Plus, archive: Archive,
  remove: Trash2, export: Download, hideNames: EyeOff, showNames: Eye, history: History, open: ChevronRight,
  busy: Loader2, rescore: RefreshCw,
} as const;

export type HiringIconName = keyof typeof HIRING_ICONS;

export function HiringIcon({ name, size = 16, className }: { name: HiringIconName; size?: number; className?: string }) {
  const Icon = HIRING_ICONS[name];
  return <Icon size={size} strokeWidth={1.9} className={className} aria-hidden="true" />;
}
