import { Building2, Check, ChevronsUpDown } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { useToast } from '@/components/feedback/ToastProvider';
import { cn } from '@/utils/cn';

export function OrganisationSwitcher({ collapsed }: { collapsed: boolean }) {
  const { organisations, current, switchOrganisation } = useOrganisation();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  return (
    <DropdownMenu
      label="Switch organisation"
      align="left"
      menuClassName="w-72"
      header={<p className="text-2xs font-medium uppercase tracking-[0.06em] text-ink-secondary">Your organisations</p>}
      items={organisations.map((o) => ({
        id: o.id,
        label: o.name,
        icon: o.id === current?.id ? <Check className="h-3.5 w-3.5 text-brand" /> : <Building2 className="h-3.5 w-3.5" />,
        onSelect: () => {
          if (o.id === current?.id) return;
          switchOrganisation(o.id);
          void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'organisations' });
          notify({ tone: 'info', title: 'Organisation switched', description: `You are now working in ${o.name}.` });
        },
      }))}
      trigger={({ toggle, ariaProps }) => (
        <button
          type="button"
          onClick={toggle}
          {...ariaProps}
          aria-label={`Organisation: ${current?.name ?? 'loading'}. Switch organisation`}
          title={collapsed ? current?.name : undefined}
          className={cn(
            'grid w-full grid-cols-[64px_1fr] items-center py-2 text-left text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60',
            collapsed && 'grid-cols-[64px]',
          )}
        >
          <span className="flex justify-center">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-white/10 text-2xs font-semibold tracking-wide hover:bg-white/20">
              {current?.shortName.slice(0, 4) ?? '—'}
            </span>
          </span>
          {!collapsed && (
            <span className="flex min-w-0 items-center gap-2 pr-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[0.625rem] uppercase tracking-[0.1em] text-white/60">Organisation</span>
                <span className="block truncate text-xs font-medium">{current?.name ?? 'Loading…'}</span>
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-white/70" aria-hidden />
            </span>
          )}
        </button>
      )}
    />
  );
}
