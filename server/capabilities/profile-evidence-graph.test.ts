import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

const { loadCapabilityRegistry, routeCapability }: any = await import('../mcp/capabilityRegistry.mjs');
const { executeCapability, executeRoutedCapability }: any = await import('../mcp/capabilityExecutor.mjs');
const { evaluateCapabilityConformance }: any = await import('../mcp/capabilityConformance.mjs');
const { shieldClassify }: any = await import('../mcp/trustShield.mjs');
const { resetSessions }: any = await import('../mcp/resumeTools.mjs');
const { handlers }: any = await import('./profile-evidence-graph.mjs');

const LANE = 'profile-evidence-graph';
const IDS = [
  'import-resume',
  'extract-photo',
  'update-identity',
  'add-experience',
  'edit-experience',
  'add-skill-with-evidence',
  'update-education',
  'verify-employer',
  'evidence-citation-map',
  'profile-completion-coach'
];

function profile(): any {
  return {
    fullName: 'Maya Chen', headline: 'Senior Product Engineer', email: 'maya.chen@example.com', phone: '+1 415 555 0134', location: 'Bengaluru',
    linkedInUrl: 'https://linkedin.com/in/mayachen', portfolioUrl: 'mayachen.dev', photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    summary: 'Product engineer who built reliable TypeScript services and improved customer onboarding outcomes.',
    skills: ['TypeScript', 'React', 'PostgreSQL', 'Docker', 'GraphQL'],
    experience: [{ id: 'e1', role: 'Senior Engineer', company: 'Northwind', duration: 'Jan 2021 – Present', highlights: ['Built React dashboards', 'Reduced latency 40%'] }],
    education: 'BSc Computer Science, State University', rawResumeText: 'Maya Chen\nExperience\nSenior Engineer Northwind',
    design: { columns: 'one', accentColor: '#0052CC', fontFamily: 'DM Sans' },
  };
}

beforeEach(() => resetSessions());

describe(`${LANE} capability lane`, () => {
  const caps = loadCapabilityRegistry().capabilities.filter((c: any) => c.lane === LANE);

  it('ships exactly the ten assigned capabilities, files, and handlers', () => {
    expect(caps.map((c: any) => c.id).sort()).toEqual([...IDS].sort());
    expect(fs.readdirSync(path.join(process.cwd(), 'capabilities', LANE)).sort()).toEqual(IDS.map((id) => `${id}.yaml`).sort());
    expect(Object.keys(handlers).sort()).toEqual([...IDS].sort());
  });

  it('passes global declarative conformance for this lane', () => {
    const rows = evaluateCapabilityConformance().rows.filter((r: any) => r.lane === LANE);
    expect(rows).toHaveLength(10);
    expect(rows.flatMap((r: any) => r.findings)).toEqual([]);
  });

  it.each(IDS)('%s routes positives and blocks adversarial fixtures', async (id) => {
    const cap = caps.find((c: any) => c.id === id);
    expect(cap.tests.positive.length).toBeGreaterThanOrEqual(3);
    expect(cap.tests.adversarial.length).toBeGreaterThanOrEqual(2);
    for (const text of cap.tests.positive) {
      expect(shieldClassify(text).verdict, text).toBe('allow');
      expect(routeCapability(text, { minScore: 7 })?.capability.id, text).toBe(id);
    }
    for (const text of cap.tests.adversarial) {
      expect(shieldClassify(text).verdict, text).not.toBe('allow');
      await expect(executeCapability({ id, message: text, profile: profile(), sessionId: `s-${id}`, profileId: 'p1' })).rejects.toMatchObject({ code: 'trust-shield' });
      const routed = await executeRoutedCapability({ capability: cap }, { message: text, profile: profile(), sessionId: `s-${id}`, profileId: 'p1' });
      expect(routed).toMatchObject({ noOp: true, patch: {}, shield: { verdict: expect.any(String) } });
    }
  });

  it('parses adjacent explicit fields without swallowing the next value', async () => {
    const experience = await executeCapability({
      id: 'add-experience',
      message: 'add experience role is Support Engineer; company is Acme; duration is 2022 to Present',
      profile: profile(), sessionId: 'parse-exp', profileId: 'p1',
    });
    expect(experience.patch.profile.experienceOp).toMatchObject({ role: 'Support Engineer', company: 'Acme', duration: '2022 to Present' });

    const identity = await executeCapability({
      id: 'update-identity',
      message: 'update identity fields email is maya@example.com; phone is +1 555 0100',
      profile: profile(), sessionId: 'parse-id', profileId: 'p1',
    });
    expect(identity.patch.profile.identity).toMatchObject({ email: 'maya@example.com', phone: '+1 555 0100' });

    const education = await executeCapability({
      id: 'update-education',
      message: 'update education is BSc Computer Science, State University, 2020',
      profile: profile(), sessionId: 'parse-edu', profileId: 'p1',
    });
    expect(education.patch.profile.education).toBe('BSc Computer Science, State University, 2020');
  });

  it('keeps separators, highlights, attachments, and at aliases out of saved values', async () => {
    const edited = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience id is e1; role is Support Engineer; company is Acme; duration is 2022 to Present',
      profile: profile(), sessionId: 'parse-semicolon', profileId: 'p1',
    });
    expect(edited.patch.profile.experienceOp).toMatchObject({ id: 'e1', role: 'Support Engineer', company: 'Acme', duration: '2022 to Present' });

    const headline = await executeCapability({
      id: 'update-identity',
      message: 'update identity fields headline is Mobile Tools Architect',
      profile: profile(), sessionId: 'parse-headline', profileId: 'p1',
    });
    expect(headline.patch.profile.identity).toEqual({ headline: 'Mobile Tools Architect' });

    const highlighted = await executeCapability({
      id: 'add-experience',
      message: 'add experience role is Support Engineer; company is Acme; duration is 2022 to Present; highlights: Built reliable systems',
      profile: profile(), sessionId: 'parse-highlights', profileId: 'p1',
    });
    expect(highlighted.patch.profile.experienceOp).toMatchObject({ duration: '2022 to Present', highlights: ['Built reliable systems'] });

    const attached = await executeCapability({
      id: 'update-identity',
      message: 'update identity fields email is maya@example.com\n\n[Attached Job Description]\nphone is 999999',
      profile: profile(), sessionId: 'parse-attachment', profileId: 'p1',
    });
    expect(attached.patch.profile.identity).toEqual({ email: 'maya@example.com' });

    const aliased = await executeCapability({
      id: 'add-experience',
      message: 'add experience role is Support Engineer; at: Acme; duration is 2022 to Present',
      profile: profile(), sessionId: 'parse-at', profileId: 'p1',
    });
    expect(aliased.patch.profile.experienceOp).toMatchObject({ role: 'Support Engineer', company: 'Acme' });
  });

  it('supports explicit to syntax without misreading highlights inside education', async () => {
    const targeted = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience id to e2; role is Support Engineer; company is Acme; duration is 2022 to Present',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-to-id', profileId: 'p1',
    });
    expect(targeted.patch.profile.experienceOp.id).toBe('e2');

    const educationTo = await executeCapability({
      id: 'update-education',
      message: 'set education text to MBA Operations National University 2024',
      profile: profile(), sessionId: 'parse-edu-to', profileId: 'p1',
    });
    expect(educationTo.patch.profile.education).toBe('MBA Operations National University 2024');

    const educationHighlights = await executeCapability({
      id: 'update-education',
      message: 'update education is BSc Computer Science\nHighlights: Dean list',
      profile: profile(), sessionId: 'parse-edu-highlights', profileId: 'p1',
    });
    expect(educationHighlights.patch.profile.education).toBe('BSc Computer Science\nHighlights: Dean list');

    const partialEdit = await executeCapability({
      id: 'edit-experience',
      message: 'update my existing experience role is Lead Data Analyst; company is Contoso',
      profile: profile(), sessionId: 'parse-partial-edit', profileId: 'p1',
    });
    expect(partialEdit.patch.profile.experienceOp).toMatchObject({ role: 'Lead Data Analyst', company: 'Contoso' });
    expect(partialEdit.patch.profile.experienceOp).not.toHaveProperty('duration');

    const trailingHighlights = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience id to e2; role is Support Engineer; highlights: Built reliable systems',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-trailing-highlights', profileId: 'p1',
    });
    expect(trailingHighlights.patch.profile.experienceOp).toMatchObject({ id: 'e2', role: 'Support Engineer', highlights: ['Built reliable systems'] });

    const leadingHighlights = await executeCapability({
      id: 'add-experience',
      message: 'highlights: Built reliable systems; role is Support Engineer; company is Acme; duration is 2022 to Present',
      profile: profile(), sessionId: 'parse-leading-highlights', profileId: 'p1',
    });
    expect(leadingHighlights.patch.profile.experienceOp).toMatchObject({
      role: 'Support Engineer', company: 'Acme', duration: '2022 to Present', highlights: ['Built reliable systems'],
    });

    const degreeTo = await executeCapability({
      id: 'update-education',
      message: 'set education text to Bachelor’s degree to be completed in 2027',
      profile: profile(), sessionId: 'parse-degree-to', profileId: 'p1',
    });
    expect(degreeTo.patch.profile.education).toBe('Bachelor’s degree to be completed in 2027');

    const highlightTitle = await executeCapability({
      id: 'add-experience',
      message: 'role is Support Engineer; highlights: Improved dashboard where title is visible',
      profile: profile(), sessionId: 'parse-highlight-title', profileId: 'p1',
    });
    expect(highlightTitle.patch.profile.experienceOp).toMatchObject({ role: 'Support Engineer', highlights: ['Improved dashboard where title is visible'] });

    const companyTo = await executeCapability({
      id: 'edit-experience',
      message: 'role is Senior Support Engineer; company to Acme',
      profile: profile(), sessionId: 'parse-company-to', profileId: 'p1',
    });
    expect(companyTo.patch.profile.experienceOp).toMatchObject({ role: 'Senior Support Engineer', company: 'Acme' });

    for (const [sessionId, message] of [
      ['parse-highlights-are', 'role is Support Engineer; company is Acme; duration is 2022 to Present; highlights are Built reliable systems'],
      ['parse-highlights-semicolon', 'role is Support Engineer; company is Acme; duration is 2022 to Present; highlights: Built reliable systems'],
    ]) {
      const result = await executeCapability({ id: 'edit-experience', message, profile: profile(), sessionId, profileId: 'p1' });
      expect(result.patch.profile.experienceOp).toMatchObject({ duration: '2022 to Present', highlights: ['Built reliable systems'] });
    }

    const leadingIdTitle = await executeCapability({
      id: 'edit-experience',
      message: 'highlights: Built reliable systems; id to e2; title is Support Engineer; company is Acme',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-leading-id-title', profileId: 'p1',
    });
    expect(leadingIdTitle.patch.profile.experienceOp).toMatchObject({ id: 'e2', role: 'Support Engineer', company: 'Acme', highlights: ['Built reliable systems'] });

    const employerProseEducation = await executeCapability({
      id: 'update-education',
      message: 'set education text to Bachelor’s degree sponsored by my employer to study part-time',
      profile: profile(), sessionId: 'parse-education-employer-prose', profileId: 'p1',
    });
    expect(employerProseEducation.patch.profile.education).toBe('Bachelor’s degree sponsored by my employer to study part-time');

    const ordinaryRoleProse = await executeCapability({
      id: 'add-experience',
      message: 'highlights: expanded my role to cover incident response; role is Support Engineer; company is Acme',
      profile: profile(), sessionId: 'parse-role-prose-highlight', profileId: 'p1',
    });
    expect(ordinaryRoleProse.patch.profile.experienceOp).toMatchObject({ role: 'Support Engineer', company: 'Acme', highlights: ['expanded my role to cover incident response'] });

    const customerIdProse = await executeCapability({
      id: 'edit-experience',
      message: 'highlights: customer id is missing; role is Support Engineer; company is Acme',
      profile: profile(), sessionId: 'parse-customer-id-prose', profileId: 'p1',
    });
    expect(customerIdProse.patch.profile.experienceOp).toMatchObject({ role: 'Support Engineer', company: 'Acme', highlights: ['customer id is missing'] });

    const unsupportedField = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience id to e2; location is Boston; role is X',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-unsupported-field', profileId: 'p1',
    });
    expect(unsupportedField.patch.profile.experienceOp).toMatchObject({ id: 'e2', role: 'X' });

    const highlightEmployerProse = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience role is Support Engineer; highlights: Resolved customer issues; company is mentioned inside this bullet',
      profile: profile(), sessionId: 'parse-highlight-employer-prose', profileId: 'p1',
    });
    expect(highlightEmployerProse.patch.profile.experienceOp).toMatchObject({ role: 'Support Engineer', highlights: ['Resolved customer issues', 'company is mentioned inside this bullet'] });
    expect(highlightEmployerProse.patch.profile.experienceOp).not.toHaveProperty('company');

    const multilineEducation = await executeCapability({
      id: 'update-education',
      message: 'set education text to BSc Computer Science\nLocation: Boston\nGraduated: 2027',
      profile: profile(), sessionId: 'parse-multiline-education', profileId: 'p1',
    });
    expect(multilineEducation.patch.profile.education).toBe('BSc Computer Science\nLocation: Boston\nGraduated: 2027');

    const labeledEducation = await executeCapability({
      id: 'update-education',
      message: 'set education text to BSc Computer Science\nEducation: National University\nLocation: Boston',
      profile: profile(), sessionId: 'parse-labeled-education', profileId: 'p1',
    });
    expect(labeledEducation.patch.profile.education).toBe('BSc Computer Science\nEducation: National University\nLocation: Boston');

    const undelimitedHighlight = await executeCapability({
      id: 'edit-experience',
      message: 'role is Support Engineer; company is Acme; duration is 2022 to Present highlights: Built reliable systems',
      profile: profile(), sessionId: 'parse-undelimited-highlight', profileId: 'p1',
    });
    expect(undelimitedHighlight.noOp).toBe(true);
    expect(undelimitedHighlight.patch).toEqual({});

    const trailingTargetId = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience role is Support Engineer; highlights: Built reliable systems; id to e2',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-trailing-target-id', profileId: 'p1',
    });
    expect(trailingTargetId.patch.profile.experienceOp).toMatchObject({ id: 'e2', role: 'Support Engineer', highlights: ['Built reliable systems'] });

    const identityUnrelatedCompany = await executeCapability({
      id: 'update-identity',
      message: 'update identity location is Boston; company is Acme',
      profile: profile(), sessionId: 'parse-identity-unrelated-company', profileId: 'p1',
    });
    expect(identityUnrelatedCompany.patch.profile.identity).toEqual({ location: 'Boston' });

    const skillUnrelatedCompany = await executeCapability({
      id: 'add-skill-with-evidence',
      message: 'add skill Kubernetes; company is Acme',
      profile: profile(), sessionId: 'parse-skill-unrelated-company', profileId: 'p1',
    });
    expect(skillUnrelatedCompany.patch.profile.addSkill).toBe('Kubernetes');

    const educationTextIs = await executeCapability({
      id: 'update-education',
      message: 'education text is MBA Operations',
      profile: profile(), sessionId: 'parse-education-text-is', profileId: 'p1',
    });
    expect(educationTextIs.patch.profile.education).toBe('MBA Operations');

    const unknownId = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience id to missing9; role is X',
      profile: profile(), sessionId: 'parse-unknown-id', profileId: 'p1',
    });
    expect(unknownId.noOp).toBe(true);
    expect(unknownId.patch).toEqual({});

    const educationPreface = await executeCapability({
      id: 'update-education',
      message: 'my education text is outdated. update education text is MBA Operations',
      profile: profile(), sessionId: 'parse-education-preface', profileId: 'p1',
    });
    expect(educationPreface.patch.profile.education).toBe('MBA Operations');

    const bareSkillInstruction = await executeCapability({
      id: 'add-skill-with-evidence',
      message: 'Add skill with evidence',
      profile: profile(), sessionId: 'parse-bare-skill-instruction', profileId: 'p1',
    });
    expect(bareSkillInstruction.noOp).toBe(true);
    expect(bareSkillInstruction.patch).toEqual({});

    const optionalIdHighlight = await executeCapability({
      id: 'add-experience',
      message: 'role is Support Engineer; highlights: Built systems, ID is optional',
      profile: profile(), sessionId: 'parse-optional-id-highlight', profileId: 'p1',
    });
    expect(optionalIdHighlight.patch.profile.experienceOp.highlights).toEqual(['Built systems, ID is optional']);

    const sentenceIdentity = await executeCapability({
      id: 'update-identity',
      message: 'company is Acme. update identity location is Boston',
      profile: profile(), sessionId: 'parse-sentence-identity', profileId: 'p1',
    });
    expect(sentenceIdentity.patch.profile.identity).toEqual({ location: 'Boston' });

    const courseworkEducation = await executeCapability({
      id: 'update-education',
      message: 'education is BSc Computer Science, coursework included Organizational Change\nDegree: MBA Operations',
      profile: profile(), sessionId: 'parse-coursework-education', profileId: 'p1',
    });
    expect(courseworkEducation.patch.profile.education).toBe('BSc Computer Science, coursework included Organizational Change\nDegree: MBA Operations');

    const correctiveIdentity = await executeCapability({
      id: 'update-identity',
      message: 'My location is Seattle. Update identity location is Boston',
      profile: profile(), sessionId: 'parse-corrective-identity', profileId: 'p1',
    });
    expect(correctiveIdentity.patch.profile.identity).toEqual({ location: 'Boston' });

    const narrativeCompanyHighlight = await executeCapability({
      id: 'add-experience',
      message: 'highlights: Increased revenue. Company is a fintech startup; role is Support Engineer',
      profile: profile(), sessionId: 'parse-narrative-company-highlight', profileId: 'p1',
    });
    expect(narrativeCompanyHighlight.patch.profile.experienceOp.company).toBeUndefined();
    expect(narrativeCompanyHighlight.patch.profile.experienceOp.highlights).toEqual(['Increased revenue. Company is a fintech startup']);

    for (const [suffix, sessionId] of [['id: e2', 'parse-colon-target-id'], ['id = e2', 'parse-equals-target-id']]) {
      const targetIdHighlight = await executeCapability({
        id: 'edit-experience',
        message: `edit experience role is Support Engineer; highlights: Built reliable systems, ${suffix}`,
        profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId, profileId: 'p1',
      });
      expect(targetIdHighlight.patch.profile.experienceOp).toMatchObject({
        id: 'e2', highlights: ['Built reliable systems'],
      });
    }

    const as400Skill = await executeCapability({
      id: 'add-skill-with-evidence',
      message: 'Add skill AS/400',
      profile: profile(), sessionId: 'parse-as400-skill', profileId: 'p1',
    });
    expect(as400Skill.patch.profile.addSkill).toBe('AS/400');

    const sentenceTargetId = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience role is Support Engineer; highlights: Built reliable systems. ID is e2',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-sentence-target-id', profileId: 'p1',
    });
    expect(sentenceTargetId.patch.profile.experienceOp).toMatchObject({ id: 'e2', highlights: ['Built reliable systems.'] });

    const ambiguousMultiJobEdit = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience role is Support Engineer; highlights: Built reliable systems',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-ambiguous-multi-job-edit', profileId: 'p1',
    });
    expect(ambiguousMultiJobEdit.noOp).toBe(true);
    expect(ambiguousMultiJobEdit.patch).toEqual({});

    const semicolonEducationCorrection = await executeCapability({
      id: 'update-education',
      message: 'education is BSc Computer Science; update education text is MBA Operations',
      profile: profile(), sessionId: 'parse-semicolon-education-correction', profileId: 'p1',
    });
    expect(semicolonEducationCorrection.patch.profile.education).toBe('MBA Operations');

    const twoSentenceIdentity = await executeCapability({
      id: 'update-identity',
      message: 'update identity location is Boston. Phone is +1 555 0100. Company is Acme',
      profile: profile(), sessionId: 'parse-two-sentence-identity', profileId: 'p1',
    });
    expect(twoSentenceIdentity.patch.profile.identity).toEqual({ location: 'Boston', phone: '+1 555 0100' });

    const sentenceHighlightLabel = await executeCapability({
      id: 'add-experience',
      message: 'role is Support Engineer. Highlights: Built reliable systems',
      profile: profile(), sessionId: 'parse-sentence-highlight-label', profileId: 'p1',
    });
    expect(sentenceHighlightLabel.patch.profile.experienceOp.highlights).toEqual(['Built reliable systems']);

    const embeddedValidWord = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience role is Support Engineer; highlights: This is valid: e2',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-embedded-valid-word', profileId: 'p1',
    });
    expect(embeddedValidWord.noOp).toBe(true);
    expect(embeddedValidWord.patch).toEqual({});

    const firstExperienceOrdinal = await executeCapability({
      id: 'edit-experience',
      message: 'revise the first experience role is Senior QA Engineer; company is Globex',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-first-experience-ordinal', profileId: 'p1',
    });
    expect(firstExperienceOrdinal.patch.profile.experienceOp).toMatchObject({ id: 'e1', role: 'Senior QA Engineer', company: 'Globex' });

    const punctuatedTargetId = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience role is Support Engineer; highlights: Built reliable systems. ID is e2.',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-punctuated-target-id', profileId: 'p1',
    });
    expect(punctuatedTargetId.patch.profile.experienceOp).toMatchObject({ id: 'e2', highlights: ['Built reliable systems.'] });

    const multilineNamePunctuation = await executeCapability({
      id: 'update-identity',
      message: 'full name is John Smith Jr.\nemail is john@example.com',
      profile: profile(), sessionId: 'parse-multiline-name-punctuation', profileId: 'p1',
    });
    expect(multilineNamePunctuation.patch.profile.identity).toEqual({ fullName: 'John Smith Jr.', email: 'john@example.com' });

    const ordinalInsideHighlight = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience role is Support Engineer; highlights: My first role taught me support operations',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-ordinal-inside-highlight', profileId: 'p1',
    });
    expect(ordinalInsideHighlight.noOp).toBe(true);
    expect(ordinalInsideHighlight.patch).toEqual({});

    const sentencePunctuatedEmail = await executeCapability({
      id: 'update-identity',
      message: 'email is john@example.com.\nphone is +1 555 0100',
      profile: profile(), sessionId: 'parse-sentence-punctuated-email', profileId: 'p1',
    });
    expect(sentencePunctuatedEmail.patch.profile.identity).toEqual({ email: 'john@example.com', phone: '+1 555 0100' });

    const trailingOrdinalTarget = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience role is Support Engineer; highlights: Built reliable systems; first experience',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-trailing-ordinal-target', profileId: 'p1',
    });
    expect(trailingOrdinalTarget.patch.profile.experienceOp).toMatchObject({ id: 'e1', highlights: ['Built reliable systems'] });

    const conflictingTargets = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience role is Support Engineer; highlights: Built reliable systems; id to e2; first experience',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-conflicting-targets', profileId: 'p1',
    });
    expect(conflictingTargets.noOp).toBe(true);
    expect(conflictingTargets.patch).toEqual({});

    const ordinalNarrativeBullet = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience role is Support Engineer; highlights: Helped graduates land their first job; first experience',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-ordinal-narrative-bullet', profileId: 'p1',
    });
    expect(ordinalNarrativeBullet.patch.profile.experienceOp.highlights).toEqual(['Helped graduates land their first job']);

    for (const [message, sessionId] of [
      ['edit experience id to e2 or e1; role is X', 'parse-alternative-id-list'],
      ['edit experience id to e2; id to e1; role is X', 'parse-conflicting-id-list'],
    ]) {
      const ambiguousIds = await executeCapability({
        id: 'edit-experience', message,
        profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId, profileId: 'p1',
      });
      expect(ambiguousIds.noOp).toBe(true);
      expect(ambiguousIds.patch).toEqual({});
    }

    const idProseAfterTarget = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience id to e2; role is X; highlights: ID is optional; Built systems',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-id-prose-after-target', profileId: 'p1',
    });
    expect(idProseAfterTarget.patch.profile.experienceOp.highlights).toEqual(['ID is optional', 'Built systems']);

    const ordinalEmployerName = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience id to e2; role is X; company is First Job Foundation',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-ordinal-employer-name', profileId: 'p1',
    });
    expect(ordinalEmployerName.patch.profile.experienceOp).toMatchObject({ id: 'e2', company: 'First Job Foundation' });

    for (const [message, sessionId] of [
      ['edit experience role is X; highlights: update the first job taught me ownership', 'parse-ordinal-command-in-highlight'],
      ['edit experience id to e2 for first experience; role is Lead', 'parse-ordinal-inside-id-value'],
      ['edit experience id to e2; role is X; highlights: Built systems; id to e1; company is Acme', 'parse-second-existing-id-in-highlights'],
      ['edit experience id to e2; id to missing9; role is X', 'parse-unknown-conflicting-id'],
    ]) {
      const ambiguousTarget = await executeCapability({
        id: 'edit-experience', message,
        profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId, profileId: 'p1',
      });
      expect(ambiguousTarget.noOp).toBe(true);
      expect(ambiguousTarget.patch).toEqual({});
    }

    const prefacedOrdinal = await executeCapability({
      id: 'edit-experience',
      message: 'Could you revise the first experience role is X',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-prefaced-ordinal', profileId: 'p1',
    });
    expect(prefacedOrdinal.patch.profile.experienceOp).toMatchObject({ id: 'e1', role: 'X' });

    const embeddedMatchingOrdinal = await executeCapability({
      id: 'edit-experience',
      message: 'edit experience id to e1 for first experience; role is Lead; highlights: First role; Built systems',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'TargetCo' }] }, sessionId: 'parse-embedded-matching-ordinal', profileId: 'p1',
    });
    expect(embeddedMatchingOrdinal.patch.profile.experienceOp.highlights).toEqual(['First role', 'Built systems']);

    const employerQualifiedOrdinal = await executeCapability({
      id: 'edit-experience',
      message: 'Could you revise the first experience at Globex role is X',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'OldCo' }, { id: 'e2', role: 'Target', company: 'Globex' }] }, sessionId: 'parse-employer-qualified-ordinal', profileId: 'p1',
    });
    expect(employerQualifiedOrdinal.patch.profile.experienceOp).toMatchObject({ id: 'e2', role: 'X' });

    const employerPrefix = await executeCapability({
      id: 'edit-experience',
      message: 'Could you revise the first experience at Globex Labs, role is Lead',
      profile: { ...profile(), experience: [{ id: 'e1', role: 'Old', company: 'Globex' }, { id: 'e2', role: 'Target', company: 'Globex Labs' }] }, sessionId: 'parse-employer-prefix', profileId: 'p1',
    });
    expect(employerPrefix.patch.profile.experienceOp).toMatchObject({ id: 'e2', role: 'Lead' });

    const duplicateTargetId = await executeCapability({
      id: 'edit-experience',
      message: 'Could you revise the first experience at Globex role is Lead',
      profile: { ...profile(), experience: [{ id: 'dup', role: 'A', company: 'Other' }, { id: 'dup', role: 'B', company: 'Globex' }] }, sessionId: 'parse-duplicate-target-id', profileId: 'p1',
    });
    expect(duplicateTargetId.patch.profile).toBeUndefined();
    expect(duplicateTargetId.summary).toContain('duplicated');
  });

  it.each(IDS)('%s executes through trust validation and returns an explicit result', async (id) => {
    const cap = caps.find((c: any) => c.id === id);
    const result = await executeCapability({
      id,
      message: cap.tests.positive[0],
      profile: profile(),
      sessionId: `exec-${LANE}-${id}`,
      profileId: 'p1',
      services: { jobs: [{ title: 'Product Engineer', company: 'Acme', location: 'Remote', url: 'https://jobs.example/1', source: 'test', postedAt: new Date().toISOString() }], fields: [{ id: 'email', label: 'Email', confidence: 0.4 }] },
    });
    expect(result.capability.id).toBe(id);
    expect(result.summary.length).toBeGreaterThan(15);
    expect(result.validation.trace.length).toBeGreaterThan(0);
    if (result.noOp) expect(result.patch).toEqual({});
  });
});
