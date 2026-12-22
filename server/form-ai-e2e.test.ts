import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from './index.mjs';
import { extractFormFieldsFromHtml, analyzeAndMapForm } from './ai/formIntelligence.mjs';
import { renderPortalHtml } from './test-ats/portals.mjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const SAMPLE_PROFILE = {
  fullName: 'Maya Chen',
  headline: 'Senior Full-Stack & Cloud AI Engineer',
  email: 'maya.chen@example.com',
  phone: '+1 (415) 555-0142',
  location: 'San Francisco, CA',
  linkedInUrl: 'https://www.linkedin.com/in/mayachen',
  portfolioUrl: 'https://mayachen.dev',
  targetRoles: ['Senior Software Engineer'],
  preferredLocations: ['Remote'],
  workMode: 'remote',
  minSalary: 145000,
  yearsExperience: 9,
  summary: 'Senior engineer with deep experience.',
  skills: ['typescript', 'react', 'node.js', 'aws'],
  experience: [],
  education: 'B.S. Computer Science, University of Washington',
  approved: true,
};

describe('semantic form intelligence on unique ATS portals', () => {
  it('extracts fields from all 6 unique portals', () => {
    for (const portal of ['greenhouse', 'workday', 'lever', 'servicenow', 'taleo', 'custom']) {
      const fields = extractFormFieldsFromHtml(renderPortalHtml(portal));
      expect(fields.length).toBeGreaterThanOrEqual(6);
      expect(fields.every((f) => f.fieldId && f.selector)).toBe(true);
    }
  });

  it('greenhouse: cryptic fields map to correct slots with >= 85% coverage', async () => {
    const html = renderPortalHtml('greenhouse');
    const result = await analyzeAndMapForm({ html, profile: SAMPLE_PROFILE, job: { title: 'Staff Platform Engineer', company: 'Stripe' } });
    expect(result.coveragePct).toBeGreaterThanOrEqual(85);
    const byField = Object.fromEntries(result.mappings.map((m) => [m.fieldId, m]));
    expect(byField['gh_q_name'].matchedSlot).toBe('fullName');
    expect(byField['gh_q_inbox'].matchedSlot).toBe('email');
    expect(byField['gh_q_tel'].matchedSlot).toBe('phone');
    expect(byField['gh_q_footprint'].matchedSlot).toBe('linkedInUrl');
    expect(byField['gh_q_comp'].matchedSlot).toBe('desiredSalary');
    expect(byField['gh_q_location'].matchedSlot).toBe('location');
    expect(byField['gh_q_story'].matchedSlot).toBe('whyCompany');
    expect(byField['gh_q_inbox'].valueToFill).toBe('maya.chen@example.com');
    expect(byField['gh_q_comp'].valueToFill).toBe('145000');
  });

  it('workday: cryptic fields + selects map correctly with >= 85% coverage', async () => {
    const html = renderPortalHtml('workday');
    const result = await analyzeAndMapForm({ html, profile: SAMPLE_PROFILE, job: { title: 'Principal Frontend Systems', company: 'Vercel' } });
    expect(result.coveragePct).toBeGreaterThanOrEqual(85);
    const byField = Object.fromEntries(result.mappings.map((m) => [m.fieldId, m]));
    expect(byField['wd_full_legal'].matchedSlot).toBe('fullName');
    expect(byField['wd_contact_mail'].matchedSlot).toBe('email');
    expect(byField['wd_years_total'].matchedSlot).toBe('yearsExperience');
    expect(byField['wd_work_arrangement'].matchedSlot).toBe('workMode');
    expect(byField['wd_work_auth'].matchedSlot).toBe('workAuthorization');
    expect(byField['wd_portfolio_uri'].matchedSlot).toBe('portfolioUrl');
    // select value resolution: workMode remote -> 'Remote' option
    expect(byField['wd_work_arrangement'].valueToFill).toBe('Remote');
    expect(byField['wd_work_auth'].valueToFill).toBe('Yes');
  });

  it('lever: cryptic fields map correctly with >= 85% coverage', async () => {
    const html = renderPortalHtml('lever');
    const result = await analyzeAndMapForm({ html, profile: SAMPLE_PROFILE, job: { title: 'Senior Product Engineer', company: 'Linear' } });
    expect(result.coveragePct).toBeGreaterThanOrEqual(85);
    const byField = Object.fromEntries(result.mappings.map((m) => [m.fieldId, m]));
    expect(byField['lv_person'].matchedSlot).toBe('fullName');
    expect(byField['lv_email_addr'].matchedSlot).toBe('email');
    expect(byField['lv_linkedin_href'].matchedSlot).toBe('linkedInUrl');
    expect(byField['lv_core_skills'].matchedSlot).toBe('skills');
    expect(byField['lv_education_bg'].matchedSlot).toBe('education');
    expect(byField['lv_cover_blurb'].matchedSlot).toBe('coverNote');
    expect(byField['lv_core_skills'].valueToFill).toContain('typescript');
  });
});

describe('temp email + e2e suite api', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('creates a temp email, receives local ATS OTP, extracts 6-digit code', async () => {
    const createRes = await fetch(`${base}/api/temp-email/create`, { method: 'POST' });
    expect(createRes.status).toBe(200);
    const inbox = await createRes.json();
    expect(inbox.address).toContain('orbit_');
    expect(['mail.tm-live', 'local-test-inbox']).toContain(inbox.provider);

    // trigger OTP from greenhouse portal to that address
    const otpRes = await fetch(`${base}/api/test-ats/greenhouse/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: inbox.address }),
    });
    const otpBody = await otpRes.json();
    expect(otpBody.ok).toBe(true);
    expect(otpBody.delivered).toBe(true);

    const msgRes = await fetch(`${base}/api/temp-email/${inbox.id}/messages`);
    const msgBody = await msgRes.json();
    expect(msgBody.messages.length).toBeGreaterThan(0);
    const otpMsg = msgBody.messages.find((m: { otpCode?: string }) => m.otpCode);
    expect(otpMsg).toBeTruthy();
    expect(otpMsg.otpCode).toMatch(/^\d{6}$/);

    // submit correct code to portal
    const submitRes = await fetch(`${base}/api/test-ats/greenhouse/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: inbox.address, otpCode: otpMsg.otpCode, fields: {} }),
    });
    const submitBody = await submitRes.json();
    expect(submitBody.ok).toBe(true);
    expect(submitBody.confirmationCode).toMatch(/^GH-/);

    // wrong code rejected
    const badRes = await fetch(`${base}/api/test-ats/workday/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: inbox.address }),
    });
    expect((await badRes.json()).ok).toBe(true);
    const wrongRes = await fetch(`${base}/api/test-ats/workday/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: inbox.address, otpCode: '000000' }),
    });
    expect((await wrongRes.json()).ok).toBeFalsy();
  });

  it('POST /api/e2e/run-suite passes all 6 unique ATS portals end-to-end', async () => {
    const res = await fetch(`${base}/api/e2e/run-suite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: SAMPLE_PROFILE, warmupHf: false }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.summary.total).toBe(6);
    expect(body.summary.passed).toBe(6);
    expect(body.ok).toBe(true);
    for (const tc of body.testCases) {
      expect(tc.status).toBe('passed');
      expect(tc.coveragePct).toBeGreaterThanOrEqual(80);
      expect(tc.otpExtracted).toMatch(/^\d{6}$/);
      expect(tc.confirmationCode).toBeTruthy();
      expect(tc.workflowId).toMatch(/^dbos-wf-/);
      expect(tc.assertions.every((a: { pass: boolean }) => a.pass)).toBe(true);
    }
  }, 60000);

  it('GET /api/ai/status exposes stagehand + form ai status', async () => {
    const res = await fetch(`${base}/api/ai/status`);
    const body = await res.json();
    expect(body.formAi.hfModel).toBe('Xenova/all-MiniLM-L6-v2');
    expect(body.stagehandStatus.state).toBeTruthy();
    expect(body.stagehand.sdkVersion).toBe('3.7.5');
  });
});

describe('TC-14 — 100% exact field-by-field slot accuracy across all 6 ATS portals', () => {
  const EXPECTED_SLOTS: Record<string, Record<string, string>> = {
    greenhouse: {
      gh_q_name: 'fullName',
      gh_q_inbox: 'email',
      gh_q_tel: 'phone',
      gh_q_footprint: 'linkedInUrl',
      gh_q_comp: 'desiredSalary',
      gh_q_location: 'location',
      gh_q_story: 'whyCompany',
      greenhouse_otp_entry: 'emailOtp',
    },
    workday: {
      wd_full_legal: 'fullName',
      wd_contact_mail: 'email',
      wd_years_total: 'yearsExperience',
      wd_work_arrangement: 'workMode',
      wd_work_auth: 'workAuthorization',
      wd_portfolio_uri: 'portfolioUrl',
      wd_pitch: 'coverNote',
      workday_otp_entry: 'emailOtp',
    },
    lever: {
      lv_person: 'fullName',
      lv_email_addr: 'email',
      lv_linkedin_href: 'linkedInUrl',
      lv_core_skills: 'skills',
      lv_education_bg: 'education',
      lv_cover_blurb: 'coverNote',
      lever_otp_entry: 'emailOtp',
    },
    servicenow: {
      sn_hr_cand_name: 'fullName',
      sn_hr_email: 'email',
      sn_hr_phone: 'phone',
      sn_hr_city_region: 'location',
      sn_hr_years_exp: 'yearsExperience',
      sn_hr_work_mode: 'workMode',
      sn_hr_visa_sponsor: 'sponsorship',
      sn_hr_linkedin: 'linkedInUrl',
      sn_hr_motivation: 'whyCompany',
      servicenow_otp_entry: 'emailOtp',
    },
    taleo: {
      'et-ef-content-ftf-FirstName': 'firstName',
      'et-ef-content-ftf-LastName': 'lastName',
      'et-ef-content-ftf-EmailAddress': 'email',
      'et-ef-content-ftf-PrimaryPhone': 'phone',
      'et-ef-content-ftf-CurrentLocation': 'location',
      'et-ef-content-ftf-AnnualSalaryExp': 'desiredSalary',
      'et-ef-content-ftf-WorkAuthSelect': 'workAuthorization',
      'et-ef-content-ftf-EducationDegree': 'education',
      taleo_otp_entry: 'emailOtp',
    },
    custom: {
      f_01: 'fullName',
      f_02: 'email',
      f_03: 'linkedInUrl',
      f_04: 'yearsExperience',
      f_05: 'skills',
      f_06: 'desiredSalary',
      f_07: 'whyCompany',
      custom_otp_entry: 'emailOtp',
    },
  };

  // memory-bank screening fixtures: intentionally unmapped required questions
  const HUMAN_INPUT_FIXTURES: Record<string, string[]> = {
    greenhouse: ['gh_q_notice_days'],
    lever: ['lv_notice_period'],
  };

  for (const [portal, expectMap] of Object.entries(EXPECTED_SLOTS)) {
    it(portal + ': every field maps to its exact canonical slot', async () => {
      const html = renderPortalHtml(portal);
      const fields = extractFormFieldsFromHtml(html);
      const result = await analyzeAndMapForm({ fields, profile: SAMPLE_PROFILE, job: { title: 'Staff Engineer', company: 'Acme' } });
      const byField = Object.fromEntries(result.mappings.map((m) => [m.fieldId, m]));
      for (const [fieldId, slot] of Object.entries(expectMap)) {
        expect(byField[fieldId], portal + ' field ' + fieldId + ' should be extracted').toBeTruthy();
        expect(byField[fieldId].matchedSlot).toBe(slot);
      }
      // no field in the portal may fall outside the expected inventory
      const inventory = [...Object.keys(expectMap), ...(HUMAN_INPUT_FIXTURES[portal] ?? [])];
      for (const fld of fields) {
        expect(inventory).toContain(fld.fieldId);
      }
      // memory-bank fixtures: required screening questions with no canonical slot must
      // route to the human-input gate (never silently filled with a wrong-slot value)
      for (const fixtureField of HUMAN_INPUT_FIXTURES[portal] ?? []) {
        const hiFields = result.humanInputRequired.map((q) => q.fieldId);
        expect(hiFields, portal + ' fixture ' + fixtureField + ' must pause for human input').toContain(fixtureField);
      }
    });
  }

  it('email vs otp disambiguation: interview-invite email is never claimed by emailOtp', async () => {
    const html = renderPortalHtml('custom');
    const fields = extractFormFieldsFromHtml(html);
    const result = await analyzeAndMapForm({ fields, profile: SAMPLE_PROFILE, job: { title: 'X', company: 'NovaAI' } });
    const byField = Object.fromEntries(result.mappings.map((m) => [m.fieldId, m]));
    expect(byField['f_02'].matchedSlot).toBe('email');
    expect(byField['f_02'].valueToFill).toBe('maya.chen@example.com');
    expect(byField['custom_otp_entry'].matchedSlot).toBe('emailOtp');
    expect(byField['custom_otp_entry'].valueToFill).toContain('DEFERRED');
  });
});
