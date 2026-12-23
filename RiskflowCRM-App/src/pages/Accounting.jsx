import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { endOfMonth, format, startOfDay, startOfMonth, startOfYear, subDays, subMonths } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import Pagination, { paginate } from '@/components/shared/Pagination';
import ExpenseFormDialog from '@/components/accounting/ExpenseFormDialog';
import {
  AlertCircle,
  Clock,
  CreditCard,
  Landmark,
  Lock,
  MoreHorizontal,
  Plus,
  Receipt,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useBusiness } from '@/lib/BusinessContext';
import { useConfirm } from '@/lib/ConfirmContext';
import { useCurrency } from '@/lib/CurrencyContext';
import { getDaysSince, isWithinDateRange, safeFormatDate, safeParseDate } from '@/lib/dateUtils';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';

const CHART_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
];

const DATE_RANGES = [
  { key: '30d', label: '30D' },
  { key: '90d', label: '90D' },
  { key: '6m', label: '6M' },
  { key: 'ytd', label: 'YTD' },
  { key: 'all', label: 'All' },
];

const EXPENSE_STATUS_STYLES = {
  paid: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-400',
  pending: 'bg-amber-500/10 text-amber-700 border-amber-500/20 dark:text-amber-400',
  scheduled: 'bg-blue-500/10 text-blue-700 border-blue-500/20 dark:text-blue-400',
};

const isExcludedSale = (sale) => ['refunded', 'cancelled'].includes(String(sale?.payment_status || sale?.status || '').toLowerCase());
const isCancelledPo = (order) => String(order?.status || '').toLowerCase() === 'cancelled';

const getDealRevenueDate = (deal) =>
  deal?.close_date || deal?.expected_close_date || deal?.created_date || deal?.updated_date || null;

const getPoPaidAmount = (order) => {
  if (isCancelledPo(order)) return 0;
  const total = Number(order?.total_amount || 0);
  if (order?.payment_status === 'paid') return total;
  if (order?.payment_status === 'partially_paid') {
    const paid = Number(order?.amount_paid || 0);
    return Number.isFinite(paid) ? Math.min(total, Math.max(0, paid)) : 0;
  }
  return 0;
};

const getPoBalanceDue = (order) => {
  if (isCancelledPo(order)) return 0;
  if (order?.payment_status === 'paid') return 0;
  const total = Number(order?.total_amount || 0);
  if (order?.balance_due !== undefined && order?.balance_due !== null && order?.balance_due !== '') {
    const explicit = Number(order.balance_due);
    if (Number.isFinite(explicit)) return Math.max(0, explicit);
  }
  return Math.max(0, total - getPoPaidAmount(order));
};

const createEmptyBuckets = () => ({ '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 });

const addToBucket = (buckets, dateValue, amount) => {
  if (!Number.isFinite(amount) || amount <= 0) return;
  const days = getDaysSince(dateValue);
  const age = days === null ? 0 : Math.max(0, days);
  if (age <= 30) buckets['0-30'] += amount;
  else if (age <= 60) buckets['31-60'] += amount;
  else if (age <= 90) buckets['61-90'] += amount;
  else buckets['90+'] += amount;
};

function FinanceChartTooltip({ active, payload, label, formatMoney }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover text-popover-foreground border border-border rounded-lg p-3 shadow-lg text-xs">
      {label && <p className="font-semibold mb-1">{label}</p>}
      {payload.map((entry) => (
        <p key={entry.name} className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.stroke || entry.payload?.fill || entry.fill }} />
            {entry.name}
          </span>
          <b className="text-foreground">{formatMoney(entry.value)}</b>
        </p>
      ))}
    </div>
  );
}

export default function Accounting() {
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { can } = useAuth();
  const canManage = can('accounting.manage');
  const { profile } = useBusiness();
  const { formatMoney } = useCurrency();
  const confirm = useConfirm();

  const [rangeKey, setRangeKey] = useState('6m');
  const [expenseDialogOpen, setExpenseDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);

  const [expenseSearch, setExpenseSearch] = useState('');
  const [expenseCategory, setExpenseCategory] = useState('all');
  const [expenseStatus, setExpenseStatus] = useState('all');
  const [expenseSort, setExpenseSort] = useState('date_desc');
  const [expensePage, setExpensePage] = useState(1);

  // Deep link: ?new=1 opens Add Expense dialog for authorized users
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    if (canManage) {
      setEditingExpense(null);
      setExpenseDialogOpen(true);
    }
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, canManage]);

  const salesQuery = useQuery({ queryKey: ['sales'], queryFn: () => crmClient.sales.list('-sale_date') });
  const dealsQuery = useQuery({ queryKey: ['deals'], queryFn: () => crmClient.entities.Deal.list('-updated_date') });
  const expensesQuery = useQuery({ queryKey: ['expenses'], queryFn: () => crmClient.expenses.list('-expense_date') });
  const purchaseOrdersQuery = useQuery({ queryKey: ['purchase-orders'], queryFn: () => crmClient.purchases.list('-order_date') });
  const productsQuery = useQuery({ queryKey: ['products'], queryFn: () => crmClient.products.list('-created_date') });
  const paymentsQuery = useQuery({ queryKey: ['payments'], queryFn: () => crmClient.payments.list('-payment_date') });
  const salesOrdersQuery = useQuery({ queryKey: ['sales-orders'], queryFn: () => crmClient.salesOrders.list('-order_date') });

  const allSales = useMemo(() => salesQuery.data ?? [], [salesQuery.data]);
  const allDeals = useMemo(() => dealsQuery.data ?? [], [dealsQuery.data]);
  const allExpenses = useMemo(() => expensesQuery.data ?? [], [expensesQuery.data]);
  const allPurchaseOrders = useMemo(() => purchaseOrdersQuery.data ?? [], [purchaseOrdersQuery.data]);
  const allProducts = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);
  const allPayments = useMemo(() => paymentsQuery.data ?? [], [paymentsQuery.data]);
  const allSalesOrders = useMemo(() => salesOrdersQuery.data ?? [], [salesOrdersQuery.data]);

  const allQueries = [salesQuery, dealsQuery, expensesQuery, purchaseOrdersQuery, productsQuery, paymentsQuery, salesOrdersQuery];
  const loading = allQueries.some((q) => q.isPending);
  const hasError = allQueries.some((q) => q.isError);
  const errorMessage = allQueries.find((q) => q.isError)?.error?.message;

  const expenseMutation = useMutation({
    mutationFn: ({ id, data }) => (id ? crmClient.expenses.update(id, data) : crmClient.expenses.create(data)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['expenses'] });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      setExpenseDialogOpen(false);
      setEditingExpense(null);
      toast({ title: 'Expense saved' });
    },
    onError: (error) => toast({ title: 'Expense save failed', description: error.message, variant: 'destructive' }),
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: (id) => crmClient.expenses.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['expenses'] });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      toast({ title: 'Expense deleted' });
    },
    onError: (error) => toast({ title: 'Expense deletion failed', description: error.message, variant: 'destructive' }),
  });

  const productCostById = useMemo(
    () => new Map(allProducts.map((p) => [p.id, Number(p.cost_price || 0)])),
    [allProducts]
  );

  // Date range bounds
  const dateBounds = useMemo(() => {
    const now = new Date();
    if (rangeKey === 'all') return { start: null, end: null };
    if (rangeKey === '30d') return { start: startOfDay(subDays(now, 30)), end: now };
    if (rangeKey === '90d') return { start: startOfDay(subDays(now, 90)), end: now };
    if (rangeKey === 'ytd') return { start: startOfYear(now), end: now };
    return { start: startOfMonth(subMonths(now, 5)), end: endOfMonth(now) };
  }, [rangeKey]);

  const inRange = (dateVal) => {
    if (!dateBounds.start && !dateBounds.end) return true;
    return isWithinDateRange(dateVal, dateBounds.start, dateBounds.end);
  };

  // Filtered records for selected period
  const financialSummary = useMemo(() => {
    const validSales = allSales.filter((s) => !isExcludedSale(s) && inRange(s.sale_date || s.created_date));
    const wonDeals = allDeals.filter((d) => d.stage === 'closed_won' && inRange(getDealRevenueDate(d)));
    const periodExpenses = allExpenses.filter((e) => inRange(e.expense_date || e.created_date));
    const activePOs = allPurchaseOrders.filter((o) => !isCancelledPo(o) && inRange(o.order_date || o.created_date));
    const periodPayments = allPayments.filter(
      (p) => !['refunded', 'cancelled', 'failed'].includes(String(p.status || '').toLowerCase()) && inRange(p.payment_date || p.created_date)
    );

    // Accrual P&L
    const salesRevenue = validSales.reduce((sum, s) => sum + Number(s.total_amount || 0), 0);
    const crmRevenue = wonDeals.reduce((sum, d) => sum + Number(d.value || 0), 0);
    const totalRevenue = salesRevenue + crmRevenue;
    const cogs = validSales.reduce((sum, s) => {
      if (s.cost_total !== undefined && s.cost_total !== null && Number.isFinite(Number(s.cost_total))) {
        return sum + Number(s.cost_total);
      }
      const unitCost = s.unit_cost !== undefined && s.unit_cost !== null
        ? Number(s.unit_cost)
        : (productCostById.get(s.product_id) || 0);
      return sum + unitCost * Number(s.quantity || 1);
    }, 0);
    const grossProfit = totalRevenue - cogs;
    const grossMarginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;
    const totalExpenses = periodExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const netOperatingIncome = grossProfit - totalExpenses;

    // Cash Flow
    const paymentsCollected = periodPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const paidExpenses = periodExpenses
      .filter((e) => e.payment_status === 'paid')
      .reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const purchaseOutflow = activePOs.reduce((sum, o) => sum + getPoPaidAmount(o), 0);
    const netCashFlow = paymentsCollected - paidExpenses - purchaseOutflow;

    // Current outstanding balances (unpaid across ALL dates for accurate AP/AR)
    const pendingExpenses = allExpenses
      .filter((e) => e.payment_status !== 'paid')
      .reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const pendingPurchases = allPurchaseOrders
      .filter((o) => !isCancelledPo(o))
      .reduce((sum, o) => sum + getPoBalanceDue(o), 0);

    return {
      salesRevenue,
      crmRevenue,
      totalRevenue,
      cogs,
      grossProfit,
      grossMarginPct,
      totalExpenses,
      netOperatingIncome,
      paymentsCollected,
      paidExpenses,
      purchaseOutflow,
      netCashFlow,
      pendingExpenses,
      pendingPurchases,
      expenseCount: periodExpenses.length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allSales, allDeals, allExpenses, allPurchaseOrders, allPayments, productCostById, dateBounds]);

  // AR / AP Aging Buckets (using all open unpaid items regardless of period filter)
  const aging = useMemo(() => {
    const arBuckets = createEmptyBuckets();
    const apBuckets = createEmptyBuckets();

    allSalesOrders.forEach((order) => {
      if (order.status === 'cancelled' || order.payment_status === 'paid') return;
      const balance = order.balance_due !== undefined && order.balance_due !== null
        ? Number(order.balance_due)
        : Math.max(0, Number(order.total_amount || 0) - Number(order.collected_amount || 0));
      addToBucket(arBuckets, order.due_date || order.order_date || order.created_date, balance);
    });

    allPurchaseOrders.forEach((order) => {
      if (isCancelledPo(order)) return;
      addToBucket(apBuckets, order.expected_date || order.order_date || order.created_date, getPoBalanceDue(order));
    });

    allExpenses.forEach((expense) => {
      if (expense.payment_status === 'paid') return;
      addToBucket(apBuckets, expense.expense_date || expense.created_date, Number(expense.amount || 0));
    });

    const totalAr = Object.values(arBuckets).reduce((sum, v) => sum + v, 0);
    const totalAp = Object.values(apBuckets).reduce((sum, v) => sum + v, 0);

    return { arBuckets, apBuckets, totalAr, totalAp };
  }, [allSalesOrders, allPurchaseOrders, allExpenses]);

  const expenseByCategory = useMemo(() => {
    const map = {};
    allExpenses.forEach((expense) => {
      if (!inRange(expense.expense_date || expense.created_date)) return;
      const key = String(expense.category || 'general').toLowerCase();
      map[key] = map[key] || { name: key.replace(/_/g, ' '), value: 0 };
      map[key].value += Number(expense.amount || 0);
    });
    return Object.values(map).sort((a, b) => b.value - a.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allExpenses, dateBounds]);

  const categoryOptions = useMemo(() => {
    const set = new Set(['operations', 'general', 'payroll', 'marketing', 'software', 'logistics', 'utilities', 'rent']);
    allExpenses.forEach((e) => {
      if (e.category) set.add(String(e.category).toLowerCase());
    });
    return [...set].sort();
  }, [allExpenses]);

  const monthlyFinance = useMemo(() => Array.from({ length: 6 }, (_, index) => {
    const month = subMonths(new Date(), 5 - index);
    const start = startOfMonth(month);
    const end = endOfMonth(month);

    const monthSales = allSales.filter((s) => !isExcludedSale(s) && isWithinDateRange(s.sale_date || s.created_date, start, end));
    const monthDeals = allDeals.filter((d) => d.stage === 'closed_won' && isWithinDateRange(getDealRevenueDate(d), start, end));
    const monthExpenses = allExpenses.filter((e) => isWithinDateRange(e.expense_date || e.created_date, start, end));
    const monthPurchases = allPurchaseOrders.filter((o) => !isCancelledPo(o) && isWithinDateRange(o.order_date || o.created_date, start, end));

    const revenue =
      monthSales.reduce((sum, s) => sum + Number(s.total_amount || 0), 0) +
      monthDeals.reduce((sum, d) => sum + Number(d.value || 0), 0);
    const expenseValue = monthExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const purchasePaidValue = monthPurchases.reduce((sum, o) => sum + getPoPaidAmount(o), 0);
    const monthCogs = monthSales.reduce((sum, s) => {
      if (s.cost_total !== undefined && s.cost_total !== null && Number.isFinite(Number(s.cost_total))) {
        return sum + Number(s.cost_total);
      }
      const unitCost = s.unit_cost !== undefined && s.unit_cost !== null
        ? Number(s.unit_cost)
        : (productCostById.get(s.product_id) || 0);
      return sum + unitCost * Number(s.quantity || 1);
    }, 0);

    return {
      month: format(month, 'MMM'),
      Revenue: revenue,
      Expenses: expenseValue,
      Purchases: purchasePaidValue,
      Net: revenue - monthCogs - expenseValue,
    };
  }), [allSales, allDeals, allExpenses, allPurchaseOrders, productCostById]);

  const filteredExpenses = useMemo(() => {
    const q = expenseSearch.trim().toLowerCase();
    const list = allExpenses.filter((e) => {
      if (!inRange(e.expense_date || e.created_date)) return false;
      if (expenseCategory !== 'all' && String(e.category || 'general').toLowerCase() !== expenseCategory) return false;
      if (expenseStatus !== 'all' && e.payment_status !== expenseStatus) return false;
      if (!q) return true;
      return [e.title, e.vendor_name, e.category, e.notes, e.payment_status]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });

    return [...list].sort((a, b) => {
      if (expenseSort === 'date_asc') {
        return (safeParseDate(a.expense_date)?.getTime() || 0) - (safeParseDate(b.expense_date)?.getTime() || 0);
      }
      if (expenseSort === 'amount_desc') return Number(b.amount || 0) - Number(a.amount || 0);
      if (expenseSort === 'amount_asc') return Number(a.amount || 0) - Number(b.amount || 0);
      if (expenseSort === 'title') return String(a.title || '').localeCompare(String(b.title || ''));
      return (safeParseDate(b.expense_date)?.getTime() || 0) - (safeParseDate(a.expense_date)?.getTime() || 0);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allExpenses, dateBounds, expenseSearch, expenseCategory, expenseStatus, expenseSort]);

  useEffect(() => {
    setExpensePage(1);
  }, [rangeKey, expenseSearch, expenseCategory, expenseStatus, expenseSort]);

  const pagedExpenses = paginate(filteredExpenses, expensePage);

  const handleDeleteExpense = async (expense) => {
    if (!canManage) return;
    const confirmed = await confirm({
      title: 'Delete expense?',
      description: `Delete ${expense.title} from accounting records.`,
      confirmLabel: 'Delete expense',
      destructive: true,
    });
    if (confirmed) {
      deleteExpenseMutation.mutate(expense.id);
    }
  };

  const handleRetryAll = () => {
    allQueries.forEach((q) => q.refetch());
  };

  const agingRows = ['0-30', '31-60', '61-90', '90+'];
  const hasAnyData = allExpenses.length > 0 || allSales.length > 0 || allDeals.length > 0 || allPurchaseOrders.length > 0;

  return (
    <div>
      <PageHeader
        title="Accounting"
        subtitle={`${profile.companyName || 'Your business'} accrual P&L, cash flow, AR/AP aging, and expenses`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-border bg-card p-1" role="group" aria-label="Accounting date range">
              {DATE_RANGES.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setRangeKey(r.key)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
                    rangeKey === r.key
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
            {canManage ? (
              <Button onClick={() => { setEditingExpense(null); setExpenseDialogOpen(true); }}>
                <Plus className="w-4 h-4 mr-2" />Add Expense
              </Button>
            ) : (
              <Badge variant="outline" className="gap-1.5 py-1.5 px-3 text-xs text-muted-foreground">
                <Lock className="w-3.5 h-3.5" />View Only
              </Badge>
            )}
          </div>
        }
      />

      {hasError && (
        <div className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3" role="alert">
          <div className="flex items-start gap-2.5 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <div>
              <p className="font-semibold">Failed to load accounting data</p>
              <p className="text-xs opacity-90">{errorMessage || 'Please try again.'}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={handleRetryAll} className="shrink-0">
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />Retry
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-4 mb-6">
        {[
          { label: 'Total Revenue', value: formatMoney(financialSummary.totalRevenue), sub: 'Valid sales + closed-won deals' },
          { label: 'Gross Profit', value: formatMoney(financialSummary.grossProfit), sub: `${financialSummary.grossMarginPct.toFixed(1)}% gross margin` },
          { label: 'Operating Expenses', value: formatMoney(financialSummary.totalExpenses), sub: `${financialSummary.expenseCount} expenses in period` },
          {
            label: 'Net Operating Income',
            value: formatMoney(financialSummary.netOperatingIncome),
            sub: 'Accrual: GP less expenses',
            highlight: financialSummary.netOperatingIncome >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive',
          },
          {
            label: 'Net Cash Flow',
            value: formatMoney(financialSummary.netCashFlow),
            sub: 'Collected less paid POs & exp.',
            highlight: financialSummary.netCashFlow >= 0 ? 'text-blue-600 dark:text-blue-400' : 'text-destructive',
          },
          {
            label: 'Open Payables',
            value: formatMoney(financialSummary.pendingExpenses + financialSummary.pendingPurchases),
            sub: 'Unpaid expenses + PO balances',
          },
        ].map(({ label, value, sub, highlight }) => (
          <div key={label} className="bg-card rounded-xl border border-border p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">{label}</p>
            {loading ? (
              <>
                <Skeleton className="h-8 w-28 mb-2" />
                <Skeleton className="h-3 w-36" />
              </>
            ) : (
              <>
                <p className={cn('text-2xl font-bold break-words', highlight || 'text-card-foreground')}>{value}</p>
                <p className="text-xs text-muted-foreground mt-1.5">{sub}</p>
              </>
            )}
          </div>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" aria-busy="true" aria-live="polite">
          <span className="sr-only">Loading accounting data</span>
          <Skeleton className="h-[300px] rounded-xl" />
          <Skeleton className="h-[300px] rounded-xl" />
          <Skeleton className="h-[260px] rounded-xl" />
          <Skeleton className="h-[260px] rounded-xl" />
        </div>
      ) : !hasAnyData ? (
        <EmptyState
          icon={Landmark}
          title="No accounting data yet"
          description="Revenue, expenses, and procurement analytics will appear once transactions are recorded."
          actionLabel={canManage ? 'Add Expense' : undefined}
          onAction={canManage ? () => setExpenseDialogOpen(true) : undefined}
        />
      ) : (
        <>
          {/* Accrual P&L Summary & Cash Flow / Aging Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4 mb-4">
            <div className="min-w-0 bg-card rounded-xl border border-border p-5">
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-card-foreground">Accrual P&amp;L Summary</h3>
                  <p className="text-xs text-muted-foreground">Recognized revenue, COGS &amp; operating expenses</p>
                </div>
                <Badge variant="outline" className="text-[10px] shrink-0">Accrual</Badge>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-border">
                    <tr>
                      <td className="py-2 text-muted-foreground">Direct Sales Revenue</td>
                      <td className="py-2 text-right font-medium text-card-foreground whitespace-nowrap">{formatMoney(financialSummary.salesRevenue)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 text-muted-foreground">CRM Closed-Won Deals</td>
                      <td className="py-2 text-right font-medium text-card-foreground whitespace-nowrap">{formatMoney(financialSummary.crmRevenue)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 font-medium text-card-foreground">Total Revenue</td>
                      <td className="py-2 text-right font-semibold text-card-foreground whitespace-nowrap">{formatMoney(financialSummary.totalRevenue)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 text-muted-foreground">Less: Cost of Goods Sold (COGS)</td>
                      <td className="py-2 text-right text-destructive whitespace-nowrap">-{formatMoney(financialSummary.cogs)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 font-medium text-card-foreground">
                        Gross Profit <span className="text-xs text-muted-foreground">({financialSummary.grossMarginPct.toFixed(1)}%)</span>
                      </td>
                      <td className="py-2 text-right font-semibold text-card-foreground whitespace-nowrap">{formatMoney(financialSummary.grossProfit)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 text-muted-foreground">Less: Operating Expenses</td>
                      <td className="py-2 text-right text-destructive whitespace-nowrap">-{formatMoney(financialSummary.totalExpenses)}</td>
                    </tr>
                    <tr>
                      <td className="pt-2.5 font-semibold text-card-foreground">Net Operating Income</td>
                      <td className={cn(
                        'pt-2.5 text-right font-bold whitespace-nowrap',
                        financialSummary.netOperatingIncome >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'
                      )}>
                        {formatMoney(financialSummary.netOperatingIncome)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="min-w-0 bg-card rounded-xl border border-border p-5">
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-card-foreground">Cash Flow Summary</h3>
                  <p className="text-xs text-muted-foreground">Actual cash collected &amp; disbursed in period</p>
                </div>
                <Badge variant="outline" className="text-[10px] shrink-0">Cash</Badge>
              </div>
              <div className="space-y-3">
                {[
                  {
                    label: 'Payments Collected',
                    desc: 'Recorded received payments',
                    value: financialSummary.paymentsCollected,
                    icon: Wallet,
                    tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
                    prefix: '+',
                  },
                  {
                    label: 'Paid Operating Expenses',
                    desc: 'Settled expense entries',
                    value: financialSummary.paidExpenses,
                    icon: TrendingDown,
                    tone: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
                    prefix: '-',
                  },
                  {
                    label: 'Paid Purchase Orders',
                    desc: 'Incl. partial payments (excl. cancelled)',
                    value: financialSummary.purchaseOutflow,
                    icon: CreditCard,
                    tone: 'bg-red-500/10 text-red-700 dark:text-red-400',
                    prefix: '-',
                  },
                ].map(({ label, desc, value, icon: Icon, tone, prefix }) => (
                  <div key={label} className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={cn('w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0', tone)}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-card-foreground leading-snug break-words">{label}</p>
                        <p className="text-xs text-muted-foreground leading-snug break-words">{desc}</p>
                      </div>
                    </div>
                    <p className="text-sm font-semibold text-card-foreground shrink-0 tabular-nums">{prefix}{formatMoney(value)}</p>
                  </div>
                ))}
                <div className="pt-3 border-t border-border flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <TrendingUp className="w-4 h-4 text-primary shrink-0" />
                    <span className="text-sm font-semibold text-card-foreground">Net Cash Flow</span>
                  </div>
                  <span className={cn(
                    'text-lg font-bold shrink-0 tabular-nums',
                    financialSummary.netCashFlow >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'
                  )}>
                    {formatMoney(financialSummary.netCashFlow)}
                  </span>
                </div>
              </div>
            </div>

            <div className="min-w-0 lg:col-span-2 2xl:col-span-1 bg-card rounded-xl border border-border p-5">
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-card-foreground">AR / AP Aging</h3>
                  <p className="text-xs text-muted-foreground">Current open balances by days elapsed</p>
                </div>
                <Clock className="w-4 h-4 text-muted-foreground shrink-0" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="text-left py-2 font-semibold">Bucket</th>
                      <th className="text-right py-2 font-semibold whitespace-nowrap">AR (Receivable)</th>
                      <th className="text-right py-2 font-semibold whitespace-nowrap">AP (Payable)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {agingRows.map((bucket) => (
                      <tr key={bucket}>
                        <td className="py-2 font-medium text-card-foreground whitespace-nowrap">{bucket} days</td>
                        <td className="py-2 text-right text-card-foreground whitespace-nowrap tabular-nums">{formatMoney(aging.arBuckets[bucket])}</td>
                        <td className={cn(
                          'py-2 text-right whitespace-nowrap tabular-nums',
                          bucket === '90+' && aging.apBuckets[bucket] > 0 ? 'text-destructive font-semibold' : 'text-card-foreground'
                        )}>
                          {formatMoney(aging.apBuckets[bucket])}
                        </td>
                      </tr>
                    ))}
                    <tr className="font-semibold border-t border-border">
                      <td className="pt-2.5 text-card-foreground">Total Open</td>
                      <td className="pt-2.5 text-right text-emerald-600 dark:text-emerald-400 whitespace-nowrap tabular-nums">{formatMoney(aging.totalAr)}</td>
                      <td className="pt-2.5 text-right text-amber-600 dark:text-amber-400 whitespace-nowrap tabular-nums">{formatMoney(aging.totalAp)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
            <div className="bg-card rounded-xl border border-border p-5">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-card-foreground">Revenue vs Costs (6 Months)</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Deals bucketed by close date; refunded/cancelled excluded</p>
              </div>
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={monthlyFinance} margin={{ top: 0, right: 5, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="financeRevenue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={CHART_COLORS[1]} stopOpacity={0.22} />
                      <stop offset="95%" stopColor={CHART_COLORS[1]} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip content={<FinanceChartTooltip formatMoney={formatMoney} />} />
                  <Area type="monotone" dataKey="Revenue" stroke={CHART_COLORS[1]} fill="url(#financeRevenue)" strokeWidth={2} />
                  <Area type="monotone" dataKey="Expenses" stroke={CHART_COLORS[4]} fillOpacity={0} strokeWidth={2} />
                  <Area type="monotone" dataKey="Purchases" stroke={CHART_COLORS[2]} fillOpacity={0} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="bg-card rounded-xl border border-border p-5">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-card-foreground">Expense Category Mix</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Breakdown for the selected period</p>
              </div>
              {expenseByCategory.length === 0 ? (
                <div className="flex items-center justify-center h-[260px] text-sm text-muted-foreground">No expense records in this period</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_170px] gap-4 items-center">
                  <ResponsiveContainer width="100%" height={240}>
                    <PieChart>
                      <Pie data={expenseByCategory} dataKey="value" nameKey="name" innerRadius={56} outerRadius={86} paddingAngle={3}>
                        {expenseByCategory.map((entry, index) => (
                          <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip content={<FinanceChartTooltip formatMoney={formatMoney} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <ul className="space-y-2 text-xs">
                    {expenseByCategory.slice(0, 6).map((entry, index) => (
                      <li key={entry.name} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} />
                          <span className="capitalize truncate text-card-foreground">{entry.name}</span>
                        </span>
                        <span className="font-medium text-muted-foreground shrink-0">{formatMoney(entry.value)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="bg-card rounded-xl border border-border p-5 mb-4">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-card-foreground">Monthly Operating Net Result</h3>
              <p className="text-xs text-muted-foreground mt-0.5">Revenue less COGS and operating expenses</p>
            </div>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={monthlyFinance} margin={{ top: 0, right: 5, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip content={<FinanceChartTooltip formatMoney={formatMoney} />} />
                <Bar dataKey="Net" radius={[4, 4, 0, 0]}>
                  {monthlyFinance.map((entry) => (
                    <Cell key={entry.month} fill={entry.Net >= 0 ? CHART_COLORS[1] : CHART_COLORS[4]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Expenses Table (Full Search, Filters, Sorting, Pagination — no 12-item cap) */}
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <div className="p-5 border-b border-border flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-card-foreground">Expenses</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Search, filter, sort, and review all expense entries</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  type="search"
                  aria-label="Search expenses"
                  value={expenseSearch}
                  onChange={(e) => setExpenseSearch(e.target.value)}
                  placeholder="Search expenses..."
                  className="w-full sm:w-48"
                />
                <Select value={expenseCategory} onValueChange={setExpenseCategory}>
                  <SelectTrigger className="w-36" aria-label="Filter expense category">
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Categories</SelectItem>
                    {categoryOptions.map((cat) => (
                      <SelectItem key={cat} value={cat} className="capitalize">
                        {cat.replace(/_/g, ' ')}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={expenseStatus} onValueChange={setExpenseStatus}>
                  <SelectTrigger className="w-36" aria-label="Filter payment status">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="paid">Paid</SelectItem>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="scheduled">Scheduled</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={expenseSort} onValueChange={setExpenseSort}>
                  <SelectTrigger className="w-36" aria-label="Sort expenses">
                    <SelectValue placeholder="Sort by" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="date_desc">Newest First</SelectItem>
                    <SelectItem value="date_asc">Oldest First</SelectItem>
                    <SelectItem value="amount_desc">Highest Amount</SelectItem>
                    <SelectItem value="amount_asc">Lowest Amount</SelectItem>
                    <SelectItem value="title">Title (A–Z)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {filteredExpenses.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  icon={Receipt}
                  title={allExpenses.length === 0 ? 'No expenses yet' : 'No matching expenses'}
                  description={
                    allExpenses.length === 0
                      ? 'Track payroll, software, logistics, rent, and other operating costs here.'
                      : 'Try adjusting your date range, search, or filters.'
                  }
                  actionLabel={allExpenses.length === 0 && canManage ? 'Add Expense' : undefined}
                  onAction={allExpenses.length === 0 && canManage ? () => setExpenseDialogOpen(true) : undefined}
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px]">
                    <thead>
                      <tr className="border-b border-border bg-muted/30">
                        <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Expense</th>
                        <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Category</th>
                        <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Amount</th>
                        <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Status</th>
                        {canManage && (
                          <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Actions</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {pagedExpenses.map((expense) => (
                        <tr key={expense.id} className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                          <td className="px-4 py-3">
                            <p className="text-sm font-semibold text-card-foreground">{expense.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {expense.vendor_name || 'Internal'} | {safeFormatDate(expense.expense_date)}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-sm text-card-foreground capitalize">
                            {(expense.category || 'general').replace(/_/g, ' ')}
                          </td>
                          <td className="px-4 py-3 text-sm font-medium text-card-foreground">{formatMoney(expense.amount)}</td>
                          <td className="px-4 py-3">
                            <Badge variant="outline" className={cn('text-[10px] capitalize', EXPENSE_STATUS_STYLES[expense.payment_status] || EXPENSE_STATUS_STYLES.pending)}>
                              {expense.payment_status || 'pending'}
                            </Badge>
                          </td>
                          {canManage && (
                            <td className="px-4 py-3 text-right">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Expense actions for ${expense.title || 'expense'}`}>
                                    <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onClick={() => { setEditingExpense(expense); setExpenseDialogOpen(true); }}>
                                    <CreditCard className="w-3.5 h-3.5 mr-2" />Edit
                                  </DropdownMenuItem>
                                  <DropdownMenuItem className="text-destructive" onClick={() => handleDeleteExpense(expense)}>
                                    Delete
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={expensePage} total={filteredExpenses.length} onPageChange={setExpensePage} label="expenses" />
              </>
            )}
          </div>
        </>
      )}

      <ExpenseFormDialog
        open={expenseDialogOpen}
        onOpenChange={setExpenseDialogOpen}
        expense={editingExpense}
        isSaving={expenseMutation.isPending}
        onSave={(data) => expenseMutation.mutate({ id: editingExpense?.id, data })}
      />
    </div>
  );
}
