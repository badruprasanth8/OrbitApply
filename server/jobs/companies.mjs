// company-careers watchlist: large employers post on their own ATS, not on
// the remote-dev boards — senior and india-market inventory lives almost
// entirely here. every entry verified live before seeding. users self-hosting
// extend the list for their own targets; entries that go stale fail soft
// (the adapter treats any error as zero jobs from that company).
//
// ats shapes:
//   greenhouse: { board } — GET boards-api.greenhouse.io/v1/boards/{board}/jobs
//   workday:    { tenant, wdHost, site } — POST {tenant}.{wdHost}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs
// finding your own workday tenant: open the company's careers page, the
// hostname is {tenant}.{wdHost}.myworkdayjobs.com and the site is the first
// path segment.
export const COMPANY_WATCHLIST = [
  { company: 'GitLab', ats: 'greenhouse', board: 'gitlab' },
  { company: 'Canonical', ats: 'greenhouse', board: 'canonical' },
  { company: 'Stripe', ats: 'greenhouse', board: 'stripe' },
  { company: 'Databricks', ats: 'greenhouse', board: 'databricks' },
  { company: 'Figma', ats: 'greenhouse', board: 'figma' },
  { company: 'Mozilla', ats: 'greenhouse', board: 'mozilla' },
  { company: 'Airbnb', ats: 'greenhouse', board: 'airbnb' },
  { company: 'Genpact', ats: 'workday', tenant: 'genpact', wdHost: 'wd108', site: 'External_Careers' },
  { company: 'Mavenir', ats: 'workday', tenant: 'mavenir', wdHost: 'wd1', site: 'Mavenir_Careers' },
  // red hat: wd5 tenant, verified live dec-31 — 75 architect postings globally,
  // public apply urls under /en-US/jobs. india inventory is thin but present.
  { company: 'Red Hat', ats: 'workday', tenant: 'redhat', wdHost: 'wd5', site: 'jobs' },
  // tieto's smartrecruiters company identifier is 'Tieto2' — discovered from
  // the careers page my-applications link; bare 'tieto' answers 200-empty.
  { company: 'Tieto', ats: 'smartrecruiters', srCompany: 'Tieto2' },
];
