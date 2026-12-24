import type { AccountItem, AutoApplyConfig, ResumeProfile } from '../types';

export const DEFAULT_ACCOUNTS: AccountItem[] = [
  {
    id: 'acct-google-1',
    provider: 'google',
    label: 'Google / Gmail',
    email: '',
    url: 'https://mail.google.com',
    status: 'needs_auth',
    accentColor: '#EA4335',
    partition: 'persist:orbit_google_1',
    unreadCount: 0,
  },
  {
    id: 'acct-hotmail-1',
    provider: 'hotmail',
    label: 'Hotmail / Outlook',
    email: '',
    url: 'https://outlook.live.com/mail/',
    status: 'needs_auth',
    accentColor: '#0078D4',
    partition: 'persist:orbit_hotmail_1',
    unreadCount: 0,
  },
  {
    id: 'acct-email-1',
    provider: 'email',
    label: 'Work Email',
    email: '',
    url: 'https://webmail.example.com',
    status: 'needs_auth',
    accentColor: '#10B981',
    partition: 'persist:orbit_email_1',
    unreadCount: 0,
    imapHost: 'imap.example.com',
  },
  {
    id: 'acct-linkedin-1',
    provider: 'linkedin',
    label: 'LinkedIn Primary',
    email: '',
    url: 'https://www.linkedin.com/jobs/',
    status: 'needs_auth',
    accentColor: '#0A66C2',
    partition: 'persist:orbit_linkedin_1',
    unreadCount: 0,
  },
];

export const EMPTY_PROFILE: ResumeProfile = {
  fullName: '',
  headline: '',
  email: '',
  phone: '',
  location: '',
  linkedInUrl: '',
  portfolioUrl: '',
  targetRoles: [],
  preferredLocations: [],
  workMode: 'any',
  minSalary: 0,
  yearsExperience: 0,
  summary: '',
  skills: [],
  experience: [],
  education: '',
  approved: false,
};

export const DEMO_PROFILE: ResumeProfile = {
  fullName: 'Maya Chen',
  headline: 'Senior Full-Stack & Cloud AI Engineer',
  email: 'maya.chen@example.com',
  phone: '+1 (415) 555-0142',
  location: 'San Francisco, CA',
  linkedInUrl: 'https://www.linkedin.com/in/mayachen',
  portfolioUrl: 'https://mayachen.dev',
  targetRoles: ['Senior Software Engineer', 'Full-Stack Engineer', 'Cloud AI Engineer'],
  preferredLocations: ['Remote', 'San Francisco', 'New York'],
  workMode: 'remote',
  minSalary: 145000,
  yearsExperience: 9,
  summary:
    'Senior full-stack engineer with 9 years of experience designing and shipping cloud-native, AI-powered ' +
    'products at scale. Deep expertise across TypeScript, React, Node.js, Python, and AWS, with a track record ' +
    'of leading teams, cutting infrastructure costs, and scaling systems to millions of users. Passionate about ' +
    'high-performance interfaces — WebGL, WebAssembly, and real-time data visualization.',
  skills: [
    'typescript', 'react', 'node.js', 'aws', 'docker', 'python', 'webassembly', 'webgl',
    'tailwind', 'graphql', 'postgresql', 'kubernetes', 'redis', 'ci/cd',
  ],
  experience: [
    {
      id: 'exp-1',
      role: 'Senior Full-Stack Engineer',
      company: 'Nova Analytics',
      duration: '2021 — Present',
      highlights: [
        'Led migration of monolith to event-driven microservices on AWS, reducing p95 latency by 42% across 18 services',
        'Built real-time ML inference pipeline in Python and Node.js serving 12M predictions/day at $0.0004 per request',
        'Scaled React + WebGL analytics dashboard to 2.3M monthly users, improving Core Web Vitals pass rate to 96%',
        'Mentored 6 engineers; instituted design-review practice that cut production incidents 35%',
      ],
    },
    {
      id: 'exp-2',
      role: 'Software Engineer',
      company: 'Brightline Systems',
      duration: '2017 — 2021',
      highlights: [
        'Shipped GraphQL federation layer adopted by 9 product teams, reducing data over-fetching by 60%',
        'Automated CI/CD pipeline with Docker and Kubernetes, increasing deploy frequency 4x and saving $180k annually',
        'Designed PostgreSQL partitioning strategy that cut query times 70% on 800M-row telemetry tables',
      ],
    },
    {
      id: 'exp-3',
      role: 'Junior Developer',
      company: 'Freelance',
      duration: '2015 — 2017',
      highlights: [
        'Delivered 14 client web applications end-to-end with 100% on-time completion',
        'Grew one client\u2019s e-commerce conversion 22% through performance optimization',
      ],
    },
  ],
  education: 'B.S. Computer Science, University of Washington',
  approved: false,
};

export const DEFAULT_AUTO_APPLY_CONFIG: AutoApplyConfig = {
  minMatchScore: 68,
  maxApplications: 10,
  remoteOnly: false,
  autoTailorNote: true,
  accountId: 'acct-linkedin-1',
  executionMode: 'smart-auto',
  delayMs: 900,
  parallelJobs: 4,
  emailOtpGuard: true,
};

export const SKILL_SUGGESTIONS = [
  'typescript', 'react', 'node.js', 'python', 'aws', 'docker', 'kubernetes', 'graphql',
  'postgresql', 'mongodb', 'redis', 'go', 'rust', 'java', 'machine learning', 'ci/cd',
  'tailwind', 'webassembly', 'webgl', 'terraform', 'next.js', 'fastapi', 'devops', 'agile',
];

export const PROFILE_TAB_COLORS = ['#22d3ee', '#a78bfa', '#34d399', '#f472b6', '#fbbf24', '#60a5fa', '#f87171'];

function makePreset(id: string, tabName: string, color: string, patch: Partial<import('../types').ResumeProfile>): import('../types').NamedProfile {
  return {
    id,
    tabName,
    color,
    profile: { ...EMPTY_PROFILE, ...patch },
  };
}

export function buildPresetProfiles(): import('../types').NamedProfile[] {
  return [
    makePreset('np-starter', 'Starter Empty Profile', '#64748b', {}),
    makePreset('np-fullstack', 'Full-Stack & Cloud AI', '#22d3ee', { ...DEMO_PROFILE }),
    makePreset('np-frontend', 'Frontend Motion Architect', '#a78bfa', {
      fullName: 'Maya Chen',
      headline: 'Senior Frontend Engineer — Motion & WebGL',
      email: 'maya.chen@example.com',
      phone: '+1 (415) 555-0142',
      location: 'San Francisco, CA',
      linkedInUrl: 'https://www.linkedin.com/in/mayachen',
      portfolioUrl: 'https://mayachen.dev',
      targetRoles: ['Senior Frontend Engineer', 'Frontend Engineer', 'Creative Technologist'],
      preferredLocations: ['Remote'],
      workMode: 'remote',
      minSalary: 150000,
      yearsExperience: 8,
      summary:
        'Senior frontend engineer specializing in high-performance motion interfaces — WebGL shaders, ' +
        'WebAssembly, and 60fps interaction design. Led frontend architecture for analytics products ' +
        'serving millions of users, improving Core Web Vitals pass rates by 40%.',
      skills: ['typescript', 'react', 'webgl', 'webassembly', 'three.js', 'tailwind', 'css', 'next.js', 'redux', 'vite'],
      experience: [
        {
          id: 'exp-fe-1',
          role: 'Senior Frontend Engineer',
          company: 'Nova Analytics',
          duration: '2020 — Present',
          highlights: [
            'Architected WebGL data-viz engine rendering 1M+ points at 60fps, adopted by 4 product teams',
            'Reduced bundle size 58% via code-splitting and Rust-based build tooling, cutting LCP to 1.2s',
            'Built motion design system with 40+ spring-physics components, lifting engagement 23%',
          ],
        },
      ],
      education: 'B.S. Computer Science, University of Washington',
    }),
    makePreset('np-backend', 'Staff Backend & Systems', '#34d399', {
      fullName: 'Maya Chen',
      headline: 'Staff Backend Engineer — Distributed Systems',
      email: 'maya.chen@example.com',
      phone: '+1 (415) 555-0142',
      location: 'San Francisco, CA',
      linkedInUrl: 'https://www.linkedin.com/in/mayachen',
      portfolioUrl: '',
      targetRoles: ['Staff Software Engineer', 'Backend Engineer', 'Platform Engineer'],
      preferredLocations: ['Remote', 'New York'],
      workMode: 'remote',
      minSalary: 175000,
      yearsExperience: 10,
      summary:
        'Staff backend engineer with 10 years building distributed systems at scale. Deep expertise in ' +
        'event-driven architecture, PostgreSQL internals, and cloud cost optimization. Reduced infrastructure ' +
        'spend $1.2M annually while scaling throughput 8x.',
      skills: ['go', 'python', 'postgresql', 'kubernetes', 'aws', 'kafka', 'redis', 'terraform', 'rust', 'microservices'],
      experience: [
        {
          id: 'exp-be-1',
          role: 'Staff Backend Engineer',
          company: 'Brightline Systems',
          duration: '2019 — Present',
          highlights: [
            'Designed event-driven pipeline processing 40M events/day with 99.99% delivery guarantee',
            'Cut PostgreSQL p99 query latency 76% through partitioning and index redesign on 2B-row tables',
            'Led multi-region failover architecture achieving 45s RTO across 3 AWS regions',
          ],
        },
      ],
      education: 'B.S. Computer Science, University of Washington',
    }),
  ];
}
