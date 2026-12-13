import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';

export interface Crumb {
  label: string;
  to?: string;
}

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1 text-2xs text-ink-secondary">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-1">
              {c.to && !last ? (
                <Link to={c.to} className="truncate hover:text-brand hover:underline">
                  {c.label}
                </Link>
              ) : (
                <span className={last ? 'truncate font-medium text-ink' : 'truncate'} aria-current={last ? 'page' : undefined}>
                  {c.label}
                </span>
              )}
              {!last && <ChevronRight className="h-3 w-3 shrink-0 text-ink-muted" aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
