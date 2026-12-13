import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CornerDownLeft, Loader2, Search } from 'lucide-react';
import { useShell } from '@/app/contexts/ShellContext';
import { useAuth } from '@/app/contexts/AuthContext';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useEscapeKey } from '@/hooks/useEscapeKey';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { ALL_NAV_ITEMS } from '@/constants/navigation';
import { searchService } from '@/services/searchService';
import type { SearchResult } from '@/types/search';
import { cn } from '@/utils/cn';

interface Option {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  path: string;
}

/** Keyboard-first global search across records and pages (Ctrl/⌘ + K). */
export function GlobalSearch() {
  const { searchOpen: open, setSearchOpen } = useShell();
  if (!open) return null;
  return createPortal(<SearchDialog onClose={() => setSearchOpen(false)} />, document.body);
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const debounced = useDebouncedValue(query.trim(), 180);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const navigate = useNavigate();
  const { current } = useOrganisation();
  const { isPlatformAdmin } = useAuth();
  const listId = useId();
  useEscapeKey(onClose);
  useBodyScrollLock(true);
  useEffect(() => inputRef.current?.focus(), []);

  const { data: records = [], isFetching } = useQuery({
    queryKey: ['search', current?.id, debounced],
    queryFn: ({ signal }) => searchService.search(current!.id, debounced, signal),
    enabled: !!current && debounced.length >= 2,
    staleTime: 30_000,
  });

  const options: Option[] = useMemo(() => {
    const q = debounced.toLowerCase();
    const pages = ALL_NAV_ITEMS.filter((i) => !i.platformOnly || isPlatformAdmin)
      .filter((i) => !q || i.label.toLowerCase().includes(q) || i.description.toLowerCase().includes(q))
      .slice(0, q ? 4 : 8)
      .map<Option>((i) => ({ id: `page-${i.id}`, group: 'Pages', title: i.label, subtitle: i.description, path: i.path }));
    const recs = debounced.length >= 2 ? records.map<Option>((r: SearchResult) => ({ ...r })) : [];
    return [...recs, ...pages];
  }, [debounced, records, isPlatformAdmin]);

  useEffect(() => setActive(0), [debounced]);

  const groups = useMemo(() => {
    const map = new Map<string, { option: Option; index: number }[]>();
    options.forEach((option, index) => {
      const g = map.get(option.group) ?? [];
      g.push({ option, index });
      map.set(option.group, g);
    });
    return [...map.entries()];
  }, [options]);

  const go = (o: Option | undefined) => {
    if (!o) return;
    navigate(o.path);
    onClose();
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(options[active]);
    }
  };

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-3 pt-[10vh]">
      <div className="absolute inset-0 animate-fade-in bg-[#06213F]/40" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label="Global search" className="relative w-full max-w-2xl animate-slide-up overflow-hidden rounded-xl bg-white shadow-overlay">
        <div className="flex items-center gap-3 border-b border-line px-4">
          {isFetching ? <Loader2 className="h-4 w-4 animate-spin text-brand" aria-hidden /> : <Search className="h-4 w-4 text-ink-muted" aria-hidden />}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-label="Search records and pages"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
            aria-autocomplete="list"
            placeholder="Search by fleet number, registration, driver, policy or page…"
            className="h-14 flex-1 bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none"
          />
          <kbd className="rounded border border-line bg-workspace px-1.5 py-0.5 text-[0.625rem] text-ink-secondary">Esc</kbd>
        </div>
        <ul ref={listRef} id={listId} role="listbox" className="max-h-[55vh] overflow-y-auto py-2">
          {debounced.length >= 2 && !isFetching && records.length === 0 && (
            <li className="px-4 py-3 text-xs text-ink-secondary">No records match “{debounced}”.</li>
          )}
          {groups.map(([group, entries]) => (
            <li key={group} role="presentation">
              <p className="px-4 pb-1 pt-2 text-[0.625rem] font-medium uppercase tracking-[0.08em] text-ink-muted">{group}</p>
              <ul role="group" aria-label={group}>
                {entries.map(({ option, index }) => (
                  <li
                    key={option.id}
                    id={`${listId}-${index}`}
                    data-index={index}
                    role="option"
                    aria-selected={index === active}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => go(option)}
                    className={cn('mx-2 flex cursor-pointer items-center gap-3 rounded-md px-3 py-2', index === active && 'bg-brand-light')}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-ink">{option.title}</p>
                      <p className="truncate text-2xs text-ink-secondary">{option.subtitle}</p>
                    </div>
                    {index === active && <CornerDownLeft className="h-3.5 w-3.5 text-brand" aria-hidden />}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-4 border-t border-line bg-workspace px-4 py-2 text-[0.625rem] text-ink-secondary">
          <span>↑ ↓ to navigate</span>
          <span>Enter to open</span>
          <span className="ml-auto">Searches vehicles, drivers, documents, policies, permits and compliance records</span>
        </div>
      </div>
    </div>
  );
}
