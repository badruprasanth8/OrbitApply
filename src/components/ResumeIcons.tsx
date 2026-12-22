import React from 'react';

export const RESUME_ICON_NAMES = [
  'user', 'mail', 'phone', 'mapPin', 'globe', 'linkedin', 'github', 'calendar',
  'briefcase', 'building', 'summary', 'experience', 'education', 'skills', 'projects',
  'certificates', 'languages', 'awards', 'publications', 'interests', 'references',
  'custom', 'sparkles', 'target',
] as const;

export type ResumeIconName = (typeof RESUME_ICON_NAMES)[number];

export type IconPrimitive = {
  tag: 'path' | 'circle' | 'rect' | 'line' | 'polyline';
  attrs: Record<string, string | number>;
};

export interface IconDef {
  label: string;
  viewBox: '0 0 24 24';
  outline: IconPrimitive[];
  filled: IconPrimitive[];
}

const p = (d: string, extra: Record<string, string | number> = {}): IconPrimitive => ({ tag: 'path', attrs: { d, ...extra } });
const c = (cx: number, cy: number, r: number, extra: Record<string, string | number> = {}): IconPrimitive => ({ tag: 'circle', attrs: { cx, cy, r, ...extra } });
const r = (x: number, y: number, width: number, height: number, rx = 0, extra: Record<string, string | number> = {}): IconPrimitive => ({ tag: 'rect', attrs: { x, y, width, height, rx, ...extra } });
const l = (x1: number, y1: number, x2: number, y2: number): IconPrimitive => ({ tag: 'line', attrs: { x1, y1, x2, y2 } });
const pl = (points: string, extra: Record<string, string | number> = {}): IconPrimitive => ({ tag: 'polyline', attrs: { points, ...extra } });

export const RESUME_ICON_REGISTRY: Record<ResumeIconName, IconDef> = {
  user: {
    label: 'User', viewBox: '0 0 24 24',
    outline: [c(12, 8, 4), p('M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5')],
    filled: [c(12, 8, 4), p('M12 14c-3.9 0-7 1.8-8.5 5.4.3.3 1 .6 1.7.6h13.6c.7 0 1.4-.3 1.7-.6C19 15.8 15.9 14 12 14z')],
  },
  mail: {
    label: 'Mail', viewBox: '0 0 24 24',
    outline: [r(3, 5, 18, 14, 2), p('M3.5 7l8.5 6 8.5-6')],
    filled: [p('M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm7 8.7L4.2 7.5l1-1.4L12 11.3l6.8-5.2 1 1.4L12 13.7z')],
  },
  phone: {
    label: 'Phone', viewBox: '0 0 24 24',
    outline: [p('M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z')],
    filled: [p('M5 3h4l2 5.2-2.4 1.6a13 13 0 0 0 5.6 5.6l1.6-2.4 5.2 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z')],
  },
  mapPin: {
    label: 'Location', viewBox: '0 0 24 24',
    outline: [p('M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11z'), c(12, 10, 2.5)],
    filled: [p('M12 22s-7.5-6-7.5-12a7.5 7.5 0 0 1 15 0c0 6-7.5 12-7.5 12zm0-9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z')],
  },
  globe: {
    label: 'Website', viewBox: '0 0 24 24',
    outline: [c(12, 12, 9), p('M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18')],
    filled: [p('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm7.9 9h-3a15.7 15.7 0 0 0-1.2-5.2A8.02 8.02 0 0 1 19.9 11zM12 4.1c.9 1.1 1.7 3.2 1.9 6.9h-3.8c.2-3.7 1-5.8 1.9-6.9zM8.3 5.8A15.7 15.7 0 0 0 7.1 11h-3a8.02 8.02 0 0 1 4.2-5.2zM4.1 13h3c.2 2.6.6 4.4 1.2 5.2A8.02 8.02 0 0 1 4.1 13zM12 19.9c-.9-1.1-1.7-3.2-1.9-6.9h3.8c-.2 3.7-1 5.8-1.9 6.9zm3.7-1.7c.6-.8 1-2.6 1.2-5.2h3a8.02 8.02 0 0 1-4.2 5.2z')],
  },
  linkedin: {
    label: 'LinkedIn', viewBox: '0 0 24 24',
    outline: [r(3, 3, 18, 18, 4), p('M8 10.5V17M8 7.5v.01M12 17v-4a2.5 2.5 0 0 1 5 0v4')],
    filled: [p('M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm1.2 5.4a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zM7 11h2.4v6H7V11zm4.4 0H13v.9c.5-.7 1.3-1.1 2.3-1.1 1.9 0 2.7 1.1 2.7 3.2v3h-2.4v-2.8c0-1-.4-1.6-1.2-1.6-.9 0-1.6.6-1.6 1.7V17h-2.4v-6z')],
  },
  github: {
    label: 'GitHub', viewBox: '0 0 24 24',
    outline: [p('M12 3a9 9 0 0 0-2.8 17.5c.4.1.6-.2.6-.4v-1.4c-2.5.5-3-1.1-3-1.1-.4-1-1-1.3-1-1.3-.8-.5.1-.5.1-.5.9.1 1.4.9 1.4.9.8 1.4 2.1 1 2.6.8.1-.6.3-1 .6-1.2-2-.2-4-1-4-4.4 0-1 .3-1.8.9-2.4-.1-.2-.4-1.1.1-2.4 0 0 .8-.2 2.5.9a8.7 8.7 0 0 1 4.6 0c1.7-1.1 2.5-.9 2.5-.9.5 1.3.2 2.2.1 2.4.6.6.9 1.4.9 2.4 0 3.4-2 4.2-4 4.4.3.3.6.8.6 1.7v2.2c0 .2.2.5.6.4A9 9 0 0 0 12 3z')],
    filled: [p('M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.6c-2.8.6-3.4-1.2-3.4-1.2-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.4 1.1 2.9.8.1-.7.4-1.1.7-1.4-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.2-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c2-1.3 2.8-1 2.8-1 .5 1.4.2 2.5.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9v2.4c0 .3.2.6.7.5A10 10 0 0 0 12 2z')],
  },
  calendar: {
    label: 'Calendar', viewBox: '0 0 24 24',
    outline: [r(3, 5, 18, 16, 2), l(3, 10, 21, 10), l(8, 3, 8, 6), l(16, 3, 16, 6)],
    filled: [p('M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm14 7H5v9h14v-9zM8 2h2v4H8V2zm8 0h2v4h-2V2z')],
  },
  briefcase: {
    label: 'Briefcase', viewBox: '0 0 24 24',
    outline: [r(3, 7, 18, 13, 2), p('M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12.5h18')],
    filled: [p('M11 3h2a2 2 0 0 1 2 2v2h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h4V5a2 2 0 0 1 2-2zm-2 6h6V5h-4v3h-2V5H9v4zm-5 3v2h16v-2h-1v1h-2v-1H7v1H5v-1H4z')],
  },
  building: {
    label: 'Building', viewBox: '0 0 24 24',
    outline: [r(5, 3, 14, 18, 1), l(9, 7, 11, 7), l(13, 7, 15, 7), l(9, 11, 11, 11), l(13, 11, 15, 11), l(9, 15, 11, 15), l(13, 15, 15, 15), p('M10 21v-3h4v3')],
    filled: [p('M5 3h14a1 1 0 0 1 1 1v17h-7v-4h-2v4H4V4a1 1 0 0 1 1-1zm4 4v2h2V7H9zm4 0v2h2V7h-2zm-4 4v2h2v-2H9zm4 0v2h2v-2h-2zm-4 4v2h2v-2H9zm4 0v2h2v-2h-2z')],
  },
  summary: {
    label: 'Summary', viewBox: '0 0 24 24',
    outline: [r(5, 3, 14, 18, 2), l(8, 8, 16, 8), l(8, 12, 16, 12), l(8, 16, 13, 16)],
    filled: [p('M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm1 4v2h8V7H8zm0 4v2h8v-2H8zm0 4v2h5v-2H8z')],
  },
  experience: {
    label: 'Experience', viewBox: '0 0 24 24',
    outline: [c(12, 12, 9), pl('12 7 12 12 15.5 14')],
    filled: [p('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 5h-2v6l5.2 3.1 1-1.7-4.2-2.4V7z')],
  },
  education: {
    label: 'Education', viewBox: '0 0 24 24',
    outline: [p('M12 4L2 9l10 5 10-5-10-5z'), p('M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5'), l(22, 9, 22, 14)],
    filled: [p('M12 3L1 9l11 6 11-6-11-6zm-7 9.2l7 3.8 7-3.8V16c0 2-3.1 4-7 4s-7-2-7-4v-3.8zM21 9h2v6h-2V9z')],
  },
  skills: {
    label: 'Skills', viewBox: '0 0 24 24',
    outline: [p('M14 7l-5.5 5.5L11 15l5.5-5.5M14 7l2-2 3 3-2 2M14 7l2.5 2.5'), p('M8.5 12.5L4 17l3 3 4.5-4.5')],
    filled: [p('M16 3l5 5-2.5 2.5-5-5L16 3zm-3.9 4.5l5 5L9 20.5l-3 .7.7-3 5.4-10.7zM3 21l1-3 2 2-3 1z')],
  },
  projects: {
    label: 'Projects', viewBox: '0 0 24 24',
    outline: [p('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z'), l(12, 11, 12, 16), l(9.5, 13.5, 14.5, 13.5)],
    filled: [p('M5 4h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm6 7v2H9v2h2v2h2v-2h2v-2h-2v-2h-2z')],
  },
  certificates: {
    label: 'Certificates', viewBox: '0 0 24 24',
    outline: [c(12, 9, 5), p('M8.5 13.5L7 21l5-2.5L17 21l-1.5-7.5'), pl('9.5 9 11.2 10.7 15 7')],
    filled: [p('M12 3a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm-1.7 8.8L8.5 10l1-1 .8.8 3.2-3.2 1 1-4.2 4.2zM8.3 13.9L6.5 22l5.5-2.7L17.5 22l-1.8-8.1a7.9 7.9 0 0 1-3.7.9c-1.3 0-2.6-.3-3.7-.9z')],
  },
  languages: {
    label: 'Languages', viewBox: '0 0 24 24',
    outline: [p('M4 5h9M8.5 3v2c0 4-2.5 7.5-5 9M6 8.5c1 2.5 3.5 5 6 6.5'), p('M13 21l4.5-9 4.5 9M14.8 17h5.4')],
    filled: [p('M4 4h10v2H9.8c-.6 2.8-2.1 5.3-4.2 7l-1.2-1.6c1.7-1.4 3-3.4 3.5-5.4H4V4zm1.6 4h2a7.9 7.9 0 0 0 5.2 5.5l-.8 1.9A9.8 9.8 0 0 1 5.6 8zM17.5 11l5 10h-2l-1-2h-5l-1 2h-2l5-10h1zm-2.3 6h3.6l-1.8-3.6L15.2 17z')],
  },
  awards: {
    label: 'Awards', viewBox: '0 0 24 24',
    outline: [c(12, 9, 6), p('M12 5l1.2 2.4 2.8.4-2 2 .5 2.6-2.5-1.3-2.5 1.3.5-2.6-2-2 2.8-.4L12 5z'), p('M8 14.5L6 21l6-3 6 3-2-6.5')],
    filled: [p('M12 2a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0 3l1.4 2.9 3.1.5-2.3 2.2.6 3.1-2.8-1.5-2.8 1.5.6-3.1-2.3-2.2 3.1-.5L12 5zM7.6 14.9L5.5 22l6.5-3.2L18.5 22l-2.1-7.1a8.9 8.9 0 0 1-4.4 1.1c-1.6 0-3.1-.4-4.4-1.1z')],
  },
  publications: {
    label: 'Publications', viewBox: '0 0 24 24',
    outline: [p('M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z'), p('M4 19a2 2 0 0 1 2-2h13v4H6a2 2 0 0 1-2-2z'), l(8, 7, 15, 7), l(8, 10.5, 15, 10.5)],
    filled: [p('M6 2h13a1 1 0 0 1 1 1v13H6a3 3 0 0 0-2 .8V4a2 2 0 0 1 2-2zm2 5v2h7V7H8zm0 3.5V12.5h7v-2H8zM6 18h14v4H6a2 2 0 0 1 0-4z')],
  },
  interests: {
    label: 'Interests', viewBox: '0 0 24 24',
    outline: [p('M12 20s-7.5-4.7-9.5-9C1 7.5 3 4 6.5 4c2 0 3.5 1 4.5 2.5C12 5 13.5 4 15.5 4 19 4 21 7.5 20.5 11c-2 4.3-8.5 9-8.5 9z')],
    filled: [p('M12 21s-8-5-10-9.5C.5 7 3 3.5 6.5 3.5c2.1 0 3.7 1.1 5.5 3 1.8-1.9 3.4-3 5.5-3C21 3.5 23.5 7 22 11.5c-2 4.5-10 9.5-10 9.5z')],
  },
  references: {
    label: 'References', viewBox: '0 0 24 24',
    outline: [c(9, 8, 3.5), p('M3.5 19c1-3 3-4.5 5.5-4.5s4.5 1.5 5.5 4.5'), c(17, 9, 2.5), p('M15.5 19c.7-2 2-3 3.5-3 1 0 1.9.4 2.6 1.1')],
    filled: [p('M9 3.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 10c-2.9 0-5.2 1.7-6.3 4.4.3.4.9.6 1.5.6h9.6c.6 0 1.2-.2 1.5-.6-1.1-2.7-3.4-4.4-6.3-4.4zM17 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm0 8c-1.2 0-2.3.5-3.1 1.3.6.9 1 1.9 1.2 2.7h5.4c.5 0 .9-.2 1.1-.5C20.8 15.7 19 14 17 14z')],
  },
  custom: {
    label: 'Custom', viewBox: '0 0 24 24',
    outline: [r(3, 3, 18, 18, 4), l(12, 8, 12, 16), l(8, 12, 16, 12)],
    filled: [p('M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm4 5v4H7v2h4v4h2v-4h4v-2h-4V7h-2z')],
  },
  sparkles: {
    label: 'AI Enhance', viewBox: '0 0 24 24',
    outline: [p('M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z'), p('M18.5 14.5l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6z')],
    filled: [p('M12 2l2.1 6.1L20 10l-5.9 1.9L12 18l-2.1-6.1L4 10l5.9-1.9L12 2zm7 12l1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3zM6 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2z')],
  },
  target: {
    label: 'Target', viewBox: '0 0 24 24',
    outline: [c(12, 12, 9), c(12, 12, 5), c(12, 12, 1.5)],
    filled: [p('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12zm0 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4z')],
  },
};

export function ResumeIcon({
  name,
  variant = 'outline',
  size = 16,
  color = 'currentColor',
  className = '',
}: {
  name: ResumeIconName;
  variant?: 'outline' | 'filled';
  size?: number;
  color?: string;
  className?: string;
}) {
  const def = RESUME_ICON_REGISTRY[name];
  if (!def) return null;
  const prims = variant === 'filled' ? def.filled : def.outline;
  const isFill = variant === 'filled';
  return (
    <svg
      viewBox={def.viewBox}
      width={size}
      height={size}
      className={className}
      fill={isFill ? color : 'none'}
      stroke={isFill ? 'none' : color}
      strokeWidth={isFill ? 0 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {prims.map((prim, i) =>
        React.createElement(prim.tag, { key: i, ...prim.attrs })
      )}
    </svg>
  );
}

/* ---------- registry validation ---------- */

const PATH_CMD_RE = /^[MmZzLlHhVvCcSsQqTtAa0-9.,\s+-]+$/;

function validatePrims(iconName: string, variant: string, prims: IconPrimitive[], errors: string[]) {
  if (!Array.isArray(prims) || prims.length === 0) {
    errors.push(`${iconName}.${variant}: empty primitive list`);
    return;
  }
  for (const [i, prim] of prims.entries()) {
    const where = `${iconName}.${variant}[${i}]`;
    if (!['path', 'circle', 'rect', 'line', 'polyline'].includes(prim.tag)) {
      errors.push(`${where}: invalid tag '${prim.tag}'`);
    }
    if (prim.tag === 'path') {
      const d = prim.attrs.d;
      if (typeof d !== 'string' || d.trim().length === 0) {
        errors.push(`${where}: empty path d`);
      } else if (!PATH_CMD_RE.test(d)) {
        errors.push(`${where}: invalid chars in path d`);
      }
    }
    if (prim.tag === 'circle') {
      if (!(Number(prim.attrs.r) > 0)) errors.push(`${where}: non-positive radius`);
    }
    if (prim.tag === 'rect') {
      if (!(Number(prim.attrs.width) > 0) || !(Number(prim.attrs.height) > 0)) {
        errors.push(`${where}: non-positive rect dimensions`);
      }
    }
  }
}

export function validateIconRegistry(): {
  valid: boolean;
  totalIcons: number;
  totalVariants: number;
  errors: string[];
} {
  const errors: string[] = [];
  const names = Object.keys(RESUME_ICON_REGISTRY) as ResumeIconName[];

  if (names.length !== 24) errors.push(`registry has ${names.length} icons, expected 24`);
  for (const name of RESUME_ICON_NAMES) {
    if (!RESUME_ICON_REGISTRY[name]) errors.push(`missing icon '${name}'`);
  }

  let totalVariants = 0;
  for (const name of names) {
    const def = RESUME_ICON_REGISTRY[name];
    if (def.viewBox !== '0 0 24 24') errors.push(`${name}: invalid viewBox '${def.viewBox}'`);
    validatePrims(name, 'outline', def.outline, errors);
    validatePrims(name, 'filled', def.filled, errors);
    totalVariants += 2;
  }

  return { valid: errors.length === 0, totalIcons: names.length, totalVariants, errors };
}
