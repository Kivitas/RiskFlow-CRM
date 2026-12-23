import React, { useId, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  differenceInCalendarDays,
  eachMonthOfInterval,
  endOfDay,
  endOfMonth,
  format,
  startOfDay,
  startOfMonth,
  startOfYear,
  subDays,
  subMonths,
  subYears,
} from 'date-fns';
import {
  Activity as ActivityIcon,
  AlertCircle,
  BadgeDollarSign,
  Boxes,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FilePlus2,
  Handshake,
  PackagePlus,
  ReceiptText,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  UserPlus,
  Users,
  WalletCards,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { crmClient } from '@/api/crmClient';
import { useAuth } from '@/lib/AuthContext';
import { useBusiness } from '@/lib/BusinessContext';
import { SUPPORTED_CURRENCIES, useCurrency } from '@/lib/CurrencyContext';
import { isWithinDateRange, safeFormatDate } from '@/lib/dateUtils';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';

const DATE_RANGES = [
  { key: '30D', shortLabel: '30D', label: 'Last 30 Days', comparisonLabel: 'previous 30 days' },
  { key: '90D', shortLabel: '90D', label: 'Last 90 Days', comparisonLabel: 'previous 90 days' },
  { key: '6M', shortLabel: '6M', label: 'Last 6 Months', comparisonLabel: 'previous 6 months' },
  { key: 'YTD', shortLabel: 'YTD', label: 'Year to Date', comparisonLabel: 'same period last year' },
];

const CHART_PALETTE = {
  primary: 'hsl(var(--chart-1))',
  success: 'hsl(var(--chart-2))',
  warning: 'hsl(var(--chart-3))',
  info: 'hsl(var(--chart-4))',
  destructive: 'hsl(var(--chart-5))',
  border: 'hsl(var(--border))',
  muted: 'hsl(var(--muted-foreground))',
};

const TONE_STYLES = {
  primary: {
    iconWrap: 'bg-primary/10 text-primary',
    text: 'text-primary',
    badge: 'bg-primary/10 text-primary border-primary/20',
    panel: 'border-primary/20 bg-primary/5',
    dot: 'bg-primary',
  },
  success: {
    iconWrap: 'bg-success/10 text-success',
    text: 'text-success',
    badge: 'bg-success/10 text-success border-success/20',
    panel: 'border-success/20 bg-success/5',
    dot: 'bg-success',
  },
  warning: {
    iconWrap: 'bg-warning/10 text-warning',
    text: 'text-warning',
    badge: 'bg-warning/10 text-warning border-warning/20',
    panel: 'border-warning/25 bg-warning/5',
    dot: 'bg-warning',
  },
  info: {
    iconWrap: 'bg-info/10 text-info',
    text: 'text-info',
    badge: 'bg-info/10 text-info border-info/20',
    panel: 'border-info/20 bg-info/5',
    dot: 'bg-info',
  },
  destructive: {
    iconWrap: 'bg-destructive/10 text-destructive',
    text: 'text-destructive',
    badge: 'bg-destructive/10 text-destructive border-destructive/20',
    panel: 'border-destructive/25 bg-destructive/5',
    dot: 'bg-destructive',
  },
  neutral: {
    iconWrap: 'bg-muted text-muted-foreground',
    text: 'text-muted-foreground',
    badge: 'bg-muted text-muted-foreground border-border',
    panel: 'border-border bg-muted/40',
    dot: 'bg-muted-foreground',
  },
};

const ACTIVITY_DOT_TONES = ['primary', 'success', 'info', 'warning', 'destructive'];

// Non-numeric values (including NaN from text like "abc") count as 0 so totals never become NaN.
const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const sumBy = (items, picker) => items.reduce((sum, item) => sum + toNumber(picker(item)), 0);

const trendMeta = (current, previous) => {
  if (!previous) {
    if (current === 0) {
      return { value: 0, positive: true, hasBaseline: true };
    }
    return { value: null, positive: current >= 0, hasBaseline: false };
  }
  const delta = ((current - previous) / Math.abs(previous)) * 100;
  if (!Number.isFinite(delta)) {
    return { value: null, positive: true, hasBaseline: false };
  }
  return { value: Math.abs(delta), positive: delta >= 0, hasBaseline: true };
};

const formatTrendPill = (trend) => {
  if (!trend.hasBaseline || trend.value === null) {
    return 'New';
  }
  const sign = trend.positive ? '+' : '-';
  return `${sign}${trend.value.toFixed(1)}%`;
};

function buildDateWindow(rangeKey, now) {
  const end = endOfDay(now);

  if (rangeKey === '30D') {
    const start = startOfDay(subDays(now, 29));
    const prevStart = startOfDay(subDays(now, 59));
    const prevEnd = endOfDay(subDays(now, 30));
    const buckets = Array.from({ length: 6 }, (_, index) => {
      const bucketStart = startOfDay(subDays(now, (5 - index) * 5 + 4));
      const bucketEnd = index === 5 ? end : endOfDay(subDays(now, (5 - index) * 5));
      return {
        label: format(bucketEnd, 'MMM d'),
        start: bucketStart,
        end: bucketEnd,
      };
    });
    return { start, end, prevStart, prevEnd, buckets };
  }

  if (rangeKey === '90D') {
    const start = startOfDay(subDays(now, 89));
    const prevStart = startOfDay(subDays(now, 179));
    const prevEnd = endOfDay(subDays(now, 90));
    const buckets = Array.from({ length: 6 }, (_, index) => {
      const bucketStart = startOfDay(subDays(now, (5 - index) * 15 + 14));
      const bucketEnd = index === 5 ? end : endOfDay(subDays(now, (5 - index) * 15));
      return {
        label: format(bucketEnd, 'MMM d'),
        start: bucketStart,
        end: bucketEnd,
      };
    });
    return { start, end, prevStart, prevEnd, buckets };
  }

  if (rangeKey === 'YTD') {
    const start = startOfYear(now);
    const prevStart = subYears(start, 1);
    const prevEnd = subYears(end, 1);
    const months = eachMonthOfInterval({ start, end: now });
    const buckets = months.map((month, index) => ({
      label: format(month, 'MMM'),
      start: startOfMonth(month),
      end: index === months.length - 1 ? end : endOfMonth(month),
    }));
    return { start, end, prevStart, prevEnd, buckets };
  }

  // Default: 6M
  const start = startOfMonth(subMonths(now, 5));
  const spanDays = Math.max(differenceInCalendarDays(end, start), 1);
  const prevEnd = endOfDay(subDays(start, 1));
  const prevStart = startOfDay(subDays(prevEnd, spanDays));
  const buckets = Array.from({ length: 6 }, (_, index) => {
    const month = subMonths(now, 5 - index);
    return {
      label: format(month, 'MMM'),
      start: startOfMonth(month),
      end: index === 5 ? end : endOfMonth(month),
    };
  });
  return { start, end, prevStart, prevEnd, buckets };
}

function DashboardTooltip({ active, payload, label, valueFormatter }) {
  if (!active || !payload?.length) {
    return null;
  }

  return (
    <div className="rounded-xl border border-border bg-popover px-3.5 py-2.5 text-xs text-popover-foreground shadow-lg">
      {label ? <p className="mb-1.5 font-semibold text-foreground">{label}</p> : null}
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.dataKey || entry.name} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color || entry.fill }}
              />
              {entry.name}
            </span>
            <span className="font-semibold tabular-nums text-popover-foreground">
              {valueFormatter ? valueFormatter(entry.value, entry.dataKey) : toNumber(entry.value).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function MiniSparkline({ data, color, label }) {
  const gradientId = useId();

  if (!data.length) {
    return <div className="h-12 w-full rounded-xl bg-muted/60" />;
  }

  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const coords = data.map((value, index) => {
    const x = data.length === 1 ? 50 : (index / (data.length - 1)) * 100;
    const y = 94 - ((value - min) / range) * 82;
    return { x, y };
  });
  const polylinePoints = coords.map((point) => `${point.x},${point.y}`).join(' ');
  const areaPoints = `0,100 ${polylinePoints} 100,100`;

  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
      className="h-12 w-full overflow-visible"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.24" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {coords.length > 1 ? <polygon points={areaPoints} fill={`url(#${gradientId})`} /> : null}
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polylinePoints}
      />
    </svg>
  );
}

function HeroMetric({ icon: Icon, label, value, trend, spark, strokeColor, tone, sparkLabel }) {
  const styles = TONE_STYLES[tone] || TONE_STYLES.primary;
  return (
    <div className="grid grid-cols-[40px_minmax(0,1fr)] items-center gap-3 border-b border-border/70 py-3.5 first:pt-1 last:border-b-0 last:pb-1 sm:grid-cols-[40px_minmax(0,1fr)_88px] 2xl:grid-cols-[42px_minmax(0,1fr)_116px]">
      <div className={cn('flex h-10 w-10 items-center justify-center rounded-xl', styles.iconWrap)}>
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <p className="whitespace-nowrap text-xl font-semibold tabular-nums tracking-tight text-foreground xl:text-2xl">{value}</p>
          <span
            className={cn(
              'text-xs font-semibold tabular-nums',
              trend.positive ? 'text-success' : 'text-destructive'
            )}
          >
            {formatTrendPill(trend)}
          </span>
        </div>
      </div>
      <div className="col-span-2 sm:col-span-1">
        <MiniSparkline data={spark} color={strokeColor} label={sparkLabel} />
      </div>
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, detail, foot, tone, badgeText, badgeTone }) {
  const styles = TONE_STYLES[tone] || TONE_STYLES.primary;
  const resolvedBadgeStyles = TONE_STYLES[badgeTone] || TONE_STYLES.neutral;

  return (
    <div className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm transition-colors hover:border-border/80 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', styles.iconWrap)}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        {badgeText ? (
          <span
            className={cn(
              'shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums',
              resolvedBadgeStyles.badge
            )}
          >
            {badgeText}
          </span>
        ) : null}
      </div>
      <p className="mt-4 truncate text-xs font-medium text-muted-foreground sm:text-sm">{label}</p>
      <p className="mt-1.5 truncate text-xl font-semibold tabular-nums tracking-tight text-card-foreground sm:text-2xl">
        {value}
      </p>
      <p className="mt-1.5 truncate text-xs text-muted-foreground">{detail}</p>
      <p className={cn('mt-3 truncate text-xs font-medium', styles.text)}>{foot}</p>
    </div>
  );
}

function ActionButton({ icon: Icon, label, tone, onClick }) {
  const styles = TONE_STYLES[tone] || TONE_STYLES.primary;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3 text-left text-sm font-medium text-card-foreground shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:bg-accent/50"
    >
      <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', styles.iconWrap)}>
        <Icon className="h-4 w-4" aria-hidden="true" />
      </div>
      <span className="truncate">{label}</span>
    </button>
  );
}

function PanelCard({ title, subtitle, right, children, className = '' }) {
  return (
    <div className={cn('min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm', className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-card-foreground">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{subtitle}</p> : null}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

function ActivityItem({ title, note, time, tone }) {
  const styles = TONE_STYLES[tone] || TONE_STYLES.primary;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border/70 bg-muted/40 px-3 py-2.5">
      <div className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', styles.dot)} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-card-foreground">{title}</p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{note}</p>
      </div>
      <span className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground">{time}</span>
    </div>
  );
}

function SnapshotItem({ label, value, note, tone }) {
  const styles = TONE_STYLES[tone] || TONE_STYLES.neutral;
  return (
    <div className={cn('rounded-xl border px-3.5 py-3', styles.panel)}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-card-foreground">{label}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{note}</p>
        </div>
        <span className={cn('shrink-0 text-lg font-semibold tabular-nums', styles.text)}>{value}</span>
      </div>
    </div>
  );
}

function FxRateCard({ code, symbol, value, selected }) {
  return (
    <div
      className={cn(
        'rounded-xl border px-3.5 py-3 transition-colors',
        selected ? 'border-primary/40 bg-primary/10' : 'border-border bg-muted/30'
      )}
    >
      <div className="flex items-center gap-2.5">
        <div
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
            selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'
          )}
        >
          {symbol}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-card-foreground">{code}</p>
          <p className="text-[11px] text-muted-foreground">vs USD</p>
        </div>
      </div>
      <p className="mt-2.5 truncate text-lg font-semibold tabular-nums text-card-foreground">{value}</p>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading dashboard</span>
      <section className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-2.5">
          <Skeleton className="h-8 w-44 rounded-lg" />
          <Skeleton className="h-4 w-72 rounded-md" />
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Skeleton className="h-10 w-52 rounded-lg" />
          <Skeleton className="h-10 w-44 rounded-lg" />
          <Skeleton className="h-10 w-10 rounded-lg" />
        </div>
      </section>
      <section className="grid gap-5 xl:grid-cols-[1.45fr_0.9fr]">
        <Skeleton className="h-64 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </section>
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-44 rounded-2xl" />
        ))}
      </section>
      <Skeleton className="h-32 rounded-2xl" />
      <section className="grid gap-5 xl:grid-cols-[1.1fr_1fr_0.8fr]">
        <Skeleton className="h-[340px] rounded-2xl" />
        <Skeleton className="h-[340px] rounded-2xl" />
        <Skeleton className="h-[340px] rounded-2xl" />
      </section>
    </div>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { profile } = useBusiness();
  const {
    currency,
    currencyInfo,
    rates,
    ratesLoading,
    ratesSource,
    lastUpdated,
    fetchRates,
    formatMoney,
    formatMoneyCompact,
    formatConvertedMoney,
  } = useCurrency();

  const [dateRange, setDateRange] = useState('30D');
  const [isSeeding, setIsSeeding] = useState(false);

  const contactsQuery = useQuery({ queryKey: ['contacts'], queryFn: () => crmClient.entities.Contact.list() });
  const dealsQuery = useQuery({ queryKey: ['deals'], queryFn: () => crmClient.entities.Deal.list() });
  const risksQuery = useQuery({ queryKey: ['risks'], queryFn: () => crmClient.entities.RiskAssessment.list() });
  const activitiesQuery = useQuery({ queryKey: ['activities'], queryFn: () => crmClient.entities.Activity.list('-created_date', 8) });
  const onboardingQuery = useQuery({ queryKey: ['onboarding'], queryFn: () => crmClient.entities.OnboardingClient.list() });
  const productsQuery = useQuery({ queryKey: ['products'], queryFn: () => crmClient.products.list() });
  const salesQuery = useQuery({ queryKey: ['sales'], queryFn: () => crmClient.sales.list('-sale_date', 100) });
  const purchaseOrdersQuery = useQuery({ queryKey: ['purchase-orders'], queryFn: () => crmClient.purchases.list('-order_date', 100) });
  const expensesQuery = useQuery({ queryKey: ['expenses'], queryFn: () => crmClient.expenses.list('-expense_date', 100) });
  const quotesQuery = useQuery({ queryKey: ['quotes'], queryFn: () => crmClient.quotes.list('-quote_date', 100) });
  const salesOrdersQuery = useQuery({ queryKey: ['sales-orders'], queryFn: () => crmClient.salesOrders.list('-order_date', 100) });
  const paymentsQuery = useQuery({ queryKey: ['payments'], queryFn: () => crmClient.payments.list('-payment_date', 100) });
  const approvalsQuery = useQuery({ queryKey: ['approvals'], queryFn: () => crmClient.approvals.list('-created_date', 50) });

  const allQueries = [
    contactsQuery,
    dealsQuery,
    risksQuery,
    activitiesQuery,
    onboardingQuery,
    productsQuery,
    salesQuery,
    purchaseOrdersQuery,
    expensesQuery,
    quotesQuery,
    salesOrdersQuery,
    paymentsQuery,
    approvalsQuery,
  ];

  const contacts = contactsQuery.data ?? [];
  const deals = dealsQuery.data ?? [];
  const risks = risksQuery.data ?? [];
  const activities = activitiesQuery.data ?? [];
  const onboarding = onboardingQuery.data ?? [];
  const products = productsQuery.data ?? [];
  const sales = salesQuery.data ?? [];
  const purchaseOrders = purchaseOrdersQuery.data ?? [];
  const expenses = expensesQuery.data ?? [];
  const quotes = quotesQuery.data ?? [];
  const salesOrders = salesOrdersQuery.data ?? [];
  const payments = paymentsQuery.data ?? [];
  const approvals = approvalsQuery.data ?? [];

  const primaryLoading = [contactsQuery, dealsQuery, salesQuery, expensesQuery, productsQuery].some(
    (query) => query.isPending
  );
  const failedQueries = allQueries.filter((query) => query.isError);
  const hasError = failedQueries.length > 0;

  const handleRetryFailed = () => {
    failedQueries.forEach((query) => query.refetch());
  };

  const handleSeedDemoData = async () => {
    setIsSeeding(true);
    try {
      const result = await crmClient.seedDemoData();
      await queryClient.invalidateQueries();
      toast({
        title: 'Sample demo data loaded',
        description: result?.total
          ? `Added ${result.total} sample records across your CRM workspace.`
          : 'Your workspace is populated with sample records.',
      });
    } catch (error) {
      toast({
        title: 'Failed to load demo data',
        description: error?.message || 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSeeding(false);
    }
  };

  const now = useMemo(() => new Date(), []);
  const rangeMeta = DATE_RANGES.find((item) => item.key === dateRange) || DATE_RANGES[0];
  const dateWindow = useMemo(() => buildDateWindow(dateRange, now), [dateRange, now]);

  const metrics = useMemo(() => {
    const productMap = new Map(products.map((product) => [product.id, product]));
    const completedSales = sales.filter((sale) => sale.payment_status !== 'refunded');
    const customers = contacts.filter((contact) => contact.status === 'customer').length;
    const activeDeals = deals.filter((deal) => !['closed_won', 'closed_lost'].includes(deal.stage));
    const activeDealStages = new Set(activeDeals.map((deal) => deal.stage).filter(Boolean)).size;
    const wonDeals = deals.filter((deal) => deal.stage === 'closed_won');
    const activeOnboarding = onboarding.filter((item) => item.onboarding_stage !== 'completed').length;
    const openApprovals = approvals.filter((approval) => approval.status === 'pending').length;
    const criticalRisks = risks.filter((risk) => ['critical', 'high'].includes(risk.severity)).length;
    const activeProducts = products.filter((product) => product.status === 'active');
    const lowStockCount = activeProducts.filter(
      (product) => toNumber(product.stock_quantity) <= toNumber(product.reorder_level)
    ).length;
    const outOfStock = activeProducts.filter((product) => toNumber(product.stock_quantity) === 0).length;

    const inventoryValue = sumBy(products, (product) => product.inventory_value);
    const pipelineValue = sumBy(activeDeals, (deal) => deal.value);
    const wonRevenue = sumBy(wonDeals, (deal) => deal.value);
    const cashCollected = sumBy(payments, (payment) => payment.amount);
    const expenseTotal = sumBy(expenses, (expense) => expense.amount);
    const supplierSpend = sumBy(
      purchaseOrders.filter((order) => order.payment_status === 'paid'),
      (order) => order.total_amount
    );
    const grossProfit = completedSales.reduce((sum, sale) => {
      const product = productMap.get(sale.product_id);
      return sum + (toNumber(sale.unit_price) - toNumber(product?.cost_price)) * toNumber(sale.quantity);
    }, 0);

    const { start, end, prevStart, prevEnd, buckets } = dateWindow;

    const revenueInRange = sumBy(
      completedSales.filter((sale) => isWithinDateRange(sale.sale_date, start, end)),
      (sale) => sale.total_amount
    );
    const revenuePrevRange = sumBy(
      completedSales.filter((sale) => isWithinDateRange(sale.sale_date, prevStart, prevEnd)),
      (sale) => sale.total_amount
    );
    const contactsInRange = contacts.filter((contact) =>
      isWithinDateRange(contact.created_date, start, end)
    ).length;
    const contactsPrevRange = contacts.filter((contact) =>
      isWithinDateRange(contact.created_date, prevStart, prevEnd)
    ).length;
    const ordersInRange = salesOrders.filter((order) =>
      isWithinDateRange(order.order_date, start, end)
    ).length;
    const ordersPrevRange = salesOrders.filter((order) =>
      isWithinDateRange(order.order_date, prevStart, prevEnd)
    ).length;
    const paymentsInRange = payments.filter((payment) =>
      isWithinDateRange(payment.payment_date, start, end)
    );
    const paymentsPrevRange = payments.filter((payment) =>
      isWithinDateRange(payment.payment_date, prevStart, prevEnd)
    );
    const cashInRange = sumBy(paymentsInRange, (payment) => payment.amount);
    const cashInPrevRange = sumBy(paymentsPrevRange, (payment) => payment.amount);

    const revenueTrend = trendMeta(revenueInRange, revenuePrevRange);
    const contactsTrend = trendMeta(contactsInRange, contactsPrevRange);
    const ordersTrend = trendMeta(ordersInRange, ordersPrevRange);
    const cashInTrend = trendMeta(cashInRange, cashInPrevRange);

    const healthSignals = [
      activeDeals.length > 0,
      lowStockCount === 0,
      openApprovals === 0,
      criticalRisks <= 2,
      paymentsInRange.length > 0,
      customers > 0,
    ].filter(Boolean).length;
    const healthScore = Math.round((healthSignals / 6) * 100);

    const revenueSeries = buckets.map((bucket) => {
      const bucketSalesRevenue = sumBy(
        completedSales.filter((sale) => isWithinDateRange(sale.sale_date, bucket.start, bucket.end)),
        (sale) => sale.total_amount
      );
      const bucketWonRevenue = sumBy(
        wonDeals.filter((deal) => isWithinDateRange(deal.updated_date || deal.created_date, bucket.start, bucket.end)),
        (deal) => deal.value
      );
      const bucketPurchases = sumBy(
        purchaseOrders.filter((order) => isWithinDateRange(order.order_date, bucket.start, bucket.end)),
        (order) => order.total_amount
      );
      const bucketExpenses = sumBy(
        expenses.filter((expense) => isWithinDateRange(expense.expense_date, bucket.start, bucket.end)),
        (expense) => expense.amount
      );
      return {
        label: bucket.label,
        Revenue: bucketSalesRevenue + bucketWonRevenue,
        Profit: bucketSalesRevenue + bucketWonRevenue - bucketPurchases - bucketExpenses,
      };
    });

    const salesOrdersSeries = buckets.map((bucket) => ({
      label: bucket.label,
      Sales: completedSales.filter((sale) => isWithinDateRange(sale.sale_date, bucket.start, bucket.end)).length,
      Orders: salesOrders.filter((order) => isWithinDateRange(order.order_date, bucket.start, bucket.end)).length,
    }));

    const sparkRevenue = revenueSeries.map((item) => item.Revenue);
    const sparkContacts = buckets.map(
      (bucket) => contacts.filter((contact) => isWithinDateRange(contact.created_date, bucket.start, bucket.end)).length
    );
    const sparkOrders = salesOrdersSeries.map((item) => item.Orders);

    return {
      completedSales,
      customers,
      activeDeals,
      activeDealStages,
      wonDeals,
      activeOnboarding,
      openApprovals,
      criticalRisks,
      lowStockCount,
      outOfStock,
      inventoryValue,
      pipelineValue,
      wonRevenue,
      cashCollected,
      expenseTotal,
      supplierSpend,
      grossProfit,
      revenueInRange,
      contactsInRange,
      ordersInRange,
      receiptsInRange: paymentsInRange.length,
      cashInRange,
      revenueTrend,
      contactsTrend,
      ordersTrend,
      cashInTrend,
      healthScore,
      revenueSeries,
      salesOrdersSeries,
      sparkRevenue,
      sparkContacts,
      sparkOrders,
    };
  }, [
    approvals,
    contacts,
    dateWindow,
    deals,
    expenses,
    onboarding,
    payments,
    products,
    purchaseOrders,
    risks,
    sales,
    salesOrders,
  ]);

  const healthMeta = useMemo(() => {
    const score = metrics.healthScore;
    const tone = score >= 75 ? 'success' : score >= 45 ? 'warning' : 'destructive';
    const label = score >= 75 ? 'Good' : score >= 45 ? 'Monitor' : 'Attention';
    const barClass = score >= 75 ? 'bg-success' : score >= 45 ? 'bg-warning' : 'bg-destructive';

    const issues = [];
    if (metrics.openApprovals > 0) {
      issues.push(`${metrics.openApprovals} open approval${metrics.openApprovals === 1 ? '' : 's'}`);
    }
    if (metrics.outOfStock > 0) {
      issues.push(`${metrics.outOfStock} out-of-stock item${metrics.outOfStock === 1 ? '' : 's'}`);
    }
    if (metrics.lowStockCount > 0) {
      issues.push(`${metrics.lowStockCount} low-stock item${metrics.lowStockCount === 1 ? '' : 's'}`);
    }
    if (metrics.criticalRisks > 0) {
      issues.push(`${metrics.criticalRisks} high/critical risk${metrics.criticalRisks === 1 ? '' : 's'}`);
    }

    const message =
      issues.length > 0
        ? `Watchlist: ${issues.join(', ')}.`
        : 'Approvals are clear, risk exposure is contained, and stock coverage is healthy.';

    return { tone, label, barClass, message };
  }, [metrics.criticalRisks, metrics.healthScore, metrics.lowStockCount, metrics.openApprovals, metrics.outOfStock]);

  const snapshotItems = useMemo(
    () => [
      {
        label: 'Low Stock Items',
        value: metrics.lowStockCount,
        note: `${products.length} products monitored`,
        tone: metrics.lowStockCount > 0 ? 'warning' : 'success',
      },
      {
        label: 'Out of Stock',
        value: metrics.outOfStock,
        note: metrics.outOfStock > 0 ? 'Items unavailable for sale' : 'All active SKUs stocked',
        tone: metrics.outOfStock > 0 ? 'destructive' : 'success',
      },
      {
        label: 'High Risks',
        value: metrics.criticalRisks,
        note: metrics.criticalRisks > 0 ? 'Flagged for immediate review' : 'No high-severity alerts',
        tone: metrics.criticalRisks > 0 ? 'warning' : 'success',
      },
      {
        label: 'Open Approvals',
        value: metrics.openApprovals,
        note: `${quotes.length} quotes and ${purchaseOrders.length} POs in flow`,
        tone: metrics.openApprovals > 0 ? 'info' : 'neutral',
      },
    ],
    [metrics.criticalRisks, metrics.lowStockCount, metrics.openApprovals, metrics.outOfStock, products.length, purchaseOrders.length, quotes.length]
  );

  const recentActivity = useMemo(
    () =>
      activities.slice(0, 5).map((activity, index) => ({
        id: activity.id || index,
        title: activity.title || activity.activity_type || 'Workspace activity',
        note: activity.description || activity.notes || activity.related_name || 'Updated operational record',
        time: safeFormatDate(activity.created_date, 'h:mm a', 'Just now'),
        tone: ACTIVITY_DOT_TONES[index % ACTIVITY_DOT_TONES.length],
      })),
    [activities]
  );

  const fxPreview = useMemo(
    () => SUPPORTED_CURRENCIES.filter((item) => item.code !== 'USD').slice(0, 10),
    []
  );

  const topCards = useMemo(
    () => [
      {
        icon: BadgeDollarSign,
        label: `Revenue (${rangeMeta.shortLabel})`,
        value: formatMoney(metrics.revenueInRange),
        detail: `${metrics.completedSales.length.toLocaleString()} total recorded sales`,
        foot: metrics.revenueTrend.hasBaseline
          ? `${formatTrendPill(metrics.revenueTrend)} vs ${rangeMeta.comparisonLabel}`
          : `No sales in ${rangeMeta.comparisonLabel}`,
        tone: 'success',
        badgeText: formatTrendPill(metrics.revenueTrend),
        badgeTone: metrics.revenueTrend.positive ? 'success' : 'destructive',
      },
      {
        icon: TrendingUp,
        label: 'Pipeline Value',
        value: formatMoney(metrics.pipelineValue),
        detail: `${metrics.activeDeals.length.toLocaleString()} open deals`,
        foot: `${metrics.wonDeals.length.toLocaleString()} ${metrics.wonDeals.length === 1 ? 'deal' : 'deals'} closed won`,
        tone: 'primary',
        badgeText:
          metrics.activeDealStages > 0
            ? `${metrics.activeDealStages} stage${metrics.activeDealStages === 1 ? '' : 's'}`
            : 'No open',
        badgeTone: 'primary',
      },
      {
        icon: Users,
        label: 'Total Contacts',
        value: contacts.length.toLocaleString(),
        detail: `${metrics.customers.toLocaleString()} customers in workspace`,
        foot: metrics.contactsTrend.hasBaseline
          ? `${formatTrendPill(metrics.contactsTrend)} new vs ${rangeMeta.comparisonLabel}`
          : `${metrics.contactsInRange.toLocaleString()} added in ${rangeMeta.shortLabel}`,
        tone: 'info',
        badgeText: formatTrendPill(metrics.contactsTrend),
        badgeTone: metrics.contactsTrend.positive ? 'success' : 'destructive',
      },
      {
        icon: Boxes,
        label: 'Inventory Value',
        value: formatMoney(metrics.inventoryValue),
        detail: `${metrics.lowStockCount} low, ${metrics.outOfStock} out of stock`,
        foot: `${products.length.toLocaleString()} products tracked`,
        tone: 'warning',
        badgeText:
          metrics.outOfStock > 0
            ? `${metrics.outOfStock} out`
            : metrics.lowStockCount > 0
              ? `${metrics.lowStockCount} low`
              : 'Healthy',
        badgeTone:
          metrics.outOfStock > 0 ? 'destructive' : metrics.lowStockCount > 0 ? 'warning' : 'success',
      },
      {
        icon: WalletCards,
        label: `Cash In (${rangeMeta.shortLabel})`,
        value: formatMoney(metrics.cashInRange),
        detail: `${metrics.receiptsInRange.toLocaleString()} receipts posted`,
        foot: metrics.cashInTrend.hasBaseline
          ? `${formatTrendPill(metrics.cashInTrend)} vs ${rangeMeta.comparisonLabel}`
          : `No receipts in ${rangeMeta.comparisonLabel}`,
        tone: 'success',
        badgeText: formatTrendPill(metrics.cashInTrend),
        badgeTone: metrics.cashInTrend.positive ? 'success' : 'destructive',
      },
      {
        icon: ClipboardCheck,
        label: 'Open Approvals',
        value: metrics.openApprovals.toLocaleString(),
        detail: `${metrics.activeOnboarding.toLocaleString()} onboarding active`,
        foot: metrics.openApprovals > 0 ? `${metrics.openApprovals} require action` : 'No pending approvals',
        tone: metrics.openApprovals > 0 ? 'warning' : 'neutral',
        badgeText: metrics.openApprovals > 0 ? 'Pending' : 'Clear',
        badgeTone: metrics.openApprovals > 0 ? 'warning' : 'success',
      },
    ],
    [contacts.length, formatMoney, metrics, products.length, rangeMeta]
  );

  const quickActions = [
    { label: 'Add New Contact', icon: UserPlus, tone: 'primary', to: '/contacts?new=1' },
    { label: 'Create Deal', icon: Handshake, tone: 'info', to: '/deals?new=1' },
    { label: 'Create Quote', icon: FilePlus2, tone: 'primary', to: '/sales?tab=quotes&new=1' },
    { label: 'Record Payment', icon: ReceiptText, tone: 'success', to: '/sales?tab=payments&new=1' },
    { label: 'Add Product', icon: PackagePlus, tone: 'warning', to: '/inventory?new=1' },
    { label: 'Log Risk', icon: ShieldAlert, tone: 'destructive', to: '/risk?new=1' },
  ];

  const isEmptyWorkspace =
    !primaryLoading && !hasError && contacts.length === 0 && deals.length === 0 && products.length === 0;

  if (primaryLoading) {
    return <DashboardSkeleton />;
  }

  const revenueSummary = `Revenue and operating result for ${rangeMeta.label}. Total revenue ${formatMoney(
    sumBy(metrics.revenueSeries, (item) => item.Revenue)
  )}, total profit ${formatMoney(sumBy(metrics.revenueSeries, (item) => item.Profit))}.`;
  const salesOrdersSummary = `Completed sales against booked orders for ${rangeMeta.label}. ${sumBy(
    metrics.salesOrdersSeries,
    (item) => item.Sales
  )} sales and ${sumBy(metrics.salesOrdersSeries, (item) => item.Orders)} orders.`;

  const lastUpdatedLabel = lastUpdated ? safeFormatDate(lastUpdated, 'h:mm a', '') : '';

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5">
      <div
        role="group"
        aria-label="Dashboard date range"
        className="inline-flex h-10 items-center rounded-lg border border-border bg-muted/60 p-1"
      >
        {DATE_RANGES.map((range) => {
          const active = dateRange === range.key;
          return (
            <button
              key={range.key}
              type="button"
              onClick={() => setDateRange(range.key)}
              aria-pressed={active}
              className={cn(
                'h-8 rounded-md px-2.5 text-xs font-semibold transition-colors',
                active
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {range.shortLabel}
            </button>
          );
        })}
      </div>

      <div className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground">
        <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="tabular-nums text-foreground">{format(now, 'MMM d, yyyy')}</span>
        <span className="h-3.5 w-px bg-border" aria-hidden="true" />
        <span className="font-semibold text-foreground">
          {currencyInfo.symbol} {currency}
        </span>
      </div>

      <Button
        variant="outline"
        size="icon"
        className="h-10 w-10"
        onClick={() => fetchRates(true)}
        disabled={ratesLoading}
        aria-label="Refresh exchange rates"
        title="Refresh exchange rates"
      >
        <RefreshCw className={cn('h-4 w-4', ratesLoading && 'animate-spin')} aria-hidden="true" />
      </Button>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle={`Welcome back, ${user?.first_name || user?.full_name || 'Admin'}. Here's what's happening with your business.`}
        actions={headerActions}
      />

      {hasError ? (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Some dashboard data failed to load</p>
              <p className="text-xs opacity-90">
                {failedQueries.length} dataset{failedQueries.length === 1 ? '' : 's'} returned an error. Totals may be incomplete.
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={handleRetryFailed} className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10">
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : null}

      {isEmptyWorkspace ? (
        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-primary/25 bg-primary/5 p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">Welcome to {profile.companyName || 'RiskFlow CRM'}</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Your workspace is currently empty. Add your own records or load sample demo data to explore dashboards, pipeline, inventory, and reports right away.
              </p>
            </div>
          </div>
          <Button onClick={handleSeedDemoData} disabled={isSeeding} className="shrink-0">
            {isSeeding ? (
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />
            )}
            {isSeeding ? 'Loading Demo Data...' : 'Load Sample Demo Data'}
          </Button>
        </div>
      ) : null}

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="rounded-2xl border border-border bg-card bg-[radial-gradient(circle_at_top_left,hsl(var(--primary)/0.08),transparent_48%)] p-5 shadow-sm sm:p-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(200px,0.85fr)]">
            <div className="flex min-w-0 flex-col justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm sm:h-14 sm:w-14">
                  <Building2 className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="break-words text-lg font-semibold leading-snug tracking-tight text-card-foreground sm:text-xl">
                      {profile.companyName || 'RiskFlow CRM'}
                    </h2>
                    <span className="shrink-0 rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                      Active
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-foreground">Business Overview</p>
                </div>
              </div>
              <div className="min-w-0 space-y-2">
                <p className="text-sm text-muted-foreground">
                  {metrics.healthScore >= 75
                    ? 'Operations are tracking well. Keep up the momentum.'
                    : 'A few operational items need attention before they become blockers.'}
                </p>
                <p className="break-words text-xs leading-relaxed text-muted-foreground">
                  {profile.companyAddress || 'Workspace address not configured'}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-muted/40 p-4 sm:p-5">
              <p className="text-sm font-semibold text-card-foreground">Business Health Score</p>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <span className={cn('text-5xl font-semibold leading-none tabular-nums', TONE_STYLES[healthMeta.tone].text)}>
                  {metrics.healthScore}
                </span>
                <span className="mb-1 text-lg tabular-nums text-muted-foreground">/100</span>
                <span
                  className={cn(
                    'mb-1 ml-auto rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                    TONE_STYLES[healthMeta.tone].badge
                  )}
                >
                  {healthMeta.label}
                </span>
              </div>
              <div className="mt-3.5 h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn('h-2 rounded-full transition-all duration-300', healthMeta.barClass)}
                  style={{ width: `${metrics.healthScore}%` }}
                />
              </div>
              <p className="mt-2.5 text-xs text-muted-foreground">{healthMeta.message}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <HeroMetric
            icon={TrendingUp}
            label={`Revenue (${rangeMeta.shortLabel})`}
            value={formatMoney(metrics.revenueInRange)}
            trend={metrics.revenueTrend}
            spark={metrics.sparkRevenue}
            strokeColor={CHART_PALETTE.success}
            tone="success"
            sparkLabel={`Revenue trend over ${rangeMeta.label}`}
          />
          <HeroMetric
            icon={Users}
            label={`New Contacts (${rangeMeta.shortLabel})`}
            value={metrics.contactsInRange.toLocaleString()}
            trend={metrics.contactsTrend}
            spark={metrics.sparkContacts}
            strokeColor={CHART_PALETTE.primary}
            tone="primary"
            sparkLabel={`New contacts trend over ${rangeMeta.label}`}
          />
          <HeroMetric
            icon={ShoppingCart}
            label={`Orders (${rangeMeta.shortLabel})`}
            value={metrics.ordersInRange.toLocaleString()}
            trend={metrics.ordersTrend}
            spark={metrics.sparkOrders}
            strokeColor={CHART_PALETTE.warning}
            tone="warning"
            sparkLabel={`Orders trend over ${rangeMeta.label}`}
          />
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {topCards.map((card) => (
          <MetricCard key={card.label} {...card} />
        ))}
      </section>

      <PanelCard title="Quick Actions" subtitle="Jump straight into creating records or resolving tasks.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {quickActions.map((action) => (
            <ActionButton key={action.label} {...action} onClick={() => navigate(action.to)} />
          ))}
        </div>
      </PanelCard>

      <section className="grid gap-5 xl:grid-cols-[1.1fr_1fr_0.8fr]">
        <PanelCard
          title="Revenue Overview"
          subtitle={`Revenue and operating result for ${rangeMeta.label.toLowerCase()}`}
          right={
            <span className="rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-xs font-medium text-muted-foreground">
              {rangeMeta.label}
            </span>
          }
        >
          <div className="h-[280px] w-full" role="img" aria-label={revenueSummary}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.revenueSeries} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="dashboardRevenueFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_PALETTE.primary} stopOpacity={0.22} />
                    <stop offset="95%" stopColor={CHART_PALETTE.primary} stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="dashboardProfitFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_PALETTE.success} stopOpacity={0.2} />
                    <stop offset="95%" stopColor={CHART_PALETTE.success} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={CHART_PALETTE.border} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: CHART_PALETTE.muted, fontSize: 12 }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: CHART_PALETTE.muted, fontSize: 12 }}
                  tickFormatter={(value) => formatMoneyCompact(value)}
                />
                <Tooltip content={<DashboardTooltip valueFormatter={(value) => formatMoney(value)} />} />
                <Area
                  type="monotone"
                  dataKey="Revenue"
                  stroke={CHART_PALETTE.primary}
                  strokeWidth={2.5}
                  fill="url(#dashboardRevenueFill)"
                />
                <Area
                  type="monotone"
                  dataKey="Profit"
                  stroke={CHART_PALETTE.success}
                  strokeWidth={2.5}
                  fill="url(#dashboardProfitFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </PanelCard>

        <PanelCard
          title="Sales & Orders"
          subtitle="Completed sales against booked orders"
          right={
            <span className="rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-xs font-medium text-muted-foreground">
              {rangeMeta.label}
            </span>
          }
        >
          <div className="h-[280px] w-full" role="img" aria-label={salesOrdersSummary}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.salesOrdersSeries} margin={{ top: 10, right: 8, left: -16, bottom: 0 }} barGap={8}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={CHART_PALETTE.border} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: CHART_PALETTE.muted, fontSize: 12 }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  tick={{ fill: CHART_PALETTE.muted, fontSize: 12 }}
                />
                <Tooltip
                  cursor={{ fill: 'hsl(var(--muted) / 0.5)' }}
                  content={<DashboardTooltip valueFormatter={(value) => toNumber(value).toLocaleString()} />}
                />
                <Bar dataKey="Sales" fill={CHART_PALETTE.primary} radius={[6, 6, 0, 0]} />
                <Bar dataKey="Orders" fill={CHART_PALETTE.success} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </PanelCard>

        <div className="space-y-5">
          <PanelCard title="Recent Activity">
            {recentActivity.length ? (
              <div className="space-y-2.5">
                {recentActivity.map((item) => (
                  <ActivityItem key={item.id} {...item} />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={ActivityIcon}
                title="No activity yet"
                description="Recent actions across contacts, deals, and orders will appear here."
              />
            )}
          </PanelCard>

          <PanelCard title="Inventory & Risk Snapshot">
            <div className="space-y-2.5">
              {snapshotItems.map((item) => (
                <SnapshotItem key={item.label} {...item} />
              ))}
            </div>
          </PanelCard>
        </div>
      </section>

      <PanelCard
        title="Exchange Rates (vs USD)"
        subtitle={
          lastUpdatedLabel
            ? `Updated ${lastUpdatedLabel}`
            : ratesSource === 'fallback'
              ? 'Using offline fallback rates'
              : 'Live rates'
        }
        right={
          <Button variant="outline" size="sm" onClick={() => fetchRates(true)} disabled={ratesLoading}>
            <RefreshCw className={cn('mr-2 h-3.5 w-3.5', ratesLoading && 'animate-spin')} aria-hidden="true" />
            Refresh
          </Button>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {fxPreview.map((item) => (
            <FxRateCard
              key={item.code}
              code={item.code}
              symbol={item.symbol}
              value={formatConvertedMoney(toNumber(rates?.[item.code]), item.code)}
              selected={item.code === currency}
            />
          ))}
        </div>
      </PanelCard>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <p className="text-sm font-medium text-muted-foreground">Closed Revenue</p>
          <p className="mt-2 truncate text-2xl font-semibold tabular-nums tracking-tight text-card-foreground sm:text-3xl">
            {formatMoney(metrics.wonRevenue)}
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">{metrics.activeDeals.length.toLocaleString()} deals still in pipeline</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <p className="text-sm font-medium text-muted-foreground">Supplier Spend</p>
          <p className="mt-2 truncate text-2xl font-semibold tabular-nums tracking-tight text-card-foreground sm:text-3xl">
            {formatMoney(metrics.supplierSpend)}
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">{purchaseOrders.length.toLocaleString()} purchase orders processed</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <p className="text-sm font-medium text-muted-foreground">Operating Costs</p>
          <p className="mt-2 truncate text-2xl font-semibold tabular-nums tracking-tight text-card-foreground sm:text-3xl">
            {formatMoney(metrics.expenseTotal)}
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">{expenses.length.toLocaleString()} expenses recorded</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <p className="text-sm font-medium text-muted-foreground">Gross Profit</p>
          <p className="mt-2 truncate text-2xl font-semibold tabular-nums tracking-tight text-card-foreground sm:text-3xl">
            {formatMoney(metrics.grossProfit)}
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">
            <span className="tabular-nums">{formatMoney(metrics.cashCollected)}</span> cash collected so far
          </p>
        </div>
      </section>
    </div>
  );
}
