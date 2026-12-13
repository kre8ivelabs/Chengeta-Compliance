import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

/** Icon + message block for status-style auth pages (expired, denied, success). */
export function AuthStatus({ icon, tone = 'info', children }: { icon: ReactNode; tone?: 'info' | 'success' | 'danger'; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <span
        className={cn(
          'flex h-12 w-12 items-center justify-center rounded-full',
          tone === 'success' ? 'bg-[#16A36A]/30' : tone === 'danger' ? 'bg-[#DC5252]/30' : 'bg-white/15',
        )}
      >
        {icon}
      </span>
      <div className="text-sm text-white/85">{children}</div>
    </div>
  );
}
