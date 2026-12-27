import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain-JS server module, no type declarations
import { compileDocsPage, renderMarkdown, DIAGRAMS } from '../../server/docsServer.mjs';
import { COPILOT_CATEGORY_LIST } from './copilotCategories';

describe('docs portal compilation — module-segregated manual', () => {
  const html = compileDocsPage('http://localhost:5173');

  it('compiles to a full HTML page with the handlebars layout', () => {
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('docs-diagram.js');
  });

  it('renders the 6 module guide sections with stable anchors', () => {
    for (const anchor of ['setup', 'architecture', 'studio', 'ai-editor', 'jobs', 'settings']) {
      expect(html).toContain(`id="${anchor}"`);
    }
  });

  it('groups navigation into the 4 product modules', () => {
    for (const group of ['Getting Started', 'System Architecture', 'Core Modules', 'Prompt Library']) {
      expect(html).toContain(group);
    }
  });

  it('embeds all 4 interactive diagram definitions and placeholders', () => {
    expect(html).toContain('window.DOCS_DIAGRAMS');
    for (const key of ['curation', 'extension', 'pipeline', 'opencore']) {
      expect(html).toContain(`data-diagram="${key}"`);
      expect(DIAGRAMS[key].steps.length).toBeGreaterThanOrEqual(4);
      for (const step of DIAGRAMS[key].steps) {
        expect(step.label.length).toBeGreaterThan(4);
        expect(step.detail.length).toBeGreaterThan(40);
      }
    }
  });

  it('no raw markdown heading leaks into the rendered HTML', () => {
    // the leaked '#' heading was the visible parser bug — a heading rendered
    // as literal text would appear as "># Title" in the HTML output
    expect(html).not.toMatch(/>\s*# [A-Z]/);
  });

  it('renders blockquote callouts as callout boxes, not literal text', () => {
    const out = renderMarkdown('> **Note:** read this first\n');
    expect(out).toContain('callout');
    expect(out).not.toContain('&gt;');
  });

  it('every registry example appears in the prompt library with a deep-link', () => {
    for (const cat of COPILOT_CATEGORY_LIST) {
      for (const chip of cat.chips) {
        expect(html).toContain(chip.label.replace(/&/g, '&amp;'));
        expect(html).toContain(`cat=${cat.id}`);
      }
    }
    expect(html).toContain('Try in AI Editor');
    expect(html).toContain('data-copy=');
  });

  it('guardrail examples render in the prompt library', () => {
    expect(html).toContain('prompts-guardrails');
    expect(html).toContain('cat=auto');
  });

  it('deep-links target the configured app origin', () => {
    expect(html).toContain('http://localhost:5173/?mode=ai-editor');
    expect(html).toContain('id="orbitai"');
    const prodHtml = compileDocsPage('');
    expect(prodHtml).toContain('href="/?mode=ai-editor');
  });

  it('examples.json is the single registry — client chips match it exactly', () => {
    const registry = JSON.parse(readFileSync(join(__dirname, '../../docs/examples.json'), 'utf8'));
    for (const cat of COPILOT_CATEGORY_LIST) {
      expect(cat.chips.length).toBe(registry[cat.id].chips.length);
      cat.chips.forEach((chip, i) => {
        expect(chip.label).toBe(registry[cat.id].chips[i].label);
        expect(chip.prompt).toBe(registry[cat.id].chips[i].prompt);
        expect(chip.behavior).toBe(registry[cat.id].chips[i].behavior);
      });
    }
  });

  it('all 7 module content files exist and carry real content', () => {
    for (const file of [
      '01-first-time-setup', '02-system-architecture', '03-profiles-and-resume-studio',
      '04-ai-editor-subagents-and-skills', '05-jobs-directory-and-extension-fill', '06-activity-vault-and-settings',
      '07-system-tray-control-center',
    ]) {
      const md = readFileSync(join(__dirname, `../../docs/content/${file}.md`), 'utf8');
      expect(md.length, `${file} is trivially small`).toBeGreaterThan(400);
    }
  });

  it('rendered portal is free of external product metaphors', () => {
    for (const metaphor of ['Avira', 'FlowCV', 'Napkin AI', 'GitLens', 'M365', 'Agentforce']) {
      expect(html).not.toContain(metaphor);
    }
  });
});

describe('markdown subset renderer', () => {
  it('renders headings, bold, code, lists, and paragraphs', () => {
    const out = renderMarkdown('## Title\n\ntext with **bold** and `code`\n\n- item one\n- item two\n');
    expect(out).toContain('<h3>Title</h3>');
    expect(out).toContain('<strong>bold</strong>');
    expect(out).toContain('<code>code</code>');
    expect(out).toContain('<li>item one</li>');
    expect(out).toContain('<li>item two</li>');
  });

  it('renders single-# headings as headings — never leaking the raw hash', () => {
    const out = renderMarkdown('# Top Level\n');
    expect(out).toContain('<h3');
    expect(out).not.toContain('# Top Level');
  });

  it('escapes raw HTML — docs content can never inject markup', () => {
    const out = renderMarkdown('evil <script>alert(1)</script> here');
    expect(out).not.toContain('<script>');
    expect(out).toContain('&lt;script&gt;');
  });

  it('renders fenced code blocks', () => {
    const out = renderMarkdown('```\nconst x = 1;\n```\n');
    expect(out).toContain('<pre><code>const x = 1;</code></pre>');
  });
});
