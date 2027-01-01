// company-careers watchlist: large employers post on their own ATS, not on
// the remote-dev boards — senior and india-market inventory lives almost
// entirely here. every entry verified live before seeding. users self-hosting
// extend the list for their own targets; entries that go stale fail soft
// (the adapter treats any error as zero jobs from that company).
//
// ats shapes:
//   greenhouse:      { board } — GET boards-api.greenhouse.io/v1/boards/{board}/jobs
//   workday:         { tenant, wdHost, site } — POST {tenant}.{wdHost}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs
//   smartrecruiters: { srCompany } — GET api.smartrecruiters.com/v1/companies/{srCompany}/postings
//   lever:           { leverSlug } — GET api.lever.co/v0/postings/{leverSlug}?mode=json
//   phenom:          { phHost } — POST {phHost}/widgets (phenompeople platform:
//                    the dominant GCC/defence ATS — verified dec-31: thales 3400+,
//                    rtx 3200+, lowe's 3400+ total openings)
// finding your own workday tenant: open the company's careers page, the
// hostname is {tenant}.{wdHost}.myworkdayjobs.com and the site is the first
// path segment.
//
// segmentation metadata:
//   tier:    1 = global giant, 2 = major, 3 = strong mid, 4 = emerging, 5 = niche
//   domains: which market segments the employer belongs to — gcc (global
//            capability center), services, defence, automobile, product,
//            unicorn, startup, banking/fintech. a user scanning 'defence'
//            targets exactly the employers whose inventory is defence work.
//   site:    the company's public web domain — the client renders the
//            employer's favicon beside scan rows.
export const COMPANY_WATCHLIST = [
  // --- product / platform companies (mostly remote-first inventory) ---
  { company: 'GitLab', ats: 'greenhouse', board: 'gitlab', tier: 2, domains: ['product'], siteDomain: 'gitlab.com' },
  { company: 'Canonical', ats: 'greenhouse', board: 'canonical', tier: 2, domains: ['product'], siteDomain: 'canonical.com' },
  { company: 'Stripe', ats: 'greenhouse', board: 'stripe', tier: 1, domains: ['product', 'fintech'], siteDomain: 'stripe.com' },
  { company: 'Databricks', ats: 'greenhouse', board: 'databricks', tier: 1, domains: ['product'], siteDomain: 'databricks.com' },
  { company: 'Figma', ats: 'greenhouse', board: 'figma', tier: 2, domains: ['product'], siteDomain: 'figma.com' },
  { company: 'Mozilla', ats: 'greenhouse', board: 'mozilla', tier: 2, domains: ['product'], siteDomain: 'mozilla.org' },
  { company: 'Airbnb', ats: 'greenhouse', board: 'airbnb', tier: 1, domains: ['product'], siteDomain: 'airbnb.com' },
  // verified live dec-31 — keyless greenhouse boards, full counts observed:
  { company: 'Anthropic', ats: 'greenhouse', board: 'anthropic', tier: 1, domains: ['product', 'startup'], siteDomain: 'anthropic.com' },
  { company: 'Cloudflare', ats: 'greenhouse', board: 'cloudflare', tier: 1, domains: ['product'], siteDomain: 'cloudflare.com' },
  { company: 'MongoDB', ats: 'greenhouse', board: 'mongodb', tier: 1, domains: ['product'], siteDomain: 'mongodb.com' },
  { company: 'Datadog', ats: 'greenhouse', board: 'datadog', tier: 1, domains: ['product'], siteDomain: 'datadoghq.com' },
  { company: 'Elastic', ats: 'greenhouse', board: 'elastic', tier: 2, domains: ['product'], siteDomain: 'elastic.co' },
  { company: 'Twilio', ats: 'greenhouse', board: 'twilio', tier: 2, domains: ['product'], siteDomain: 'twilio.com' },
  // lever boards — verified live dec-31:
  { company: 'Palantir', ats: 'lever', leverSlug: 'palantir', tier: 1, domains: ['product', 'defence'], siteDomain: 'palantir.com' },
  { company: 'CRED', ats: 'lever', leverSlug: 'cred', tier: 3, domains: ['unicorn', 'fintech'], siteDomain: 'cred.club' },
  { company: 'Meesho', ats: 'lever', leverSlug: 'meesho', tier: 3, domains: ['unicorn', 'startup'], siteDomain: 'meesho.com' },
  // smartrecruiters — swiggy verified 122 live postings dec-31. tieto's
  // identifier is 'Tieto2' — bare 'tieto' answers 200-empty.
  { company: 'Tieto', ats: 'smartrecruiters', srCompany: 'Tieto2', tier: 2, domains: ['services'], siteDomain: 'tietoevry.com' },
  { company: 'Swiggy', ats: 'smartrecruiters', srCompany: 'Swiggy', tier: 2, domains: ['unicorn', 'product'], siteDomain: 'swiggy.com' },
  // --- workday tenants (india-heavy senior inventory) ---
  { company: 'Genpact', ats: 'workday', tenant: 'genpact', wdHost: 'wd108', siteDomain: 'External_Careers', tier: 2, domains: ['services'], siteDomain: 'genpact.com' },
  { company: 'Mavenir', ats: 'workday', tenant: 'mavenir', wdHost: 'wd1', siteDomain: 'Mavenir_Careers', tier: 3, domains: ['product', 'telecom'], siteDomain: 'mavenir.com' },
  // red hat: wd5 tenant, verified live dec-31 — 75 architect postings globally,
  // public apply urls under /en-US/jobs. india inventory is thin but present.
  { company: 'Red Hat', ats: 'workday', tenant: 'redhat', wdHost: 'wd5', siteDomain: 'jobs', tier: 1, domains: ['product'], siteDomain: 'redhat.com' },
  // airbus: the defence/aerospace anchor — wd3 tenant 'ag', verified live
  // dec-31 (2000+ openings reported by the tenant api).
  { company: 'Airbus', ats: 'workday', tenant: 'ag', wdHost: 'wd3', siteDomain: 'Airbus', tier: 1, domains: ['defence', 'automobile'], siteDomain: 'airbus.com' },
  // accenture: services major — wd103, verified live dec-31.
  { company: 'Accenture', ats: 'workday', tenant: 'accenture', wdHost: 'wd103', siteDomain: 'AccentureCareers', tier: 1, domains: ['services', 'gcc'], siteDomain: 'accenture.com' },
  // target: gcc india anchor — wd5, verified live dec-31.
  { company: 'Target', ats: 'workday', tenant: 'target', wdHost: 'wd5', siteDomain: 'targetcareers', tier: 1, domains: ['gcc'], siteDomain: 'target.com' },
  // --- phenompeople fleets: the dominant GCC/defence ATS. verified live
  // dec-31 with total opening counts observed (unfiltered global totals):
  { company: 'Thales', ats: 'phenom', phHost: 'careers.thalesgroup.com', tier: 1, domains: ['defence'], siteDomain: 'thalesgroup.com' },
  { company: 'RTX', ats: 'phenom', phHost: 'careers.rtx.com', tier: 1, domains: ['defence'], siteDomain: 'rtx.com' },
  { company: "Lowe's", ats: 'phenom', phHost: 'talent.lowes.com', tier: 1, domains: ['gcc'], siteDomain: 'lowes.com' },
  { company: 'Mastercard', ats: 'phenom', phHost: 'careers.mastercard.com', tier: 1, domains: ['gcc', 'fintech'], siteDomain: 'mastercard.com' },
  { company: 'Adobe', ats: 'phenom', phHost: 'careers.adobe.com', tier: 1, domains: ['gcc', 'product'], siteDomain: 'adobe.com' },
  // ge aerospace: 621 openings verified live dec-31 — defence/aerospace anchor.
  { company: 'GE Aerospace', ats: 'phenom', phHost: 'careers.geaerospace.com', tier: 1, domains: ['defence', 'automobile'], siteDomain: 'geaerospace.com' },
  // bae systems: 2,014 openings verified live dec-31 — the fourth 2000+ defence fleet.
  { company: 'BAE Systems', ats: 'phenom', phHost: 'jobs.baesystems.com', tier: 1, domains: ['defence'], siteDomain: 'baesystems.com' },
  // pharma/healthcare batch — workday tenants verified live dec-31. thermo
  // fisher's 3,031 openings make it the largest single healthcare fleet;
  // india gcc presence is strong across all four.
  { company: 'Thermo Fisher', ats: 'workday', tenant: 'thermofisher', wdHost: 'wd5', site: 'thermofishercareers', tier: 1, domains: ['pharma', 'gcc'], siteDomain: 'thermofisher.com' },
  { company: 'Novartis', ats: 'workday', tenant: 'novartis', wdHost: 'wd3', site: 'Novartis_Careers', tier: 1, domains: ['pharma', 'gcc'], siteDomain: 'novartis.com' },
  { company: 'Sanofi', ats: 'workday', tenant: 'sanofi', wdHost: 'wd3', site: 'SanofiCareers', tier: 1, domains: ['pharma', 'gcc'], siteDomain: 'sanofi.com' },
  { company: 'Medtronic', ats: 'workday', tenant: 'medtronic', wdHost: 'wd1', site: 'MedtronicCareers', tier: 1, domains: ['pharma', 'gcc'], siteDomain: 'medtronic.com' },
  // hyderabad saas unicorn — 58 postings verified on greenhouse.
  { company: 'HighRadius', ats: 'greenhouse', board: 'highradius', tier: 3, domains: ['unicorn', 'fintech'], siteDomain: 'highradius.com' },
  { company: 'Oyster', ats: 'ashby', ashbyBoard: 'oyster', tier: 4, domains: ['startup', 'product'], siteDomain: 'oysterhr.com' },
  // groww: india fintech unicorn, greenhouse-verified 9 postings.
  { company: 'Groww', ats: 'greenhouse', board: 'groww', tier: 3, domains: ['unicorn', 'fintech'], siteDomain: 'groww.in' },
  // ai/data startup batch — ashby-verified live dec-31.
  { company: 'ClickHouse', ats: 'ashby', ashbyBoard: 'clickhouse', tier: 3, domains: ['startup', 'product'], siteDomain: 'clickhouse.com' },
  { company: 'Cognition', ats: 'ashby', ashbyBoard: 'cognition', tier: 4, domains: ['startup', 'product'], siteDomain: 'cognition.ai' },
  { company: 'Temporal', ats: 'ashby', ashbyBoard: 'temporal', tier: 3, domains: ['startup', 'product'], siteDomain: 'temporal.io' },
  { company: 'Hex', ats: 'ashby', ashbyBoard: 'hex', tier: 4, domains: ['startup', 'product'], siteDomain: 'hex.tech' },
  { company: 'Replit', ats: 'ashby', ashbyBoard: 'replit', tier: 3, domains: ['startup', 'product'], siteDomain: 'replit.com' },
  { company: 'Redis', ats: 'ashby', ashbyBoard: 'redis', tier: 3, domains: ['product', 'startup'], siteDomain: 'redis.io' },
  { company: 'Airbyte', ats: 'ashby', ashbyBoard: 'airbyte', tier: 4, domains: ['startup', 'product'], siteDomain: 'airbyte.com' },
  // pfizer: workday wd1 verified 517 — the fifth pharma major.
  { company: 'Pfizer', ats: 'workday', tenant: 'pfizer', wdHost: 'wd1', site: 'pfizercareers', tier: 1, domains: ['pharma', 'gcc'], siteDomain: 'pfizer.com' },
  // netcracker: telecom software major (nec), greenhouse-verified 17.
  { company: 'Netcracker', ats: 'greenhouse', board: 'netcracker', tier: 2, domains: ['telecom', 'services'], siteDomain: 'netcracker.com' },
  // batch-3 verified live dec-31 — keyless boards with posting counts:
  { company: 'Paytm', ats: 'lever', leverSlug: 'paytm', tier: 2, domains: ['unicorn', 'fintech'], siteDomain: 'paytm.com' },
  { company: 'Okta', ats: 'greenhouse', board: 'okta', tier: 1, domains: ['product'], siteDomain: 'okta.com' },
  { company: 'Pure Storage', ats: 'greenhouse', board: 'purestorage', tier: 2, domains: ['product', 'gcc'], siteDomain: 'purestorage.com' },
  { company: 'Rubrik', ats: 'greenhouse', board: 'rubrik', tier: 2, domains: ['product'], siteDomain: 'rubrik.com' },
  { company: 'Zscaler', ats: 'greenhouse', board: 'zscaler', tier: 2, domains: ['product'], siteDomain: 'zscaler.com' },
  { company: 'Endava', ats: 'smartrecruiters', srCompany: 'Endava', tier: 3, domains: ['services'], siteDomain: 'endava.com' },
  // automotive anchors on smartrecruiters — verified live dec-31: bosch
  // 3,909 postings (the largest single-employer inventory in the watchlist),
  // continental 529. both run major india engineering centers.
  { company: 'Bosch', ats: 'smartrecruiters', srCompany: 'BoschGroup', tier: 1, domains: ['automobile', 'gcc'], siteDomain: 'bosch.com' },
  { company: 'Continental', ats: 'smartrecruiters', srCompany: 'Continental', tier: 1, domains: ['automobile', 'gcc'], siteDomain: 'continental.com' },
  // batch-5 workday tenants — site names recovered from careers-page html
  // (the /en-US/{site} segment), all verified live dec-31 with totals:
  { company: 'Citi', ats: 'workday', tenant: 'citi', wdHost: 'wd5', site: '2', tier: 1, domains: ['banking', 'gcc'], siteDomain: 'citigroup.com' },
  { company: 'Fidelity International', ats: 'workday', tenant: 'fil', wdHost: 'wd3', site: '001', tier: 2, domains: ['banking', 'gcc'], siteDomain: 'fidelityinternational.com' },
  { company: 'Valeo', ats: 'workday', tenant: 'valeo', wdHost: 'wd3', site: 'valeo_jobs', tier: 2, domains: ['automobile'], siteDomain: 'valeo.com' },
  { company: 'Micron', ats: 'workday', tenant: 'micron', wdHost: 'wd1', site: 'External', tier: 1, domains: ['product', 'gcc'], siteDomain: 'micron.com' },
  { company: 'State Street', ats: 'workday', tenant: 'statestreet', wdHost: 'wd1', site: 'Global', tier: 1, domains: ['banking', 'gcc'], siteDomain: 'statestreet.com' },
  // boeing: verified live with the correct EXTERNAL_CAREERS site — 760
  // openings. the earlier blind guess (Boeing_Careers) was wrong, which is
  // why site names must come from the careers page html, not guesses.
  { company: 'Boeing', ats: 'workday', tenant: 'boeing', wdHost: 'wd1', site: 'EXTERNAL_CAREERS', tier: 1, domains: ['defence', 'automobile'], siteDomain: 'boeing.com' },
  // sarvam ai: india's flagship ai unicorn — 48 postings verified live dec-31.
  { company: 'Sarvam AI', ats: 'ashby', ashbyBoard: 'sarvam', tier: 3, domains: ['unicorn', 'startup'], siteDomain: 'sarvam.ai' },
  // batch-6: consumer/industrial gcc anchors — all verified live dec-31.
  // abb runs one of india's largest industrial engineering centers.
  { company: 'Unilever', ats: 'workday', tenant: 'unilever', wdHost: 'wd3', site: 'Unilever_Experienced_Professionals', tier: 1, domains: ['consumer', 'gcc'], siteDomain: 'unilever.com' },
  { company: 'ABB', ats: 'phenom', phHost: 'careers.abb', tier: 1, domains: ['industrial', 'gcc', 'automobile'], siteDomain: 'abb.com' },
  { company: 'P&G', ats: 'phenom', phHost: 'www.pgcareers.com', tier: 1, domains: ['consumer', 'gcc'], siteDomain: 'pg.com' },
  // nvidia: wd5 verified live dec-31 — 1,592 openings reported.
  { company: 'NVIDIA', ats: 'workday', tenant: 'nvidia', wdHost: 'wd5', site: 'NVIDIAExternalCareerSite', tier: 1, domains: ['product', 'gcc'], siteDomain: 'nvidia.com' },
  // --- ashby: the ai-lab/startup platform. verified live dec-31 with posting
  // counts: openai 875, notion 174, ramp 175, perplexity 152, cohere 139,
  // supabase 76, linear 31. keyless posting-api.
  { company: 'OpenAI', ats: 'ashby', ashbyBoard: 'openai', tier: 1, domains: ['product', 'startup'], siteDomain: 'openai.com' },
  { company: 'Cohere', ats: 'ashby', ashbyBoard: 'cohere', tier: 2, domains: ['product', 'startup'], siteDomain: 'cohere.com' },
  { company: 'Perplexity', ats: 'ashby', ashbyBoard: 'perplexity', tier: 2, domains: ['product', 'startup'], siteDomain: 'perplexity.ai' },
  { company: 'Notion', ats: 'ashby', ashbyBoard: 'notion', tier: 2, domains: ['product', 'startup'], siteDomain: 'notion.so' },
  { company: 'Ramp', ats: 'ashby', ashbyBoard: 'ramp', tier: 2, domains: ['product', 'fintech', 'startup'], siteDomain: 'ramp.com' },
  { company: 'Supabase', ats: 'ashby', ashbyBoard: 'supabase', tier: 3, domains: ['product', 'startup'], siteDomain: 'supabase.com' },
  { company: 'Linear', ats: 'ashby', ashbyBoard: 'linear', tier: 3, domains: ['product', 'startup'], siteDomain: 'linear.app' },
  // india fintech unicorns on lever — verified live dec-31:
  { company: 'Zeta', ats: 'lever', leverSlug: 'zeta', tier: 3, domains: ['unicorn', 'fintech'], siteDomain: 'zeta.tech' },
  { company: 'Fi Money', ats: 'lever', leverSlug: 'fi', tier: 4, domains: ['unicorn', 'fintech'], siteDomain: 'fi.money' },
  // fintech/devtools majors batch — all verified live on greenhouse/ashby jan-1.
  { company: 'Brex', ats: 'greenhouse', board: 'brex', tier: 3, domains: ['fintech', 'unicorn'], siteDomain: 'brex.com' },
  { company: 'Robinhood', ats: 'greenhouse', board: 'robinhood', tier: 2, domains: ['fintech', 'unicorn'], siteDomain: 'robinhood.com' },
  { company: 'Coinbase', ats: 'greenhouse', board: 'coinbase', tier: 2, domains: ['fintech', 'product'], siteDomain: 'coinbase.com' },
  { company: 'Adyen', ats: 'greenhouse', board: 'adyen', tier: 2, domains: ['fintech', 'product'], siteDomain: 'adyen.com' },
  { company: 'Block', ats: 'greenhouse', board: 'block', tier: 2, domains: ['fintech', 'product'], siteDomain: 'block.xyz' },
  { company: 'Kong', ats: 'ashby', ashbyBoard: 'kong', tier: 3, domains: ['product', 'startup'], siteDomain: 'konghq.com' },
  { company: 'Plaid', ats: 'ashby', ashbyBoard: 'plaid', tier: 3, domains: ['fintech', 'unicorn'], siteDomain: 'plaid.com' },
  { company: 'Nubank', ats: 'ashby', ashbyBoard: 'nubank', tier: 2, domains: ['fintech', 'unicorn'], siteDomain: 'nubank.com.br' },
  { company: 'Chime', ats: 'greenhouse', board: 'chime', tier: 3, domains: ['fintech', 'unicorn'], siteDomain: 'chime.com' },
  { company: 'PagerDuty', ats: 'greenhouse', board: 'pagerduty', tier: 2, domains: ['product'], siteDomain: 'pagerduty.com' },
  { company: 'Bill.com', ats: 'greenhouse', board: 'billcom', tier: 2, domains: ['fintech', 'product'], siteDomain: 'bill.com' },
  { company: 'New Relic', ats: 'greenhouse', board: 'newrelic', tier: 2, domains: ['product'], siteDomain: 'newrelic.com' },
  { company: 'Wise', ats: 'greenhouse', board: 'wise', tier: 3, domains: ['fintech', 'unicorn'], siteDomain: 'wise.com' },
  { company: 'Cockroach Labs', ats: 'greenhouse', board: 'cockroachlabs', tier: 4, domains: ['startup', 'product'], siteDomain: 'cockroachlabs.com' },
  { company: 'JetBrains', ats: 'greenhouse', board: 'jetbrains', tier: 2, domains: ['product'], siteDomain: 'jetbrains.com' },
  { company: 'PlanetScale', ats: 'greenhouse', board: 'planetscale', tier: 4, domains: ['startup', 'product'], siteDomain: 'planetscale.com' },
  // consumer delivery batch — verified live jan-1. gopuff 759 makes it one of
  // the deepest single-company inventories in the watchlist.
  { company: 'Gopuff', ats: 'lever', leverSlug: 'gopuff', tier: 3, domains: ['consumer', 'unicorn'], siteDomain: 'gopuff.com' },
  { company: 'Deliveroo', ats: 'greenhouse', board: 'deliveroo', tier: 3, domains: ['consumer', 'product'], siteDomain: 'deliveroo.com' },
  { company: 'Instacart', ats: 'greenhouse', board: 'instacart', tier: 2, domains: ['consumer', 'product'], siteDomain: 'instacart.com' },
  // defence-tech new wave — all greenhouse/ashby-verified live jan-1. spacex
  // 3,653 + anduril 2,637 make defence the deepest domain by raw openings;
  // helsing is the european defence-ai flagship.
  { company: 'SpaceX', ats: 'greenhouse', board: 'spacex', tier: 1, domains: ['defence'], siteDomain: 'spacex.com' },
  { company: 'Anduril', ats: 'greenhouse', board: 'andurilindustries', tier: 2, domains: ['defence', 'unicorn'], siteDomain: 'anduril.com' },
  { company: 'Rocket Lab', ats: 'greenhouse', board: 'rocketlab', tier: 2, domains: ['defence'], siteDomain: 'rocketlabusa.com' },
  { company: 'Saronic', ats: 'ashby', ashbyBoard: 'saronic', tier: 4, domains: ['defence', 'startup'], siteDomain: 'saronic.com' },
  { company: 'Helsing', ats: 'greenhouse', board: 'helsing', tier: 3, domains: ['defence', 'startup'], siteDomain: 'helsing.ai' },
  { company: 'Astranis', ats: 'greenhouse', board: 'astranis', tier: 4, domains: ['defence', 'startup'], siteDomain: 'astranis.com' },
  { company: 'Epirus', ats: 'greenhouse', board: 'epirus', tier: 4, domains: ['defence', 'startup'], siteDomain: 'epirusinc.com' },
  // ai-infrastructure batch — ashby/greenhouse-verified live jan-1. the gpu-cloud
  // and inference-platform sector: where ai architects are actually hired in 2026.
  { company: 'CoreWeave', ats: 'greenhouse', board: 'coreweave', tier: 2, domains: ['product', 'unicorn'], siteDomain: 'coreweave.com' },
  { company: 'Nebius', ats: 'greenhouse', board: 'nebius', tier: 2, domains: ['product'], siteDomain: 'nebius.com' },
  { company: 'Crusoe', ats: 'ashby', ashbyBoard: 'crusoe', tier: 3, domains: ['startup', 'product'], siteDomain: 'crusoe.ai' },
  { company: 'Scale AI', ats: 'greenhouse', board: 'scaleai', tier: 2, domains: ['unicorn', 'product'], siteDomain: 'scale.com' },
  { company: 'Baseten', ats: 'ashby', ashbyBoard: 'baseten', tier: 4, domains: ['startup', 'product'], siteDomain: 'baseten.co' },
  { company: 'Lambda', ats: 'ashby', ashbyBoard: 'lambda', tier: 3, domains: ['startup', 'product'], siteDomain: 'lambda.ai' },
  { company: 'Cerebras', ats: 'ashby', ashbyBoard: 'cerebras', tier: 3, domains: ['startup', 'product'], siteDomain: 'cerebras.ai' },
  { company: 'Fireworks AI', ats: 'ashby', ashbyBoard: 'fireworks', tier: 4, domains: ['startup', 'product'], siteDomain: 'fireworks.ai' },
  { company: 'Together AI', ats: 'greenhouse', board: 'togetherai', tier: 3, domains: ['startup', 'product'], siteDomain: 'together.ai' },
  { company: 'Modal', ats: 'ashby', ashbyBoard: 'modal', tier: 4, domains: ['startup', 'product'], siteDomain: 'modal.com' },
  { company: 'Anyscale', ats: 'ashby', ashbyBoard: 'anyscale', tier: 4, domains: ['startup', 'product'], siteDomain: 'anyscale.com' },
  // batch-11: cyber/devtools/vertical-saas/av-robotics — all verified live jan-1.
  { company: 'Asana', ats: 'greenhouse', board: 'asana', tier: 2, domains: ['product'], siteDomain: 'asana.com' },
  { company: 'ClickUp', ats: 'ashby', ashbyBoard: 'clickup', tier: 3, domains: ['product', 'unicorn'], siteDomain: 'clickup.com' },
  { company: 'Snyk', ats: 'ashby', ashbyBoard: 'snyk', tier: 3, domains: ['product', 'unicorn'], siteDomain: 'snyk.io' },
  { company: 'Airtable', ats: 'greenhouse', board: 'airtable', tier: 3, domains: ['product', 'unicorn'], siteDomain: 'airtable.com' },
  { company: 'SumUp', ats: 'greenhouse', board: 'sumup', tier: 3, domains: ['fintech', 'unicorn'], siteDomain: 'sumup.com' },
  { company: 'Toast', ats: 'greenhouse', board: 'toast', tier: 2, domains: ['product'], siteDomain: 'toasttab.com' },
  { company: 'Monzo', ats: 'greenhouse', board: 'monzo', tier: 3, domains: ['fintech', 'unicorn'], siteDomain: 'monzo.com' },
  { company: 'Fastly', ats: 'greenhouse', board: 'fastly', tier: 2, domains: ['product'], siteDomain: 'fastly.com' },
  { company: 'Render', ats: 'ashby', ashbyBoard: 'render', tier: 4, domains: ['startup', 'product'], siteDomain: 'render.com' },
  { company: 'Mollie', ats: 'ashby', ashbyBoard: 'mollie', tier: 3, domains: ['fintech', 'product'], siteDomain: 'mollie.com' },
  { company: 'Sentry', ats: 'ashby', ashbyBoard: 'sentry', tier: 3, domains: ['product'], siteDomain: 'sentry.io' },
  { company: 'CircleCI', ats: 'greenhouse', board: 'circleci', tier: 3, domains: ['product'], siteDomain: 'circleci.com' },
  { company: 'Coder', ats: 'ashby', ashbyBoard: 'coder', tier: 4, domains: ['startup', 'product'], siteDomain: 'coder.com' },
  { company: 'Buildkite', ats: 'greenhouse', board: 'buildkite', tier: 4, domains: ['startup', 'product'], siteDomain: 'buildkite.com' },
  // autonomous vehicles + robotics — the av sector hires architects heavily.
  { company: 'Waymo', ats: 'greenhouse', board: 'waymo', tier: 1, domains: ['automobile', 'product'], siteDomain: 'waymo.com' },
  { company: 'Zoox', ats: 'lever', leverSlug: 'zoox', tier: 2, domains: ['automobile', 'unicorn'], siteDomain: 'zoox.com' },
  { company: 'Wayve', ats: 'ashby', ashbyBoard: 'wayve', tier: 3, domains: ['automobile', 'startup'], siteDomain: 'wayve.ai' },
  { company: 'Figure AI', ats: 'greenhouse', board: 'figureai', tier: 3, domains: ['startup', 'unicorn'], siteDomain: 'figure.ai' },
  { company: 'Nuro', ats: 'greenhouse', board: 'nuro', tier: 3, domains: ['automobile', 'unicorn'], siteDomain: 'nuro.ai' },
  { company: 'Apptronik', ats: 'greenhouse', board: 'apptronik', tier: 4, domains: ['startup'], siteDomain: 'apptronik.com' },
  { company: 'Motional', ats: 'greenhouse', board: 'motional', tier: 3, domains: ['automobile', 'product'], siteDomain: 'motional.com' },
  { company: 'Waabi', ats: 'lever', leverSlug: 'waabi', tier: 4, domains: ['automobile', 'startup'], siteDomain: 'waabi.ai' },
  { company: 'Agility Robotics', ats: 'greenhouse', board: 'agilityrobotics', tier: 4, domains: ['startup'], siteDomain: 'agilityrobotics.com' },
  { company: 'Physical Intelligence', ats: 'ashby', ashbyBoard: 'physicalintelligence', tier: 4, domains: ['startup'], siteDomain: 'physicalintelligence.company' },
  { company: 'Wiz', ats: 'greenhouse', board: 'wizinc', tier: 2, domains: ['unicorn', 'product'], siteDomain: 'wiz.io' },
  { company: 'ServiceTitan', ats: 'ashby', ashbyBoard: 'servicetitan', tier: 2, domains: ['product'], siteDomain: 'servicetitan.com' },
  { company: 'Vanta', ats: 'ashby', ashbyBoard: 'vanta', tier: 3, domains: ['startup', 'unicorn'], siteDomain: 'vanta.com' },
  { company: 'Docebo', ats: 'ashby', ashbyBoard: 'docebo', tier: 3, domains: ['product'], siteDomain: 'docebo.com' },
  { company: 'Webflow', ats: 'ashby', ashbyBoard: 'webflow', tier: 3, domains: ['product', 'unicorn'], siteDomain: 'webflow.com' },
  { company: 'Gusto', ats: 'greenhouse', board: 'gusto', tier: 2, domains: ['fintech', 'product'], siteDomain: 'gusto.com' },
  { company: 'Secureframe', ats: 'ashby', ashbyBoard: 'secureframe', tier: 4, domains: ['startup'], siteDomain: 'secureframe.com' },
  // semiconductor/storage batch — verified live jan-1. pure storage 451 is the
  // deepest storage-infra inventory; tenstorrent is the ai-silicon flagship.
  { company: 'Tenstorrent', ats: 'greenhouse', board: 'tenstorrent', tier: 3, domains: ['startup', 'product'], siteDomain: 'tenstorrent.com' },
  { company: 'Graphcore', ats: 'greenhouse', board: 'graphcore', tier: 4, domains: ['startup', 'product'], siteDomain: 'graphcore.ai' },
  // logistics/biotech batch — verified live jan-1.
  { company: 'Flexport', ats: 'greenhouse', board: 'flexport', tier: 3, domains: ['product', 'unicorn'], siteDomain: 'flexport.com' },
  { company: 'Uber Freight', ats: 'greenhouse', board: 'uberfreight', tier: 2, domains: ['product'], siteDomain: 'uberfreight.com' },
  { company: 'Benchling', ats: 'ashby', ashbyBoard: 'benchling', tier: 3, domains: ['pharma', 'startup', 'product'], siteDomain: 'benchling.com' },
  { company: 'Insitro', ats: 'ashby', ashbyBoard: 'insitro', tier: 4, domains: ['pharma', 'startup'], siteDomain: 'insitro.com' },
  { company: 'Porter', ats: 'greenhouse', board: 'porter', tier: 4, domains: ['startup', 'consumer'], siteDomain: 'porter.in' },
  // discovery-tool wave 3 — jan-1, identity-verified live (inmobi 55, glance 24 jobs)
  { company: 'InMobi', ats: 'greenhouse', board: 'inmobi', tier: 3, domains: ['startup', 'product'], siteDomain: 'inmobi.com' },
  { company: 'Glance', ats: 'greenhouse', board: 'glance', tier: 4, domains: ['startup', 'consumer'], siteDomain: 'glance.com' },
  // discovery wave 4 — identity-verified live jan-1 (job counts at probe time)
  { company: 'Samsara', ats: 'greenhouse', board: 'samsara', tier: 3, domains: ['product'], siteDomain: 'samsara.com' },
  { company: 'Verkada', ats: 'greenhouse', board: 'verkada', tier: 3, domains: ['product'], siteDomain: 'verkada.com' },
  { company: 'Faire', ats: 'greenhouse', board: 'faire', tier: 4, domains: ['product', 'startup'], siteDomain: 'faire.com' },
  { company: 'Zapier', ats: 'ashby', ashbyBoard: 'zapier', tier: 3, domains: ['product'], siteDomain: 'zapier.com' },
  { company: 'Calendly', ats: 'greenhouse', board: 'calendly', tier: 3, domains: ['product'], siteDomain: 'calendly.com' },
  { company: 'MURAL', ats: 'ashby', ashbyBoard: 'mural', tier: 4, domains: ['product'], siteDomain: 'mural.co' },
  { company: 'Typeform', ats: 'greenhouse', board: 'typeform', tier: 4, domains: ['product'], siteDomain: 'typeform.com' },
  { company: 'SurveyMonkey', ats: 'ashby', ashbyBoard: 'surveymonkey', tier: 3, domains: ['product'], siteDomain: 'surveymonkey.com' },
  { company: 'Observe.AI', ats: 'greenhouse', board: 'observeai', tier: 4, domains: ['startup', 'product'], siteDomain: 'observe.ai' },
  { company: 'Tractable', ats: 'ashby', ashbyBoard: 'tractable', tier: 4, domains: ['startup', 'automobile'], siteDomain: 'tractable.ai' },
  // discovery wave 5 — identity-verified live jan-1: consumer/travel/health breadth.
  // agoda 284 and lyft 155 are the mass-market-scale finds; several boards are
  // thin but honest (calm 2, khan academy 5 — real inventory beats no inventory)
  { company: 'Duolingo', ats: 'greenhouse', board: 'duolingo', tier: 3, domains: ['product', 'consumer'], siteDomain: 'duolingo.com' },
  { company: 'Khan Academy', ats: 'greenhouse', board: 'khanacademy', tier: 4, domains: ['product'], siteDomain: 'khanacademy.org' },
  { company: 'Calm', ats: 'greenhouse', board: 'calm', tier: 4, domains: ['product', 'consumer'], siteDomain: 'calm.com' },
  { company: 'MyFitnessPal', ats: 'greenhouse', board: 'myfitnesspal', tier: 4, domains: ['product', 'consumer'], siteDomain: 'myfitnesspal.com' },
  { company: 'Strava', ats: 'ashby', ashbyBoard: 'strava', tier: 4, domains: ['product', 'consumer'], siteDomain: 'strava.com' },
  { company: 'Peloton', ats: 'greenhouse', board: 'peloton', tier: 3, domains: ['product', 'consumer'], siteDomain: 'onepeloton.com' },
  { company: 'Whoop', ats: 'ashby', ashbyBoard: 'whoop', tier: 4, domains: ['product', 'consumer'], siteDomain: 'whoop.com' },
  { company: 'Oura', ats: 'greenhouse', board: 'oura', tier: 4, domains: ['product', 'consumer'], siteDomain: 'ouraring.com' },
  { company: 'AllTrails', ats: 'lever', leverSlug: 'alltrails', tier: 5, domains: ['product', 'consumer'], siteDomain: 'alltrails.com' },
  { company: 'Trainline', ats: 'ashby', ashbyBoard: 'trainline', tier: 4, domains: ['product', 'consumer'], siteDomain: 'trainline.com' },
  { company: 'BlaBlaCar', ats: 'lever', leverSlug: 'blablacar', tier: 4, domains: ['product', 'consumer'], siteDomain: 'blablacar.com' },
  { company: 'GetYourGuide', ats: 'ashby', ashbyBoard: 'getyourguide', tier: 4, domains: ['product', 'consumer'], siteDomain: 'getyourguide.com' },
  { company: 'Trivago', ats: 'greenhouse', board: 'trivago', tier: 4, domains: ['product', 'consumer'], siteDomain: 'trivago.com' },
  { company: 'Hopper', ats: 'ashby', ashbyBoard: 'hopper', tier: 4, domains: ['product', 'consumer'], siteDomain: 'hopper.com' },
  { company: 'Kayak', ats: 'ashby', ashbyBoard: 'kayak', tier: 4, domains: ['product', 'consumer'], siteDomain: 'kayak.com' },
  { company: 'Agoda', ats: 'greenhouse', board: 'agoda', tier: 3, domains: ['product', 'consumer'], siteDomain: 'agoda.com' },
  { company: 'Lyft', ats: 'greenhouse', board: 'lyft', tier: 2, domains: ['product', 'consumer'], siteDomain: 'lyft.com' },
  { company: 'Careem', ats: 'greenhouse', board: 'careem', tier: 4, domains: ['product', 'consumer'], siteDomain: 'careem.com' },
  // discovery wave 6 — re-verified at seed time: vultr went empty between probe
  // and seeding (dropped — an empty board is not inventory), slice/navi/cialfo/
  // brilliant unverifiable or dead (dropped). only unambiguous survivors seed.
  { company: 'DataCamp', ats: 'greenhouse', board: 'datacamp', tier: 4, domains: ['product'], siteDomain: 'datacamp.com' },
  { company: 'Udacity', ats: 'greenhouse', board: 'udacity', tier: 4, domains: ['product'], siteDomain: 'udacity.com' },
  // discovery wave 7 — identity-verified live jan-1
  { company: 'Vercel', ats: 'greenhouse', board: 'vercel', tier: 3, domains: ['product'], siteDomain: 'vercel.com' },
  { company: 'Netlify', ats: 'greenhouse', board: 'netlify', tier: 4, domains: ['product'], siteDomain: 'netlify.com' },
  { company: 'Neon', ats: 'lever', leverSlug: 'neon', tier: 4, domains: ['startup', 'product'], siteDomain: 'neon.tech' },
  { company: 'Ollama', ats: 'ashby', ashbyBoard: 'ollama', tier: 4, domains: ['startup', 'product'], siteDomain: 'ollama.com' },
  { company: 'Arize AI', ats: 'greenhouse', board: 'arizeai', tier: 4, domains: ['startup', 'product'], siteDomain: 'arize.com' },
  { company: 'Arthur AI', ats: 'ashby', ashbyBoard: 'arthur-ai', tier: 5, domains: ['startup', 'product'], siteDomain: 'arthur.ai' },
  { company: 'Etched', ats: 'ashby', ashbyBoard: 'etched', tier: 4, domains: ['startup', 'product'], siteDomain: 'etched.com' },
  // discovery wave 8 — fintech breadth. 'pine labs' dropped at seed-time:
  // board content is toronto/canada jobs, a same-name canadian company, not
  // the indian fintech — name-containment alone insufficient for generic
  // names; geography/content sanity is now part of seed-time verification
  { company: 'N26', ats: 'greenhouse', board: 'n26', tier: 3, domains: ['fintech', 'product'], siteDomain: 'n26.com' },
  { company: 'Current', ats: 'greenhouse', board: 'current', tier: 4, domains: ['fintech', 'startup'], siteDomain: 'current.com' },
  { company: 'Dave', ats: 'ashby', ashbyBoard: 'dave', tier: 4, domains: ['fintech', 'startup'], siteDomain: 'dave.com' },
  { company: 'SoFi', ats: 'greenhouse', board: 'sofi', tier: 2, domains: ['fintech', 'product'], siteDomain: 'sofi.com' },
  { company: 'Affirm', ats: 'greenhouse', board: 'affirm', tier: 2, domains: ['fintech', 'product'], siteDomain: 'affirm.com' },
  { company: 'Sezzle', ats: 'greenhouse', board: 'sezzle', tier: 4, domains: ['fintech', 'startup'], siteDomain: 'sezzle.com' },
  { company: 'FourKites', ats: 'greenhouse', board: 'fourkites', tier: 4, domains: ['product', 'startup'], siteDomain: 'fourkites.com' },
  // data-cloud + gaming majors — verified live jan-1. snowflake runs one of the
  // largest india data-engineering centers (pune).
  { company: 'Snowflake', ats: 'ashby', ashbyBoard: 'snowflake', tier: 1, domains: ['product', 'gcc'], siteDomain: 'snowflake.com' },
  { company: 'Roblox', ats: 'greenhouse', board: 'roblox', tier: 2, domains: ['consumer', 'product'], siteDomain: 'roblox.com' },
  { company: 'Riot Games', ats: 'greenhouse', board: 'riotgames', tier: 2, domains: ['consumer', 'product'], siteDomain: 'riotgames.com' },
  { company: 'Epic Games', ats: 'greenhouse', board: 'epicgames', tier: 2, domains: ['consumer', 'product'], siteDomain: 'epicgames.com' },
  // martech/hr-tech/observability batch — verified live jan-1. braze 379 is the
  // deepest martech inventory; ashby hiring on their own platform is as
  // canonical as keyless access gets.
  { company: 'Braze', ats: 'greenhouse', board: 'braze', tier: 2, domains: ['product', 'unicorn'], siteDomain: 'braze.com' },
  { company: 'Klaviyo', ats: 'greenhouse', board: 'klaviyo', tier: 2, domains: ['product', 'unicorn'], siteDomain: 'klaviyo.com' },
  { company: 'Grafana Labs', ats: 'greenhouse', board: 'grafanalabs', tier: 2, domains: ['product'], siteDomain: 'grafana.com' },
  { company: 'Ashby', ats: 'ashby', ashbyBoard: 'ashby', tier: 4, domains: ['startup', 'product'], siteDomain: 'ashbyhq.com' },
  { company: 'Workato', ats: 'greenhouse', board: 'workato', tier: 3, domains: ['product', 'unicorn'], siteDomain: 'workato.com' },
  { company: 'Attentive', ats: 'greenhouse', board: 'attentive', tier: 3, domains: ['product', 'unicorn'], siteDomain: 'attentive.com' },
  { company: 'Sumo Logic', ats: 'greenhouse', board: 'sumologic', tier: 2, domains: ['product'], siteDomain: 'sumologic.com' },
  { company: 'Greenhouse', ats: 'greenhouse', board: 'greenhouse', tier: 3, domains: ['product'], siteDomain: 'greenhouse.com' },
  { company: 'Iterable', ats: 'ashby', ashbyBoard: 'iterable', tier: 3, domains: ['product', 'unicorn'], siteDomain: 'iterable.com' },
  // careers-page-discovery batch — workday tenants recovered from employer
  // careers html (the proven method, not blind guessing). jci 2,880 is the
  // largest industrial inventory in the watchlist.
  { company: 'Johnson Controls', ats: 'workday', tenant: 'jci', wdHost: 'wd5', site: 'JCI', tier: 1, domains: ['industrial', 'gcc'], siteDomain: 'johnsoncontrols.com' },
  { company: 'Nike', ats: 'workday', tenant: 'nike', wdHost: 'wd1', site: 'nke', tier: 1, domains: ['consumer', 'gcc'], siteDomain: 'nike.com' },
  { company: 'Valtech', ats: 'greenhouse', board: 'valtech', tier: 2, domains: ['services'], siteDomain: 'valtech.com' },
  // discovery wave-2 — careers-html recovery, all verified live on cxs jan-1.
  // pharma/biotech is now the second-deepest inventory: thermo fisher 3031,
  // amgen 1582, novartis 823, sanofi 764, msd 733, medtronic 612, pfizer 517,
  // gilead 354, moderna 252.
  { company: 'Amgen', ats: 'workday', tenant: 'amgen', wdHost: 'wd1', site: 'Careers', tier: 1, domains: ['pharma', 'gcc'], siteDomain: 'amgen.com' },
  { company: 'Visa', ats: 'workday', tenant: 'visa', wdHost: 'wd5', site: 'Visa', tier: 1, domains: ['fintech', 'banking', 'gcc'], siteDomain: 'visa.com' },
  { company: 'MSD', ats: 'workday', tenant: 'msd', wdHost: 'wd5', site: 'SearchJobs', tier: 1, domains: ['pharma', 'gcc'], siteDomain: 'msd.com' },
  { company: 'Gilead', ats: 'workday', tenant: 'gilead', wdHost: 'wd1', site: 'gileadcareers', tier: 1, domains: ['pharma'], siteDomain: 'gilead.com' },
  { company: 'Moderna', ats: 'workday', tenant: 'modernatx', wdHost: 'wd1', site: 'M_tx', tier: 2, domains: ['pharma'], siteDomain: 'modernatx.com' },
  // discovery wave-3/4/5 — careers-html recovery, verified live jan-1. medtech
  // depth arrives: abbott 1,955 + stryker 1,336 + medtronic 612. t-mobile 1,973
  // transforms telecom. bp is the first energy-domain employer.
  { company: 'Abbott', ats: 'workday', tenant: 'abbott', wdHost: 'wd5', site: 'abbottcareers', tier: 1, domains: ['pharma', 'gcc'], siteDomain: 'abbott.com' },
  { company: 'Stryker', ats: 'workday', tenant: 'stryker', wdHost: 'wd1', site: 'StrykerCareers', tier: 1, domains: ['pharma'], siteDomain: 'stryker.com' },
  { company: 'T-Mobile', ats: 'workday', tenant: 'tmobile', wdHost: 'wd1', site: 'External', tier: 1, domains: ['telecom', 'gcc'], siteDomain: 't-mobile.com' },
  { company: 'Home Depot', ats: 'workday', tenant: 'homedepot', wdHost: 'wd5', site: 'CareerDepot', tier: 1, domains: ['consumer', 'gcc'], siteDomain: 'homedepot.com' },
  { company: 'BP', ats: 'workday', tenant: 'bpinternational', wdHost: 'wd3', site: 'bpCareers', tier: 1, domains: ['energy', 'gcc'], siteDomain: 'bp.com' },
  { company: 'Coca-Cola', ats: 'workday', tenant: 'coke', wdHost: 'wd1', site: 'coca-cola-careers', tier: 1, domains: ['consumer', 'gcc'], siteDomain: 'coca-colacompany.com' },
  // healthcare-insurance discovery — verified live jan-1.
  { company: 'BD', ats: 'workday', tenant: 'bdx', wdHost: 'wd1', site: 'EXTERNAL_CAREER_SITE_USA', tier: 1, domains: ['pharma'], siteDomain: 'bd.com' },
  { company: 'Cigna', ats: 'workday', tenant: 'cigna', wdHost: 'wd5', site: 'cignacareers', tier: 1, domains: ['pharma', 'gcc'], siteDomain: 'cigna.com' },
  { company: 'Elevance Health', ats: 'workday', tenant: 'elevancehealth', wdHost: 'wd1', site: 'ANT', tier: 1, domains: ['pharma', 'gcc'], siteDomain: 'elevancehealth.com' },
  { company: 'Zoetis', ats: 'workday', tenant: 'zoetis', wdHost: 'wd5', site: 'zoetis', tier: 2, domains: ['pharma'], siteDomain: 'zoetis.com' },
  // insurance/electronics discovery — verified live jan-1.
  { company: 'Samsung', ats: 'workday', tenant: 'sec', wdHost: 'wd3', site: 'Samsung_Careers', tier: 1, domains: ['product', 'gcc'], siteDomain: 'samsung.com' },
  { company: 'Hitachi', ats: 'workday', tenant: 'hitachi', wdHost: 'wd1', site: 'hitachi', tier: 1, domains: ['industrial', 'gcc'], siteDomain: 'hitachi.com' },
  { company: 'Prudential Financial', ats: 'workday', tenant: 'pru', wdHost: 'wd5', site: 'Careers', tier: 2, domains: ['banking', 'fintech'], siteDomain: 'prudential.com' },
  // automotive oem — verified live jan-1.
  { company: 'Lucid Motors', ats: 'greenhouse', board: 'lucidmotors', tier: 2, domains: ['automobile'], siteDomain: 'lucidmotors.com' },
];
