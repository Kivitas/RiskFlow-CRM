import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, RefreshCw, Search, X } from 'lucide-react';
import { format } from 'date-fns';
import { SUPPORTED_CURRENCIES, useCurrency } from '@/lib/CurrencyContext';
import { cn } from '@/lib/utils';

export default function CurrencySelector({ compact = false, iconOnly = false, variant, className = '' }) {
  const {
    currency,
    setCurrency,
    currencyInfo,
    rates,
    ratesLoading,
    ratesError,
    ratesSource,
    lastUpdated,
    fetchRates,
    convertAmount,
    formatConvertedMoney,
  } = useCurrency();

  const resolvedVariant = variant || (compact ? 'compact' : 'default');
  const isCompact = resolvedVariant === 'compact';
  const isTopbar = resolvedVariant === 'topbar';
  const isPopoverMode = isCompact || isTopbar;

  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const ref = useRef(null);
  const triggerRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);

  const filteredCurrencies = useMemo(() => {
    if (!search.trim()) {
      return SUPPORTED_CURRENCIES;
    }
    const query = search.toLowerCase();
    return SUPPORTED_CURRENCIES.filter(
      (item) =>
        item.code.toLowerCase().includes(query) ||
        item.name.toLowerCase().includes(query) ||
        item.symbol.toLowerCase().includes(query)
    );
  }, [search]);

  useEffect(() => {
    const handleOutside = (event) => {
      if (ref.current && !ref.current.contains(event.target)) {
        setOpen(false);
        setSearch('');
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (open) {
      const selectedIdx = filteredCurrencies.findIndex((item) => item.code === currency);
      setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
      const timer = window.setTimeout(() => searchRef.current?.focus(), 30);
      return () => window.clearTimeout(timer);
    }
    setActiveIndex(-1);
    return undefined;
    // Only reset index when opening or closing the dropdown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (filteredCurrencies.length === 0) {
      setActiveIndex(-1);
    } else if (activeIndex >= filteredCurrencies.length || activeIndex < 0) {
      setActiveIndex(0);
    }
  }, [filteredCurrencies, activeIndex, open]);

  useEffect(() => {
    if (!open || activeIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-option-index="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const statusLabel = useMemo(() => {
    if (ratesSource === 'live') {
      return `Live${lastUpdated ? ` · updated ${format(lastUpdated, 'HH:mm')}` : ''}`;
    }
    if (ratesSource === 'cache') {
      return 'Cached rates';
    }
    if (ratesError) {
      return 'Offline fallback rates';
    }
    return 'Fallback rates';
  }, [lastUpdated, ratesError, ratesSource]);

  const closeDropdown = (returnFocus = false) => {
    setOpen(false);
    setSearch('');
    setActiveIndex(-1);
    if (returnFocus) {
      window.setTimeout(() => triggerRef.current?.focus(), 0);
    }
  };

  const handleSelect = (code) => {
    setCurrency(code);
    closeDropdown(true);
  };

  const handleKeyDown = (event) => {
    if (!open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeDropdown(true);
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filteredCurrencies.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % filteredCurrencies.length);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filteredCurrencies.length === 0) return;
      setActiveIndex((prev) => (prev <= 0 ? filteredCurrencies.length - 1 : prev - 1));
      return;
    }

    if (event.key === 'Enter' && activeIndex >= 0 && filteredCurrencies[activeIndex]) {
      event.preventDefault();
      handleSelect(filteredCurrencies[activeIndex].code);
    }
  };

  const activeOptionId =
    open && activeIndex >= 0 && filteredCurrencies[activeIndex]
      ? `${listboxId}-opt-${filteredCurrencies[activeIndex].code}`
      : undefined;

  const previewRate = currency === 'USD' ? 1 : convertAmount(1);

  if (isPopoverMode) {
    return (
      <div ref={ref} className={cn('relative', className)} onKeyDown={handleKeyDown}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((current) => !current)}
          title={`Display currency: ${currencyInfo.code}`}
          aria-label={`Display currency: ${currencyInfo.code}. Change currency`}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? listboxId : undefined}
          className={cn(
            'flex items-center rounded-lg text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isTopbar
              ? 'h-8 gap-1.5 border border-border bg-background px-2.5 text-foreground hover:bg-accent hover:text-accent-foreground'
              : cn(
                  'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring',
                  iconOnly ? 'mx-auto w-11 flex-col gap-0.5 px-1 py-1.5' : 'w-full gap-1.5 px-2.5 py-2'
                )
          )}
        >
          <Globe className="h-3.5 w-3.5 flex-shrink-0 text-current opacity-80" aria-hidden="true" />
          {iconOnly && !isTopbar ? (
            <span className="text-[10px] leading-none">{currencyInfo.code}</span>
          ) : (
            <>
              <span className="font-semibold">{currencyInfo.code}</span>
              {!isTopbar && <span className="text-[10px] opacity-60">{currencyInfo.symbol}</span>}
              <ChevronDown
                className={cn(
                  'h-3 w-3 opacity-60 transition-transform',
                  !isTopbar && 'ml-auto',
                  open && 'rotate-180'
                )}
                aria-hidden="true"
              />
            </>
          )}
        </button>

        {open && (
          <div
            className={cn(
              'z-50 w-64 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl',
              isTopbar ? 'absolute right-0 top-full mt-1.5' : 'absolute bottom-full left-0 mb-1.5'
            )}
          >
            <div className="flex items-center justify-between border-b border-border bg-muted/40 px-3 py-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Display Currency</p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">{statusLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => fetchRates(true)}
                aria-label="Refresh exchange rates"
                title="Refresh exchange rates"
                disabled={ratesLoading}
                className={cn(
                  'rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  ratesLoading && 'pointer-events-none opacity-60'
                )}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', ratesLoading && 'animate-spin')} aria-hidden="true" />
              </button>
            </div>
            <div className="border-b border-border px-2 py-1.5">
              <div className="flex items-center gap-1.5 rounded-lg bg-muted/60 px-2 py-1">
                <Search className="h-3 w-3 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="text"
                  role="combobox"
                  aria-expanded={open}
                  aria-controls={listboxId}
                  aria-activedescendant={activeOptionId}
                  aria-label="Search currencies"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search currency..."
                  className="flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear currency search"
                    onClick={() => {
                      setSearch('');
                      searchRef.current?.focus();
                    }}
                    className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label="Available currencies"
              className="max-h-60 overflow-y-auto py-1"
            >
              {filteredCurrencies.length === 0 && (
                <p className="px-3 py-3 text-center text-xs text-muted-foreground">No currencies found</p>
              )}
              {filteredCurrencies.map((item, idx) => {
                const isSelected = currency === item.code;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.code}
                    id={`${listboxId}-opt-${item.code}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-option-index={idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(item.code)}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors',
                      isActive ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
                      isSelected && 'font-semibold text-primary'
                    )}
                  >
                    <span className="w-7 font-mono text-xs font-bold text-muted-foreground">{item.symbol}</span>
                    <span className="flex-1 truncate">{item.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{item.code}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 flex-shrink-0 text-primary" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-card-foreground">Display Currency</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Monetary values are stored in USD and converted for display throughout the app.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchRates(true)}
          aria-label="Refresh exchange rates"
          title="Refresh exchange rates"
          className={cn(
            'rounded-lg p-1.5 transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            ratesLoading && 'pointer-events-none opacity-60'
          )}
          disabled={ratesLoading}
        >
          <RefreshCw className={cn('h-4 w-4 text-muted-foreground', ratesLoading && 'animate-spin')} aria-hidden="true" />
        </button>
      </div>

      <div ref={ref} className="relative" onKeyDown={handleKeyDown}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? listboxId : undefined}
          className="flex w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground transition-colors hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span className="font-semibold">{currencyInfo.symbol}</span>
            <span>{currencyInfo.name}</span>
            <span className="text-xs text-muted-foreground">({currencyInfo.code})</span>
          </div>
          <ChevronDown
            className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')}
            aria-hidden="true"
          />
        </button>

        {open && (
          <div className="absolute left-0 top-full z-50 mt-1 w-full overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl">
            <div className="border-b border-border bg-muted/40 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Select Currency</p>
              <p className="mt-0.5 text-[10px] text-muted-foreground">{statusLabel}</p>
            </div>
            <div className="border-b border-border px-2 py-1.5">
              <div className="flex items-center gap-1.5 rounded-lg bg-muted/60 px-2 py-1.5">
                <Search className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="text"
                  role="combobox"
                  aria-expanded={open}
                  aria-controls={listboxId}
                  aria-activedescendant={activeOptionId}
                  aria-label="Search currencies by name, code, or symbol"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search by name, code, or symbol..."
                  className="flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear currency search"
                    onClick={() => {
                      setSearch('');
                      searchRef.current?.focus();
                    }}
                    className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label="Available currencies"
              className="max-h-72 overflow-y-auto py-1"
            >
              {filteredCurrencies.length === 0 && (
                <p className="px-4 py-4 text-center text-sm text-muted-foreground">No currencies match &ldquo;{search}&rdquo;</p>
              )}
              {filteredCurrencies.map((item, idx) => {
                const isSelected = currency === item.code;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.code}
                    id={`${listboxId}-opt-${item.code}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-option-index={idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(item.code)}
                    className={cn(
                      'flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors',
                      isActive ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
                      isSelected && 'font-semibold text-primary'
                    )}
                  >
                    <span className="w-8 text-center text-sm font-bold text-muted-foreground">{item.symbol}</span>
                    <span className="flex-1">{item.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{item.code}</span>
                    {isSelected && <Check className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {ratesLoading && (
          <>
            <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
            <span>Fetching live rates from open.er-api.com...</span>
          </>
        )}
        {!ratesLoading && ratesSource === 'live' && (
          <span className="text-emerald-600 dark:text-emerald-400">{statusLabel}</span>
        )}
        {!ratesLoading && ratesSource === 'cache' && (
          <span className="text-sky-600 dark:text-sky-400">
            {statusLabel} ·{' '}
            <button type="button" className="underline hover:opacity-80" onClick={() => fetchRates(true)}>
              refresh
            </button>
          </span>
        )}
        {!ratesLoading && ratesSource === 'fallback' && (
          <span className="text-amber-600 dark:text-amber-400">
            {statusLabel} ·{' '}
            <button type="button" className="underline hover:opacity-80" onClick={() => fetchRates(true)}>
              retry
            </button>
          </span>
        )}
      </div>

      {!ratesLoading && currency !== 'USD' && (
        <div className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground tabular-nums">
          1 USD = <span className="font-semibold text-foreground">{formatConvertedMoney(previewRate)}</span>
          {' · '}
          <span>rates auto-refresh every 4 hours</span>
          {rates?.[currency] ? <span className="ml-2 font-mono">({rates[currency].toFixed(4)})</span> : null}
        </div>
      )}
    </div>
  );
}
