import React from 'react';
import { cn } from '@/lib/utils';

export default function StatCard({ title, value, icon: Icon, iconBg, iconColor, sub, trend, emphasis = false, className }) {
  return (
    <div
      className={cn(
        'group relative min-w-0 overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-5',
        emphasis && 'border-primary/25 bg-gradient-to-br from-card via-card to-primary/[0.04]',
        className
      )}
    >
      <div className="relative mb-4 flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"
            title={typeof title === 'string' ? title : undefined}
          >
            {title}
          </p>
          {trend && (
            <p className="mt-1.5 break-words text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {trend}
            </p>
          )}
        </div>
        {Icon && (
          <div className={cn('flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl border border-border/50 bg-muted/60', iconBg)}>
            <Icon className={cn('h-5 w-5 text-primary', iconColor)} aria-hidden="true" />
          </div>
        )}
      </div>
      <p
        className="relative min-w-0 truncate text-[1.75rem] font-semibold leading-none tracking-tight text-foreground tabular-nums sm:text-[1.95rem]"
        title={typeof value === 'string' || typeof value === 'number' ? String(value) : undefined}
      >
        {value}
      </p>
      {sub && <p className="relative mt-2.5 break-words text-xs leading-5 text-muted-foreground">{sub}</p>}
    </div>
  );
}
