import { useEffect } from 'react';
import { useShell } from '@/app/contexts/ShellContext';

/** Sets the final breadcrumb on a detail page while it is mounted. */
export function usePageCrumb(label: string | null | undefined): void {
  const { setPageCrumb } = useShell();
  useEffect(() => {
    setPageCrumb(label ?? null);
    return () => setPageCrumb(null);
  }, [label, setPageCrumb]);
}
