import { useRef, useState } from 'react';
import { Bold, Italic, Underline, Link } from 'lucide-react';

/**
 * Inline rich-text editing for resume prose fields — the WYSIWYG contract:
 * the toolbar inserts a safe markdown-lite subset (**bold**, *italic*,
 * __underline__, [label](url)) into the plain-text value, and the parametric
 * sheet engine renders those markers as real styled spans in preview, print
 * and PDF identically. No contentEditable, no HTML injection surface — the
 * value stored in the profile stays plain text with markers.
 *
 * The toolbar appears while the field is focused (FlowCV-style inline
 * formatting) and acts on the current selection, or toggles markers at the
 * caret when nothing is selected.
 */

type Format = 'bold' | 'italic' | 'underline' | 'link';

const MARKERS: Record<Format, [string, string]> = {
  bold: ['**', '**'],
  italic: ['*', '*'],
  underline: ['__', '__'],
  link: ['[', '](https://)'],
};

function applyFormat(value: string, selStart: number, selEnd: number, format: Format): { next: string; caret: number } {
  const [open, close] = MARKERS[format];
  const before = value.slice(0, selStart);
  const sel = value.slice(selStart, selEnd);
  const after = value.slice(selEnd);
  if (!sel) {
    const next = before + open + close + after;
    return { next, caret: selStart + open.length };
  }
  // toggle off if the selection is already wrapped
  if (before.endsWith(open) && after.startsWith(close)) {
    const next = before.slice(0, -open.length) + sel + after.slice(close.length);
    return { next, caret: selStart - open.length + sel.length };
  }
  const next = before + open + sel + close + after;
  return { next, caret: selEnd + open.length + close.length };
}

const btnCls =
  'p-1 rounded text-[#475569] hover:text-[#0052CC] hover:bg-[#EBF4FF] transition-colors';

export function RichTextarea({
  value,
  onChange,
  placeholder,
  className,
  rows = 3,
  testId,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  rows?: number;
  testId?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState(false);

  const format = (f: Format) => {
    const el = ref.current;
    if (!el) return;
    const { next, caret } = applyFormat(value, el.selectionStart ?? value.length, el.selectionEnd ?? value.length, f);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  return (
    <div className="relative">
      {focused && (
        <div className="flex items-center gap-0.5 mb-1 px-1 py-0.5 rounded-md bg-white border border-[#E2E8F0] shadow-sm w-fit" data-testid={testId ? `${testId}-toolbar` : 'rich-text-toolbar'}>
          <button type="button" className={btnCls} title="Bold — wrap selection in ** **" onMouseDown={(e) => { e.preventDefault(); format('bold'); }}><Bold size={11} /></button>
          <button type="button" className={btnCls} title="Italic — wrap selection in * *" onMouseDown={(e) => { e.preventDefault(); format('italic'); }}><Italic size={11} /></button>
          <button type="button" className={btnCls} title="Underline — wrap selection in __ __" onMouseDown={(e) => { e.preventDefault(); format('underline'); }}><Underline size={11} /></button>
          <button type="button" className={btnCls} title="Link — wrap selection in [label](url)" onMouseDown={(e) => { e.preventDefault(); format('link'); }}><Link size={11} /></button>
        </div>
      )}
      <textarea
        ref={ref}
        rows={rows}
        data-testid={testId}
        className={className}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
      />
    </div>
  );
}

export function RichInput({
  value,
  onChange,
  placeholder,
  className,
  testId,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  testId?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);

  const format = (f: Format) => {
    const el = ref.current;
    if (!el) return;
    const { next, caret } = applyFormat(value, el.selectionStart ?? value.length, el.selectionEnd ?? value.length, f);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  return (
    <div className="relative flex-1">
      {focused && (
        <div className="absolute -top-7 left-0 z-10 flex items-center gap-0.5 px-1 py-0.5 rounded-md bg-white border border-[#E2E8F0] shadow-md w-fit" data-testid={testId ? `${testId}-toolbar` : 'rich-input-toolbar'}>
          <button type="button" className={btnCls} title="Bold — wrap selection in ** **" onMouseDown={(e) => { e.preventDefault(); format('bold'); }}><Bold size={11} /></button>
          <button type="button" className={btnCls} title="Italic — wrap selection in * *" onMouseDown={(e) => { e.preventDefault(); format('italic'); }}><Italic size={11} /></button>
          <button type="button" className={btnCls} title="Underline — wrap selection in __ __" onMouseDown={(e) => { e.preventDefault(); format('underline'); }}><Underline size={11} /></button>
          <button type="button" className={btnCls} title="Link — wrap selection in [label](url)" onMouseDown={(e) => { e.preventDefault(); format('link'); }}><Link size={11} /></button>
        </div>
      )}
      <input
        ref={ref}
        data-testid={testId}
        className={className}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
      />
    </div>
  );
}
