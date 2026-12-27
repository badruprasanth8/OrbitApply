import { useMemo, useRef, useState } from 'react';
import { MapPin, Search, X, ExternalLink, Plus } from 'lucide-react';
import { REMOTE_OPTIONS, WORK_MODES } from '../lib/hiringHubs';
import { searchCities, type CityEntry } from '../lib/cityIndex';

/**
 * Search-first location picker — replaces the old 3D globe. The user types
 * any city (large built-in index + free-text custom entries), multi-selects
 * locations as removable chips, and gets direct job-board search links per
 * selected location so they can verify the market themselves in one click.
 */

function jobBoardLinks(role: string, location: string): Array<{ label: string; url: string }> {
  const q = encodeURIComponent(role || 'software engineer');
  const loc = encodeURIComponent(location);
  return [
    { label: 'LinkedIn', url: `https://www.linkedin.com/jobs/search/?keywords=${q}&location=${loc}` },
    { label: 'Indeed', url: `https://www.indeed.com/jobs?q=${q}&l=${loc}` },
    { label: 'Naukri', url: `https://www.naukri.com/${(role || 'software-engineer').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-jobs-in-${location.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` },
    { label: 'Google Jobs', url: `https://www.google.com/search?q=${q}+jobs+in+${loc}&ibp=htl;jobs` },
  ];
}

export function LocationSearchPicker({
  selectedLocations,
  workModes,
  targetRole,
  onChange,
}: {
  selectedLocations: string[];
  workModes: string[];
  /** current target role/headline — used to build direct job-board links */
  targetRole?: string;
  onChange: (patch: { preferredLocations?: string[]; workModes?: string[] }) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selected = new Set(selectedLocations);

  const suggestions = useMemo(() => {
    if (!query.trim()) return [];
    return searchCities(query, 8).filter((c) => !selected.has(c.city));
  }, [query, selectedLocations]);

  const exactMatch = suggestions.some(
    (c) => c.city.toLowerCase() === query.trim().toLowerCase()
  );
  const customValue = query.trim();
  const showCustom = customValue.length >= 2 && !exactMatch && !selected.has(customValue);

  /** normalize casing for locations typed all-lowercase or ALL-CAPS —
   *  "mountain view" → "Mountain View"; mixed-case input is kept as typed */
  const canonicalize = (loc: string): string => {
    const t = loc.trim();
    if (t.length < 2) return t;
    if (t !== t.toLowerCase() && t !== t.toUpperCase()) return t; // mixed case — respect the user
    return t.toLowerCase().replace(/(?:^|\s|\(|-)([a-z])/g, (m) => m.toUpperCase());
  };

  const addLocation = (loc: string) => {
    const canonical = canonicalize(loc);
    if (selected.has(canonical) || selected.has(loc)) return;
    onChange({ preferredLocations: [...selectedLocations, canonical] });
    setQuery('');
    setHighlightIdx(0);
    inputRef.current?.focus();
  };

  // flat keyboard-navigable option list: city suggestions then the custom entry
  const optionCount = suggestions.length + (showCustom ? 1 : 0);
  const pickOption = (idx: number) => {
    if (idx < suggestions.length) addLocation(suggestions[idx].city);
    else if (showCustom) addLocation(customValue);
  };

  const removeLocation = (loc: string) => {
    onChange({ preferredLocations: selectedLocations.filter((l) => l !== loc) });
  };

  const toggleLocation = (loc: string) => {
    if (selected.has(loc)) removeLocation(loc);
    else addLocation(loc);
  };

  const toggleWorkMode = (mode: string) => {
    const next = new Set(workModes);
    if (next.has(mode)) next.delete(mode);
    else next.add(mode);
    onChange({ workModes: [...next] });
  };

  // popular quick-picks shown when the search box is empty
  const quickPicks = useMemo(() => searchCities('', 0, true).slice(0, 10), []);

  return (
    <div data-testid="location-search-picker" className="surface-card p-5 space-y-4">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg bg-[#EBF4FF] text-[#0052CC] flex items-center justify-center shrink-0">
          <MapPin size={15} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[#0F172A]">Where would you like to apply?</div>
          <div className="text-[11px] text-[#475569]">Search any city — multi-select any combination</div>
        </div>
        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[#EBF4FF] text-[#0052CC]" data-testid="location-selection-count">
          {selectedLocations.length} selected
        </span>
      </div>

      {/* search input with suggestion dropdown */}
      <div className="relative">
        <div className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 focus-within:border-[#0052CC] focus-within:shadow-[0_0_0_2px_rgba(0,82,204,0.12)] transition-all">
          <Search size={14} className="text-[#94A3B8] shrink-0" />
          <input
            ref={inputRef}
            data-testid="location-search-input"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setOpen(true); setHighlightIdx(0); }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (optionCount > 0) pickOption(Math.min(highlightIdx, optionCount - 1));
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setOpen(true);
                setHighlightIdx((i) => Math.min(optionCount - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlightIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Escape') {
                setOpen(false);
              }
            }}
            role="combobox"
            aria-expanded={open && optionCount > 0}
            aria-controls="location-suggestions-listbox"
            aria-activedescendant={optionCount > 0 ? `location-option-${Math.min(highlightIdx, optionCount - 1)}` : undefined}
            placeholder="Type a city — e.g. Bengaluru, Austin, Amsterdam…"
            className="flex-1 min-w-0 text-sm text-[#0F172A] placeholder:text-[#94A3B8] outline-none bg-transparent"
          />
        </div>

        {open && query.trim().length > 0 && (suggestions.length > 0 || showCustom) && (
          <div data-testid="location-suggestions" id="location-suggestions-listbox" role="listbox" className="absolute z-20 left-0 right-0 mt-1 rounded-lg border border-[#E2E8F0] bg-white shadow-lg overflow-hidden">
            {suggestions.map((c: CityEntry, idx: number) => (
              <button
                key={`${c.city}|${c.country}`}
                id={`location-option-${idx}`}
                role="option"
                aria-selected={idx === highlightIdx}
                data-testid={`suggestion-${c.city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                onMouseDown={(e) => { e.preventDefault(); addLocation(c.city); }}
                onMouseEnter={() => setHighlightIdx(idx)}
                className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ${idx === highlightIdx ? 'bg-[#EBF4FF]' : 'hover:bg-[#EBF4FF]/60'}`}
              >
                <MapPin size={12} className={c.region === 'india' ? 'text-[#10B981]' : 'text-[#0052CC]'} />
                <span className="text-sm text-[#0F172A] font-medium">{c.city}</span>
                <span className="text-[11px] text-[#64748B]">{c.country}</span>
              </button>
            ))}
            {showCustom && (
              <button
                id={`location-option-${suggestions.length}`}
                role="option"
                aria-selected={highlightIdx === suggestions.length}
                data-testid="suggestion-custom"
                onMouseDown={(e) => { e.preventDefault(); addLocation(customValue); }}
                onMouseEnter={() => setHighlightIdx(suggestions.length)}
                className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors border-t border-[#F1F3F5] ${highlightIdx === suggestions.length ? 'bg-[#EBF4FF]' : 'hover:bg-[#EBF4FF]/60'}`}
              >
                <Plus size={12} className="text-[#0052CC]" />
                <span className="text-sm text-[#0052CC] font-medium">Add “{customValue}”</span>
                <span className="text-[11px] text-[#64748B]">custom location</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* quick picks when nothing searched yet */}
      {selectedLocations.length === 0 && query.trim().length === 0 && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="location-quick-picks">
          <span className="text-[11px] text-[#475569] font-medium mr-1">Popular:</span>
          {quickPicks.map((c) => (
            <button
              key={c.city}
              data-testid={`quickpick-${c.city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
              onClick={() => addLocation(c.city)}
              className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white text-[#475569] border border-[#E2E8F0] hover:border-[#0052CC]/40 hover:text-[#0052CC] transition-all"
            >
              {c.city}
            </button>
          ))}
        </div>
      )}

      {/* selected chips with per-location job-board links */}
      {selectedLocations.length > 0 && (
        <div className="space-y-2" data-testid="selected-locations">
          {selectedLocations.map((loc) => {
            const isRemote = (REMOTE_OPTIONS as readonly string[]).includes(loc);
            return (
              <div key={loc} className="flex items-center gap-2 flex-wrap rounded-md border border-[#E2E8F0] bg-[#FAFBFC] px-3 py-2" data-testid={`selected-location-${loc.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                  <MapPin size={11} className="text-[#0052CC]" />
                  {loc}
                </span>
                <button
                  data-testid={`remove-location-${loc.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                  onClick={() => removeLocation(loc)}
                  className="w-4 h-4 rounded-full text-[#94A3B8] hover:text-[#E11D48] hover:bg-[#FEF2F2] flex items-center justify-center transition-colors"
                  title={`Remove ${loc}`}
                >
                  <X size={10} />
                </button>
                {!isRemote && (
                  <span className="flex items-center gap-1 ml-auto flex-wrap">
                    <span className="text-[10px] text-[#64748B] mr-0.5">verify market:</span>
                    {jobBoardLinks(targetRole ?? '', loc).map((l) => (
                      <a
                        key={l.label}
                        data-testid={`joblink-${l.label.toLowerCase().replace(/\s+/g, '-')}-${loc.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                        href={l.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-medium text-[#0052CC] bg-[#EBF4FF] hover:bg-[#D6E9FF] transition-colors"
                      >
                        {l.label}
                        <ExternalLink size={8} />
                      </a>
                    ))}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* remote options */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-[#475569] font-medium mr-1">Remote:</span>
        {REMOTE_OPTIONS.map((opt) => {
          const active = selected.has(opt);
          return (
            <button
              key={opt}
              data-testid={`remote-${opt.includes('India') ? 'india' : 'global'}`}
              onClick={() => toggleLocation(opt)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all border ${
                active
                  ? 'bg-[#1E293B] text-white border-[#1E293B]'
                  : 'bg-white text-[#475569] border-[#E2E8F0] hover:border-[#1E293B]/40 hover:text-[#0F172A]'
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>

      {/* work modes */}
      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#F1F3F5]">
        <span className="text-[11px] text-[#475569] font-medium mr-1">Work mode:</span>
        {WORK_MODES.map((mode) => {
          const active = workModes.includes(mode);
          return (
            <button
              key={mode}
              data-testid={`workmode-${mode.toLowerCase()}`}
              onClick={() => toggleWorkMode(mode)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all border ${
                active
                  ? 'bg-[#0052CC] text-white border-[#0052CC]'
                  : 'bg-white text-[#475569] border-[#E2E8F0] hover:border-[#0052CC]/40 hover:text-[#0052CC]'
              }`}
            >
              {mode}
            </button>
          );
        })}
      </div>
    </div>
  );
}
