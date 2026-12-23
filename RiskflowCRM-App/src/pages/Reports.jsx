import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  eachMonthOfInterval,
  endOfDay,
  endOfMonth,
  format,
  startOfDay,
  startOfMonth,
  startOfYear,
  subDays,
  subMonths,
} from 'date-fns';
import {
  AlertCircle,
  BarChart3,
  Download,
  FileSpreadsheet,
  Mail,
  MessageCircle,
  Printer,
  RefreshCw,
} from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import { useCurrency } from '@/lib/CurrencyContext';
import { useBusiness } from '@/lib/BusinessContext';
import { isWithinDateRange, safeParseDate } from '@/lib/dateUtils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { exportRowsToCsv, exportRowsToOds, exportRowsToPdf } from '@/lib/dataPortability';
import { buildReportMessage, openEmailWorkflow, openWhatsAppWorkflow } from '@/lib/workflowLinks';
import { cn } from '@/lib/utils';

const DATE_RANGES = [
  { key: '30D', shortLabel: '30D', label: 'Last 30 Days' },
  { key: '90D', shortLabel: '90D', label: 'Last 90 Days' },
  { key: '6M', shortLabel: '6M', label: 'Last 6 Months' },
  { key: 'YTD', shortLabel: 'YTD', label: 'Year to Date' },
  { key: 'ALL', shortLabel: 'All', label: 'All Time' },
];

const CHART_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
  'hsl(265, 60%, 58%)',
];

const CONTACT_STATUS_COLORS = {
  lead: 'hsl(var(--chart-4))',
  prospect: 'hsl(var(--chart-3))',
  customer: 'hsl(var(--chart-2))',
  churned: 'hsl(var(--chart-5))',
};

const KYC_STATUS_COLORS = {
  pending: 'hsl(var(--chart-3))',
  in_review: 'hsl(var(--chart-4))',
  approved: 'hsl(var(--chart-2))',
  rejected: 'hsl(var(--chart-5))',
};

const RISK_SEVERITY_COLORS = {
  Critical: 'hsl(0, 72%, 51%)',
  High: 'hsl(25, 90%, 52%)',
  Medium: 'hsl(45, 92%, 50%)',
  Low: 'hsl(var(--chart-2))',
};

const AXIS_TICK = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' };
const GRID_STROKE = 'hsl(var(--border))';

// Values can arrive as text; non-numeric values count as 0 so sums never concatenate or become NaN.
const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const sumBy = (items, picker) => items.reduce((sum, item) => sum + toNumber(picker(item)), 0);

const titleCase = (value) =>
  String(value || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

function buildReportBuckets(rangeKey, now, allDates) {
  const end = endOfDay(now);

  if (rangeKey === '30D') {
    const start = startOfDay(subDays(now, 29));
    const buckets = Array.from({ length: 6 }, (_, index) => {
      const bucketStart = startOfDay(subDays(now, (5 - index) * 5 + 4));
      const bucketEnd = index === 5 ? end : endOfDay(subDays(now, (5 - index) * 5));
      return {
        label: format(bucketEnd, 'MMM d'),
        start: bucketStart,
        end: bucketEnd,
      };
    });
    return { start, end, buckets };
  }

  if (rangeKey === '90D') {
    const start = startOfDay(subDays(now, 89));
    const buckets = Array.from({ length: 6 }, (_, index) => {
      const bucketStart = startOfDay(subDays(now, (5 - index) * 15 + 14));
      const bucketEnd = index === 5 ? end : endOfDay(subDays(now, (5 - index) * 15));
      return {
        label: format(bucketEnd, 'MMM d'),
        start: bucketStart,
        end: bucketEnd,
      };
    });
    return { start, end, buckets };
  }

  if (rangeKey === 'YTD') {
    const start = startOfYear(now);
    const months = eachMonthOfInterval({ start, end: now });
    const buckets = months.map((month, index) => ({
      label: format(month, 'MMM'),
      start: startOfMonth(month),
      end: index === months.length - 1 ? end : endOfMonth(month),
    }));
    return { start, end, buckets };
  }

  if (rangeKey === 'ALL') {
    const validTimestamps = allDates
      .map((date) => safeParseDate(date))
      .filter(Boolean)
      .map((date) => date.getTime())
      .filter((time) => time <= end.getTime());

    const earliestDate = validTimestamps.length ? new Date(Math.min(...validTimestamps)) : subMonths(now, 5);
    const minWindowStart = startOfMonth(subMonths(now, 5));
    const maxWindowStart = startOfMonth(subMonths(now, 11));
    const monthStart =
      earliestDate < maxWindowStart
        ? maxWindowStart
        : earliestDate > minWindowStart
          ? minWindowStart
          : startOfMonth(earliestDate);

    const months = eachMonthOfInterval({ start: monthStart, end: now });
    const buckets = months.map((month, index) => ({
      label: months.length > 6 ? format(month, "MMM ''yy") : format(month, 'MMM'),
      start: startOfMonth(month),
      end: index === months.length - 1 ? end : endOfMonth(month),
    }));
    return { start: null, end: null, buckets };
  }

  // Default: 6M
  const start = startOfMonth(subMonths(now, 5));
  const buckets = Array.from({ length: 6 }, (_, index) => {
    const month = subMonths(now, 5 - index);
    return {
      label: format(month, 'MMM'),
      start: startOfMonth(month),
      end: index === 5 ? end : endOfMonth(month),
    };
  });
  return { start, end, buckets };
}

function ChartTooltip({ active, payload, label, seriesFormats, valueFormatter, formatMoney }) {
  if (!active || !payload?.length) {
    return null;
  }

  return (
    <div className="rounded-xl border border-border bg-popover px-3.5 py-2.5 text-xs text-popover-foreground shadow-lg">
      {label ? <p className="mb-1.5 font-semibold text-foreground">{label}</p> : null}
      <div className="space-y-1">
        {payload.map((entry, index) => {
          const key = entry.dataKey || entry.name;
          const formatType = seriesFormats?.[key] || seriesFormats?.[entry.name];
          const formatted = valueFormatter
            ? valueFormatter(entry.value, key, entry)
            : formatType === 'currency'
              ? formatMoney(toNumber(entry.value))
              : formatType === 'score'
                ? `${toNumber(entry.value)} / 100`
                : toNumber(entry.value).toLocaleString();

          return (
            <div key={`${key}-${index}`} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: entry.color || entry.payload?.fill || CHART_COLORS[index % CHART_COLORS.length] }}
                />
                {entry.name}
              </span>
              <span className="font-semibold tabular-nums text-popover-foreground">{formatted}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ChartCard({ title, subtitle, children, className = '' }) {
  return (
    <div className={cn('min-w-0 rounded-xl border border-border bg-card p-5 shadow-sm print:break-inside-avoid', className)}>
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-card-foreground">{title}</h3>
        {subtitle ? <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p> : null}
      </div>
      {children}
    </div>
  );
}

function PieBreakdown({ data, ariaLabel, valueFormatter, formatMoney, emptyMessage }) {
  if (!data.length) {
    return <p className="py-16 text-center text-sm text-muted-foreground">{emptyMessage}</p>;
  }

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <div className="h-[220px] w-full shrink-0 sm:w-[55%]" role="img" aria-label={ariaLabel}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              innerRadius={52}
              outerRadius={84}
              paddingAngle={3}
              dataKey="value"
              nameKey="name"
              strokeWidth={0}
            >
              {data.map((item) => (
                <Cell key={item.key || item.name} fill={item.color} />
              ))}
            </Pie>
            <Tooltip
              content={
                <ChartTooltip
                  formatMoney={formatMoney}
                  valueFormatter={(value) =>
                    valueFormatter ? valueFormatter(value) : toNumber(value).toLocaleString()
                  }
                />
              }
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="w-full min-w-0 space-y-2.5 sm:flex-1">
        {data.map((item) => (
          <div key={item.key || item.name} className="flex items-center gap-2.5">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: item.color }}
              aria-hidden="true"
            />
            <span className="truncate text-xs text-muted-foreground">{item.name}</span>
            <span className="ml-auto shrink-0 text-xs font-semibold tabular-nums text-card-foreground">
              {valueFormatter ? valueFormatter(item.value) : toNumber(item.value).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Reports() {
  const { formatMoney, formatMoneyCompact } = useCurrency();
  const { profile } = useBusiness();
  const [dateRange, setDateRange] = useState('6M');

  const contactsQuery = useQuery({ queryKey: ['contacts'], queryFn: () => crmClient.entities.Contact.list() });
  const dealsQuery = useQuery({ queryKey: ['deals'], queryFn: () => crmClient.entities.Deal.list() });
  const risksQuery = useQuery({ queryKey: ['risks'], queryFn: () => crmClient.entities.RiskAssessment.list() });
  const onboardingQuery = useQuery({ queryKey: ['onboarding'], queryFn: () => crmClient.entities.OnboardingClient.list() });
  const productsQuery = useQuery({ queryKey: ['products'], queryFn: () => crmClient.products.list() });
  const salesQuery = useQuery({ queryKey: ['sales'], queryFn: () => crmClient.sales.list() });
  const purchaseOrdersQuery = useQuery({ queryKey: ['purchase-orders'], queryFn: () => crmClient.purchases.list() });
  const expensesQuery = useQuery({ queryKey: ['expenses'], queryFn: () => crmClient.expenses.list() });
  const quotesQuery = useQuery({ queryKey: ['quotes'], queryFn: () => crmClient.quotes.list() });
  const salesOrdersQuery = useQuery({ queryKey: ['sales-orders'], queryFn: () => crmClient.salesOrders.list() });
  const paymentsQuery = useQuery({ queryKey: ['payments'], queryFn: () => crmClient.payments.list() });
  const approvalsQuery = useQuery({ queryKey: ['approvals'], queryFn: () => crmClient.approvals.list() });

  const allQueries = [
    contactsQuery,
    dealsQuery,
    risksQuery,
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
  const onboarding = onboardingQuery.data ?? [];
  const products = productsQuery.data ?? [];
  const sales = salesQuery.data ?? [];
  const purchaseOrders = purchaseOrdersQuery.data ?? [];
  const expenses = expensesQuery.data ?? [];
  const quotes = quotesQuery.data ?? [];
  const salesOrders = salesOrdersQuery.data ?? [];
  const payments = paymentsQuery.data ?? [];
  const approvals = approvalsQuery.data ?? [];

  const loading = allQueries.some((query) => query.isPending);
  const failedQueries = allQueries.filter((query) => query.isError);
  const hasError = failedQueries.length > 0;

  const handleRetryFailed = () => {
    failedQueries.forEach((query) => query.refetch());
  };

  const isEmpty =
    contacts.length === 0 &&
    deals.length === 0 &&
    risks.length === 0 &&
    onboarding.length === 0 &&
    products.length === 0 &&
    sales.length === 0 &&
    purchaseOrders.length === 0 &&
    expenses.length === 0 &&
    quotes.length === 0 &&
    salesOrders.length === 0 &&
    payments.length === 0 &&
    approvals.length === 0;

  const now = useMemo(() => new Date(), []);
  const rangeMeta = DATE_RANGES.find((item) => item.key === dateRange) || DATE_RANGES[2];

  const reportData = useMemo(() => {
    const allDates = [
      ...contacts.map((item) => item.created_date),
      ...deals.map((item) => item.created_date),
      ...sales.map((item) => item.sale_date),
      ...purchaseOrders.map((item) => item.order_date),
      ...expenses.map((item) => item.expense_date),
      ...quotes.map((item) => item.quote_date || item.created_date),
      ...salesOrders.map((item) => item.order_date || item.created_date),
      ...payments.map((item) => item.payment_date || item.created_date),
    ];

    const { start, end, buckets } = buildReportBuckets(dateRange, now, allDates);

    const inRange = (dateValue) => {
      if (!start && !end) {
        return true;
      }
      return isWithinDateRange(dateValue, start, end);
    };

    const filteredContacts = contacts.filter((c) => inRange(c.created_date));
    const filteredDeals = deals.filter((d) => inRange(d.updated_date || d.created_date));
    const filteredRisks = risks.filter((r) => inRange(r.updated_date || r.created_date));
    const filteredOnboarding = onboarding.filter((o) => inRange(o.updated_date || o.created_date));
    const filteredSales = sales.filter((s) => inRange(s.sale_date));
    const filteredCompletedSales = filteredSales.filter((sale) => sale.payment_status !== 'refunded');
    const filteredPurchases = purchaseOrders.filter((o) => inRange(o.order_date));
    const filteredExpenses = expenses.filter((e) => inRange(e.expense_date));
    const filteredQuotes = quotes.filter((q) => inRange(q.quote_date || q.created_date));
    const filteredSalesOrders = salesOrders.filter((o) => inRange(o.order_date || o.created_date));
    const filteredPayments = payments.filter((p) => inRange(p.payment_date || p.created_date));
    const filteredApprovals = approvals.filter((a) => inRange(a.created_date));

    const wonDeals = filteredDeals.filter((d) => d.stage === 'closed_won');
    const lostDeals = filteredDeals.filter((d) => d.stage === 'closed_lost');
    const closedTotal = wonDeals.length + lostDeals.length;
    const winRate = closedTotal > 0 ? Math.round((wonDeals.length / closedTotal) * 100) : 0;
    const avgDealSize =
      filteredDeals.length > 0 ? Math.round(sumBy(filteredDeals, (d) => d.value) / filteredDeals.length) : 0;
    const totalRevenue = sumBy(wonDeals, (d) => d.value);
    const openRisks = filteredRisks.filter((r) => r.status !== 'resolved' && r.status !== 'accepted').length;
    const inventoryValue = sumBy(products, (p) => p.inventory_value);
    const salesRevenue = sumBy(filteredCompletedSales, (s) => s.total_amount);
    const lowStockProducts = products.filter(
      (p) => p.status === 'active' && toNumber(p.stock_quantity) <= toNumber(p.reorder_level)
    );
    const lowStockCount = lowStockProducts.length;
    const expenseTotal = sumBy(filteredExpenses, (e) => e.amount);
    const purchaseTotal = sumBy(filteredPurchases, (o) => o.total_amount);
    const operatingResult = totalRevenue + salesRevenue - expenseTotal - purchaseTotal;
    const quoteValue = sumBy(filteredQuotes, (q) => q.total_amount);
    const orderValue = sumBy(filteredSalesOrders, (o) => o.total_amount);
    const cashCollected = sumBy(filteredPayments, (p) => p.amount);
    const approvalBacklog = filteredApprovals.filter((a) => a.status === 'pending').length;

    const stageData = ['discovery', 'proposal', 'negotiation', 'closed_won', 'closed_lost'].map((stage) => {
      const stageDeals = filteredDeals.filter((d) => d.stage === stage);
      return {
        name: titleCase(stage),
        Count: stageDeals.length,
        Value: sumBy(stageDeals, (d) => d.value),
      };
    });

    const statusData = ['lead', 'prospect', 'customer', 'churned']
      .map((status) => ({
        key: status,
        name: titleCase(status),
        value: filteredContacts.filter((c) => c.status === status).length,
        color: CONTACT_STATUS_COLORS[status],
      }))
      .filter((item) => item.value > 0);

    const sourceData = ['website', 'referral', 'cold_call', 'event', 'social_media', 'other']
      .map((source) => ({
        name: titleCase(source),
        Count: filteredContacts.filter((c) => c.source === source).length,
      }))
      .filter((item) => item.Count > 0);

    const riskCatData = ['credit', 'market', 'operational', 'liquidity', 'compliance', 'strategic']
      .map((category) => ({
        name: titleCase(category),
        Critical: filteredRisks.filter((r) => r.category === category && r.severity === 'critical').length,
        High: filteredRisks.filter((r) => r.category === category && r.severity === 'high').length,
        Medium: filteredRisks.filter((r) => r.category === category && r.severity === 'medium').length,
        Low: filteredRisks.filter((r) => r.category === category && r.severity === 'low').length,
      }))
      .filter((item) => item.Critical + item.High + item.Medium + item.Low > 0);

    const monthly = buckets.map((bucket) => ({
      month: bucket.label,
      Contacts: contacts.filter((c) => isWithinDateRange(c.created_date, bucket.start, bucket.end)).length,
      Deals: deals.filter((d) => isWithinDateRange(d.created_date, bucket.start, bucket.end)).length,
      Revenue: sumBy(
        deals.filter(
          (d) =>
            d.stage === 'closed_won' &&
            isWithinDateRange(d.updated_date || d.created_date, bucket.start, bucket.end)
        ),
        (d) => d.value
      ),
    }));

    const kycData = ['pending', 'in_review', 'approved', 'rejected']
      .map((status) => ({
        key: status,
        name: titleCase(status),
        value: filteredOnboarding.filter((o) => o.kyc_status === status).length,
        color: KYC_STATUS_COLORS[status],
      }))
      .filter((item) => item.value > 0);

    const radarData = ['credit', 'market', 'operational', 'liquidity', 'compliance', 'strategic'].map((cat) => {
      const catRisks = filteredRisks.filter((r) => r.category === cat);
      const avgImpact =
        catRisks.length > 0
          ? Math.round(sumBy(catRisks, (r) => r.impact_score) / catRisks.length)
          : 0;
      return { category: titleCase(cat), Impact: avgImpact };
    });

    const inventoryCategoryEntries = Object.entries(
      products.reduce((acc, product) => {
        const key = (product.category || 'general').toLowerCase();
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {})
    ).sort(([a], [b]) => a.localeCompare(b));

    const inventoryCategoryData = inventoryCategoryEntries.map(([key, value], index) => ({
      key,
      name: titleCase(key),
      value,
      color: CHART_COLORS[index % CHART_COLORS.length],
    }));

    const stockValueData = products
      .slice()
      .sort((a, b) => toNumber(b.inventory_value) - toNumber(a.inventory_value))
      .slice(0, 6)
      .map((product) => ({
        name: product.name,
        Stock: toNumber(product.stock_quantity),
        Value: toNumber(product.inventory_value),
      }));

    const salesMonthly = buckets.map((bucket) => {
      const bucketSales = sales.filter(
        (sale) => sale.payment_status !== 'refunded' && isWithinDateRange(sale.sale_date, bucket.start, bucket.end)
      );
      return {
        month: bucket.label,
        Orders: bucketSales.length,
        Revenue: sumBy(bucketSales, (sale) => sale.total_amount),
      };
    });

    const financeMonthly = buckets.map((bucket) => {
      const bucketExpenses = expenses.filter((e) => isWithinDateRange(e.expense_date, bucket.start, bucket.end));
      const bucketPurchases = purchaseOrders.filter((o) => isWithinDateRange(o.order_date, bucket.start, bucket.end));
      return {
        month: bucket.label,
        Expenses: sumBy(bucketExpenses, (e) => e.amount),
        Purchases: sumBy(bucketPurchases, (o) => o.total_amount),
      };
    });

    const expenseCategoryEntries = Object.entries(
      filteredExpenses.reduce((acc, expense) => {
        const key = (expense.category || 'operations').toLowerCase();
        acc[key] = (acc[key] || 0) + toNumber(expense.amount);
        return acc;
      }, {})
    ).sort(([, a], [, b]) => b - a);

    const expenseCategoryData = expenseCategoryEntries.map(([key, value], index) => ({
      key,
      name: titleCase(key),
      value,
      color: CHART_COLORS[index % CHART_COLORS.length],
    }));

    return {
      filteredRisks,
      filteredCompletedSales,
      filteredExpenses,
      filteredPurchases,
      lowStockProducts,
      winRate,
      avgDealSize,
      totalRevenue,
      openRisks,
      inventoryValue,
      salesRevenue,
      lowStockCount,
      expenseTotal,
      purchaseTotal,
      operatingResult,
      quoteValue,
      orderValue,
      cashCollected,
      approvalBacklog,
      stageData,
      statusData,
      sourceData,
      riskCatData,
      monthly,
      kycData,
      radarData,
      inventoryCategoryData,
      stockValueData,
      salesMonthly,
      financeMonthly,
      expenseCategoryData,
    };
  }, [
    approvals,
    contacts,
    dateRange,
    deals,
    expenses,
    now,
    onboarding,
    payments,
    products,
    purchaseOrders,
    quotes,
    risks,
    sales,
    salesOrders,
  ]);

  const kpiRows = useMemo(
    () => [
      { label: 'Deal Revenue', value: formatMoney(reportData.totalRevenue) },
      { label: 'Win Rate', value: `${reportData.winRate}%` },
      { label: 'Avg Deal Size', value: formatMoney(reportData.avgDealSize) },
      { label: 'Open Risks', value: reportData.openRisks.toLocaleString() },
      { label: 'Inventory Value', value: formatMoney(reportData.inventoryValue) },
      { label: 'Sales Revenue', value: formatMoney(reportData.salesRevenue) },
      { label: 'Low Stock', value: reportData.lowStockCount.toLocaleString() },
      { label: 'Products', value: products.length.toLocaleString() },
      { label: 'Expenses', value: formatMoney(reportData.expenseTotal) },
      { label: 'Purchases', value: formatMoney(reportData.purchaseTotal) },
      { label: 'Operating Result', value: formatMoney(reportData.operatingResult) },
      { label: 'Quotes', value: formatMoney(reportData.quoteValue) },
      { label: 'Sales Orders', value: formatMoney(reportData.orderValue) },
      { label: 'Cash Collected', value: formatMoney(reportData.cashCollected) },
      { label: 'Approval Backlog', value: reportData.approvalBacklog.toLocaleString() },
    ],
    [formatMoney, products.length, reportData]
  );

  const reportRows = useMemo(
    () => [
      ...kpiRows.map((row) => ({ report: `Executive Summary (${rangeMeta.label})`, metric: row.label, value: row.value })),
      ...reportData.lowStockProducts.map((product) => ({
        report: 'Inventory Risk',
        metric: product.name,
        value: `${toNumber(product.stock_quantity)} in stock, reorder at ${toNumber(product.reorder_level)}`,
      })),
      ...reportData.filteredExpenses.map((expense) => ({
        report: 'Expenses',
        metric: expense.title || expense.category || 'Expense',
        value: formatMoney(toNumber(expense.amount)),
      })),
      ...reportData.filteredCompletedSales.map((sale) => ({
        report: 'Sales',
        metric: sale.product_name || 'Sale',
        value: formatMoney(toNumber(sale.total_amount)),
      })),
    ],
    [formatMoney, kpiRows, rangeMeta.label, reportData.filteredCompletedSales, reportData.filteredExpenses, reportData.lowStockProducts]
  );

  const reportSummary = useMemo(
    () =>
      [
        `Range: ${rangeMeta.label}`,
        `Revenue: ${formatMoney(reportData.totalRevenue + reportData.salesRevenue)}`,
        `Inventory value: ${formatMoney(reportData.inventoryValue)}`,
        `Low stock items: ${reportData.lowStockCount}`,
        `Open approvals: ${reportData.approvalBacklog}`,
        `Operating result: ${formatMoney(reportData.operatingResult)}`,
      ].join('\n'),
    [formatMoney, rangeMeta.label, reportData]
  );

  const exportsDisabled = loading || isEmpty || reportRows.length === 0;

  const reportActions = (
    <div className="print-hidden flex flex-wrap items-center gap-1.5">
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1 px-2.5 text-xs [&_svg]:size-3.5"
        disabled={exportsDisabled}
        onClick={() => exportRowsToCsv(reportRows, `riskflow-report-${dateRange.toLowerCase()}`)}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        CSV
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1 px-2.5 text-xs [&_svg]:size-3.5"
        disabled={exportsDisabled}
        onClick={() => exportRowsToOds(reportRows, `riskflow-report-${dateRange.toLowerCase()}`)}
      >
        <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
        ODS
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1 px-2.5 text-xs [&_svg]:size-3.5"
        disabled={exportsDisabled}
        onClick={() =>
          exportRowsToPdf({
            rows: reportRows,
            label: `riskflow-report-${dateRange.toLowerCase()}`,
            title: `RiskFlow Business Report (${rangeMeta.label})`,
            subtitle: reportSummary,
          })
        }
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        PDF
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1 px-2.5 text-xs [&_svg]:size-3.5"
        disabled={exportsDisabled}
        onClick={() => window.print()}
      >
        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
        Print
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1 px-2.5 text-xs [&_svg]:size-3.5"
        disabled={exportsDisabled}
        onClick={() =>
          openEmailWorkflow({
            subject: `Scheduled RiskFlow report (${rangeMeta.label})`,
            body: buildReportMessage({ profile, reportName: `Business Report (${rangeMeta.label})`, summary: reportSummary }),
          })
        }
      >
        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
        Email
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1 px-2.5 text-xs [&_svg]:size-3.5"
        disabled={exportsDisabled}
        onClick={() =>
          openWhatsAppWorkflow({
            message: buildReportMessage({ profile, reportName: `Business Report (${rangeMeta.label})`, summary: reportSummary }),
          })
        }
      >
        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
        WhatsApp
      </Button>
    </div>
  );

  const errorBanner = hasError ? (
    <div
      role="alert"
      className="print-hidden mb-5 flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive sm:flex-row sm:items-center"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-semibold">Some report datasets failed to load</p>
          <p className="text-xs opacity-90">
            {failedQueries.length} dataset{failedQueries.length === 1 ? '' : 's'} returned an error. Metrics and exports may be incomplete.
          </p>
        </div>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={handleRetryFailed}
        className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10"
      >
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
        Retry
      </Button>
    </div>
  ) : null;

  if (loading) {
    return (
      <div aria-busy="true" aria-live="polite">
        <PageHeader title="Reports & Analytics" subtitle="Insights across your entire platform" actions={reportActions} />
        <span className="sr-only">Loading reports</span>
        <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-5">
          {Array.from({ length: 15 }, (_, index) => (
            <div key={index} className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card p-4">
              <Skeleton className="h-7 w-20" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton className="h-[320px] rounded-xl" />
          <Skeleton className="h-[320px] rounded-xl" />
          <Skeleton className="h-[320px] rounded-xl" />
          <Skeleton className="h-[320px] rounded-xl" />
        </div>
      </div>
    );
  }

  if (isEmpty && !hasError) {
    return (
      <div>
        <PageHeader title="Reports & Analytics" subtitle="Insights across your entire platform" actions={reportActions} />
        <div className="rounded-xl border border-border bg-card py-16">
          <EmptyState
            icon={BarChart3}
            title="No data yet"
            description="Add contacts, deals, sales, or risks to start generating analytics and board-ready reports here."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Analytics"
        subtitle={`Performance insights across your platform — ${rangeMeta.label}`}
        actions={reportActions}
      />

      {errorBanner}

      <div className="print-hidden rounded-2xl border border-primary/20 bg-primary/5 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Report Export & Workflow Center</h3>
            <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">
              Filter by reporting window, print cleanly, or export board-ready reports as PDF, CSV, or ODS.
            </p>
          </div>
          <div
            role="group"
            aria-label="Report date range"
            className="inline-flex w-fit items-center rounded-lg border border-border bg-card p-1"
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
                    'h-8 rounded-md px-3 text-xs font-semibold transition-colors',
                    active
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {range.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        {kpiRows.map((kpi) => (
          <div key={kpi.label} className="min-w-0 rounded-xl border border-border bg-card p-4 text-center shadow-sm">
            <p className="truncate min-w-0 text-lg font-bold tabular-nums text-card-foreground sm:text-2xl">
              {kpi.value}
            </p>
            <p className="mt-1 truncate text-xs text-muted-foreground">{kpi.label}</p>
          </div>
        ))}
      </div>

      {/* Monthly Trends */}
      <ChartCard title="Activity Trends" subtitle={`New contacts and deals — ${rangeMeta.label}`}>
        <div
          className="h-[260px] w-full"
          role="img"
          aria-label={`Activity trends showing new contacts and deals for ${rangeMeta.label}`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={reportData.monthly} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="reportsContactsFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={CHART_COLORS[0]} stopOpacity={0.2} />
                  <stop offset="95%" stopColor={CHART_COLORS[0]} stopOpacity={0} />
                </linearGradient>
                <linearGradient id="reportsDealsFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={CHART_COLORS[1]} stopOpacity={0.2} />
                  <stop offset="95%" stopColor={CHART_COLORS[1]} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
              <XAxis dataKey="month" tick={AXIS_TICK} axisLine={false} tickLine={false} />
              <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip
                content={
                  <ChartTooltip
                    formatMoney={formatMoney}
                    seriesFormats={{ Contacts: 'number', Deals: 'number' }}
                  />
                }
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Area type="monotone" dataKey="Contacts" stroke={CHART_COLORS[0]} strokeWidth={2} fill="url(#reportsContactsFill)" />
              <Area type="monotone" dataKey="Deals" stroke={CHART_COLORS[1]} strokeWidth={2} fill="url(#reportsDealsFill)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Deal Pipeline" subtitle={`Deal count per stage (${rangeMeta.label})`}>
          <div className="h-[250px] w-full" role="img" aria-label={`Deal pipeline count by stage for ${rangeMeta.label}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={reportData.stageData} margin={{ top: 0, right: 4, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="name" tick={{ ...AXIS_TICK, fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  cursor={{ fill: 'hsl(var(--muted) / 0.5)' }}
                  content={
                    <ChartTooltip
                      formatMoney={formatMoney}
                      seriesFormats={{ Count: 'number', Value: 'currency' }}
                    />
                  }
                />
                <Bar dataKey="Count" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Contact Status" subtitle={`Distribution by lifecycle stage (${rangeMeta.label})`}>
          <PieBreakdown
            data={reportData.statusData}
            ariaLabel={`Contact status distribution for ${rangeMeta.label}`}
            formatMoney={formatMoney}
            emptyMessage="No contacts in this period"
          />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Risks by Category & Severity" subtitle={`Distribution across categories (${rangeMeta.label})`}>
          {reportData.riskCatData.length > 0 ? (
            <div className="h-[250px] w-full" role="img" aria-label={`Risks by category and severity for ${rangeMeta.label}`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reportData.riskCatData} margin={{ top: 0, right: 4, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="name" tick={{ ...AXIS_TICK, fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: 'hsl(var(--muted) / 0.5)' }}
                    content={
                      <ChartTooltip
                        formatMoney={formatMoney}
                        seriesFormats={{ Critical: 'number', High: 'number', Medium: 'number', Low: 'number' }}
                      />
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Critical" stackId="a" fill={RISK_SEVERITY_COLORS.Critical} />
                  <Bar dataKey="High" stackId="a" fill={RISK_SEVERITY_COLORS.High} />
                  <Bar dataKey="Medium" stackId="a" fill={RISK_SEVERITY_COLORS.Medium} />
                  <Bar dataKey="Low" stackId="a" fill={RISK_SEVERITY_COLORS.Low} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">No risk data in this period</p>
          )}
        </ChartCard>

        <ChartCard title="Risk Impact by Category" subtitle={`Average impact score per category (${rangeMeta.label})`}>
          {reportData.filteredRisks.length > 0 ? (
            <div className="h-[250px] w-full" role="img" aria-label={`Average risk impact score by category for ${rangeMeta.label}`}>
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={reportData.radarData}>
                  <PolarGrid stroke={GRID_STROKE} />
                  <PolarAngleAxis dataKey="category" tick={AXIS_TICK} />
                  <Radar
                    name="Avg Impact"
                    dataKey="Impact"
                    stroke={RISK_SEVERITY_COLORS.Critical}
                    fill={RISK_SEVERITY_COLORS.Critical}
                    fillOpacity={0.22}
                    strokeWidth={2}
                  />
                  <Tooltip
                    content={
                      <ChartTooltip
                        formatMoney={formatMoney}
                        seriesFormats={{ Impact: 'score' }}
                      />
                    }
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">No risk data in this period</p>
          )}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Lead Sources" subtitle={`Where your contacts come from (${rangeMeta.label})`}>
          {reportData.sourceData.length > 0 ? (
            <div className="h-[220px] w-full" role="img" aria-label={`Lead sources breakdown for ${rangeMeta.label}`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reportData.sourceData} layout="vertical" margin={{ top: 0, right: 12, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} horizontal={false} />
                  <XAxis type="number" tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
                  <YAxis dataKey="name" type="category" tick={AXIS_TICK} axisLine={false} tickLine={false} width={90} />
                  <Tooltip
                    cursor={{ fill: 'hsl(var(--muted) / 0.5)' }}
                    content={
                      <ChartTooltip
                        formatMoney={formatMoney}
                        seriesFormats={{ Count: 'number' }}
                      />
                    }
                  />
                  <Bar dataKey="Count" fill={CHART_COLORS[3]} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">No contacts in this period</p>
          )}
        </ChartCard>

        <ChartCard title="KYC Status Distribution" subtitle={`Onboarding verification status (${rangeMeta.label})`}>
          <PieBreakdown
            data={reportData.kycData}
            ariaLabel={`KYC verification status distribution for ${rangeMeta.label}`}
            formatMoney={formatMoney}
            emptyMessage="No onboarding records in this period"
          />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Inventory Category Mix" subtitle="Current products by category">
          <PieBreakdown
            data={reportData.inventoryCategoryData}
            ariaLabel="Inventory mix showing number of products per category"
            formatMoney={formatMoney}
            emptyMessage="No product data yet"
          />
        </ChartCard>

        <ChartCard title="Stock Value by Product" subtitle="Highest current inventory value on hand">
          {reportData.stockValueData.length > 0 ? (
            <div className="h-[220px] w-full" role="img" aria-label="Top products by current inventory stock value">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reportData.stockValueData} margin={{ top: 0, right: 10, left: -6, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="name" tick={{ ...AXIS_TICK, fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(value) => formatMoneyCompact(value)}
                  />
                  <Tooltip
                    cursor={{ fill: 'hsl(var(--muted) / 0.5)' }}
                    content={
                      <ChartTooltip
                        formatMoney={formatMoney}
                        seriesFormats={{ Value: 'currency', Stock: 'number' }}
                      />
                    }
                  />
                  <Bar dataKey="Value" fill={CHART_COLORS[1]} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">No product data yet</p>
          )}
        </ChartCard>
      </div>

      <ChartCard title="Sales Trend" subtitle={`Order count and revenue — ${rangeMeta.label}`}>
        {sales.length > 0 ? (
          <div
            className="h-[270px] w-full"
            role="img"
            aria-label={`Sales trend comparing revenue and order count for ${rangeMeta.label}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={reportData.salesMonthly} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}>
                <defs>
                  <linearGradient id="salesReportRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_COLORS[1]} stopOpacity={0.22} />
                    <stop offset="95%" stopColor={CHART_COLORS[1]} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="month" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                <YAxis
                  yAxisId="left"
                  tick={AXIS_TICK}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(value) => formatMoneyCompact(value)}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={AXIS_TICK}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  content={
                    <ChartTooltip
                      formatMoney={formatMoney}
                      seriesFormats={{ Revenue: 'currency', Orders: 'number' }}
                    />
                  }
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="Revenue"
                  stroke={CHART_COLORS[1]}
                  strokeWidth={2.5}
                  fill="url(#salesReportRevenue)"
                />
                <Area
                  yAxisId="right"
                  type="monotone"
                  dataKey="Orders"
                  stroke={CHART_COLORS[0]}
                  strokeWidth={2}
                  fillOpacity={0}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="py-16 text-center text-sm text-muted-foreground">No sales data yet</p>
        )}
      </ChartCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Expense Categories" subtitle={`Operating cost breakdown (${rangeMeta.label})`}>
          <PieBreakdown
            data={reportData.expenseCategoryData}
            ariaLabel={`Operating expense categories breakdown for ${rangeMeta.label}`}
            formatMoney={formatMoney}
            valueFormatter={(value) => formatMoney(toNumber(value))}
            emptyMessage="No expenses in this period"
          />
        </ChartCard>

        <ChartCard title="Cost Movement" subtitle={`Expenses and procurement outflow — ${rangeMeta.label}`}>
          {expenses.length > 0 || purchaseOrders.length > 0 ? (
            <div
              className="h-[220px] w-full"
              role="img"
              aria-label={`Cost movement comparing expenses and purchase orders for ${rangeMeta.label}`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reportData.financeMonthly} margin={{ top: 0, right: 10, left: -6, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="month" tick={{ ...AXIS_TICK, fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(value) => formatMoneyCompact(value)}
                  />
                  <Tooltip
                    cursor={{ fill: 'hsl(var(--muted) / 0.5)' }}
                    content={
                      <ChartTooltip
                        formatMoney={formatMoney}
                        seriesFormats={{ Expenses: 'currency', Purchases: 'currency' }}
                      />
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Expenses" fill={CHART_COLORS[3]} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Purchases" fill={CHART_COLORS[2]} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">No accounting data yet</p>
          )}
        </ChartCard>
      </div>
    </div>
  );
}
