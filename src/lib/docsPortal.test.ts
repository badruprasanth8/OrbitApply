import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain-JS server module, no type declarations
import { compileDocsPage, renderMarkdown, DIAGRAMS } from '../../server/docsServer.mjs';
import { COPILOT_CATEGORY_LIST } from './copilotCategories';

describe('docs portal compilation', () => {
  const html = compileDocsPage('http://localhost:5173');

  it('compiles to a full HTML page with the handlebars layout', () => {
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('Docs &amp; Guides');
    expect(html).toContain('docs-diagram.js');
  });

  it('embeds all 5 workflow sections with anchors matching the sub-tab categories', () => {
    for (const cat of COPILOT_CATEGORY_LIST) {
      expect(html).toContain(`id="${cat.id}"`);
      // section headings are HTML-escaped — & renders as &amp;
      expect(html).toContain(cat.label.replace(/&/g, '&amp;'));
    }
  });

  it('injects all 3 interactive diagram definitions and placeholders', () => {
    expect(html).toContain('window.DOCS_DIAGRAMS');
    for (const key of ['curation', 'extension', 'opencore']) {
      expect(html).toContain(`data-diagram="${key}"`);
      expect(DIAGRAMS[key].steps).toHaveLength(4);
      for (const step of DIAGRAMS[key].steps) {
        expect(step.label.length).toBeGreaterThan(4);
        expect(step.detail.length).toBeGreaterThan(40);
      }
    }
  });

  it('every registry example appears in the docs with a deep-link back to its sub-tab', () => {
    for (const cat of COPILOT_CATEGORY_LIST) {
      for (const chip of cat.chips) {
        expect(html).toContain(chip.label.replace(/&/g, '&amp;'));
        expect(html).toContain(`cat=${cat.id}`);
      }
    }
    expect(html).toContain('Try in Orbit AI');
    expect(html).toContain('data-copy=');
  });

  it('deep-links target the configured app origin', () => {
    expect(html).toContain('http://localhost:5173/?mode=orbitai');
    const prodHtml = compileDocsPage('');
    expect(prodHtml).toContain('href="/?mode=orbitai');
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

  it('all 5 content markdown files exist and render sections', () => {
    for (const cat of COPILOT_CATEGORY_LIST) {
      const md = readFileSync(join(__dirname, `../../docs/content/${cat.id}.md`), 'utf8');
      expect(md.length).toBeGreaterThan(200);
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
