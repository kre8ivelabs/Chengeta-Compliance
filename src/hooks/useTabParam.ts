import { useCallback } from 'react';
import { useSearchParams } from 'react-router';

/** Keeps the selected tab in the URL (?tab=) so views are linkable and survive reloads. */
export function useTabParam<T extends string>(allowed: readonly T[], fallback: T): [T, (tab: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab = (allowed as readonly string[]).includes(raw ?? '') ? (raw as T) : fallback;
  const setTab = useCallback(
    (next: T) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          if (next === fallback) n.delete('tab');
          else n.set('tab', next);
          return n;
        },
        { replace: true },
      ),
    [setParams, fallback],
  );
  return [tab, setTab];
}
