import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { useClickOutside } from '@/hooks/useClickOutside';
import { useEscapeKey } from '@/hooks/useEscapeKey';

export interface MenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  tone?: 'default' | 'danger';
  disabled?: boolean;
}

interface DropdownMenuProps {
  trigger: (props: { open: boolean; toggle: () => void; ariaProps: Record<string, unknown> }) => ReactNode;
  items: MenuItem[];
  header?: ReactNode;
  align?: 'left' | 'right';
  className?: string;
  menuClassName?: string;
  /** Open upwards (for menus anchored at the bottom of the sidebar). */
  placement?: 'bottom' | 'top';
  label: string;
}

/** Generic action menu with keyboard support (arrow keys, Home/End, Escape). */
export function DropdownMenu({
  trigger,
  items,
  header,
  align = 'right',
  className,
  menuClassName,
  placement = 'bottom',
  label,
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const refs = useRef([wrapRef]).current;
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const close = () => setOpen(false);
  useClickOutside(refs, close, open);
  useEscapeKey(close, open);

  const toggle = () => {
    setOpen((o) => {
      if (!o) window.requestAnimationFrame(() => itemRefs.current.find((r) => r && !r.disabled)?.focus());
      return !o;
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const enabled = itemRefs.current.filter((r): r is HTMLButtonElement => !!r && !r.disabled);
    const idx = enabled.indexOf(document.activeElement as HTMLButtonElement);
    let next: HTMLButtonElement | undefined;
    if (e.key === 'ArrowDown') next = enabled[(idx + 1) % enabled.length];
    else if (e.key === 'ArrowUp') next = enabled[(idx - 1 + enabled.length) % enabled.length];
    else if (e.key === 'Home') next = enabled[0];
    else if (e.key === 'End') next = enabled[enabled.length - 1];
    else if (e.key === 'Tab') close();
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  return (
    <div ref={wrapRef} className={cn('relative', className)}>
      {trigger({ open, toggle, ariaProps: { 'aria-haspopup': 'menu', 'aria-expanded': open } })}
      {open && (
        <div
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
          className={cn(
            'absolute z-40 min-w-[13rem] animate-fade-in rounded-lg border border-line bg-white p-1 shadow-raised',
            align === 'right' ? 'right-0' : 'left-0',
            placement === 'bottom' ? 'top-full mt-1.5' : 'bottom-full mb-1.5',
            menuClassName,
          )}
        >
          {header && <div className="border-b border-line px-3 pb-2 pt-1.5">{header}</div>}
          <div className={header ? 'pt-1' : undefined}>
            {items.map((item, i) => (
              <button
                key={item.id}
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  close();
                  item.onSelect();
                }}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs focus:outline-none disabled:opacity-50',
                  item.tone === 'danger'
                    ? 'text-danger-text hover:bg-danger-soft focus:bg-danger-soft'
                    : 'text-ink hover:bg-brand-light focus:bg-brand-light',
                )}
              >
                {item.icon && <span className="flex h-4 w-4 items-center justify-center text-ink-secondary">{item.icon}</span>}
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
