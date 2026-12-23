import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Barcode,
  Boxes,
  ChevronDown,
  ChevronUp,
  FileText,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Package,
  PackagePlus,
  Pencil,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingCart,
  TrendingUp,
  Trash2,
  Truck,
  View,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { endOfMonth, format, isWithinInterval, startOfMonth, subMonths } from 'date-fns';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import Pagination, { paginate } from '@/components/shared/Pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ProductFormDialog from '@/components/inventory/ProductFormDialog';
import SaleFormDialog from '@/components/inventory/SaleFormDialog';
import StockAdjustmentDialog from '@/components/workspace/StockAdjustmentDialog';
import { cn } from '@/lib/utils';
import { useBusiness } from '@/lib/BusinessContext';
import { useConfirm } from '@/lib/ConfirmContext';
import { useCurrency } from '@/lib/CurrencyContext';
import { safeFormatDate, safeParseDate } from '@/lib/dateUtils';
import { generateSaleInvoicePdf } from '@/lib/invoices';
import { buildInvoiceMessage, openEmailWorkflow, openWhatsAppWorkflow } from '@/lib/workflowLinks';
import { toast } from '@/components/ui/use-toast';

const CHART_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
];
const GRID_STROKE = 'hsl(var(--border))';
const AXIS_TICK = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' };
const CURSOR_STYLE = { fill: 'hsl(var(--muted) / 0.5)' };

const TABS = ['Overview', 'Products', 'Sales', 'Analytics', 'Barcode & AR'];
const TAB_PARAM_MAP = {
  overview: 'Overview',
  products: 'Products',
  sales: 'Sales',
  analytics: 'Analytics',
  barcode: 'Barcode & AR',
  'barcode-ar': 'Barcode & AR',
  'barcode & ar': 'Barcode & AR',
};

const ADJUSTMENTS_FETCH_LIMIT = 200;
const ADJUSTMENTS_PAGE_SIZE = 6;
const AR_PAGE_SIZE = 12;

const pct = (num, denom) => (denom ? `${((num / denom) * 100).toFixed(1)}%` : '-');

function ErrorBanner({ message, onRetry }) {
  return (
    <div
      role="alert"
      className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
    >
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>{message}</span>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
        Retry
      </Button>
    </div>
  );
}

function KpiCard({ label, value, sub, icon: Icon, accent = 'hsl(var(--chart-1))', trend, trendUp }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-sm transition-shadow duration-200 hover:shadow-md">
      <div
        className="absolute right-0 top-0 h-24 w-24 -translate-y-6 translate-x-6 rounded-full opacity-[0.08]"
        style={{ backgroundColor: accent }}
      />
      <div className="mb-3 flex items-start justify-between">
        <div
          className="flex h-9 w-9 items-center justify-center rounded-xl bg-muted"
          style={{ color: accent }}
        >
          <Icon className="h-[18px] w-[18px]" />
        </div>
        {trend !== undefined && (
          <span
            className={cn(
              'flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold',
              trendUp
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'bg-destructive/10 text-destructive'
            )}
          >
            {trendUp ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            {trend}
          </span>
        )}
      </div>
      <p className="mb-0.5 break-words text-2xl font-bold tracking-tight text-card-foreground tabular-nums">{value}</p>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function StockBar({ qty, reorder, max }) {
  const ratio = max > 0 ? Math.min(qty / max, 1) : 0;
  const isLow = qty <= reorder;
  const isCritical = qty === 0;
  const color = isCritical ? 'hsl(var(--chart-5))' : isLow ? 'hsl(var(--chart-3))' : 'hsl(var(--chart-2))';
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className="h-full rounded-full transition-all duration-500"
        style={{ width: `${ratio * 100}%`, backgroundColor: color }}
      />
    </div>
  );
}

function StatusPill({ status }) {
  const map = {
    active: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-400',
    draft: 'bg-muted text-muted-foreground border-border',
    discontinued: 'bg-destructive/10 text-destructive border-destructive/25',
    paid: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-400',
    pending: 'bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-400',
    refunded: 'bg-destructive/10 text-destructive border-destructive/25',
  };
  return (
    <span
      className={cn(
        'inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize',
        map[status] || 'bg-muted text-muted-foreground border-border'
      )}
    >
      {status}
    </span>
  );
}

const selectClassName =
  'rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

export default function Inventory() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { profile } = useBusiness();
  const { formatMoney, currencyInfo, convertAmount } = useCurrency();
  const confirm = useConfirm();

  const [activeTab, setActiveTab] = useState(() => {
    const param = (searchParams.get('tab') || '').toLowerCase().trim();
    return TAB_PARAM_MAP[param] || 'Overview';
  });
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [productDialogOpen, setProductDialogOpen] = useState(false);
  const [saleDialogOpen, setSaleDialogOpen] = useState(false);
  const [adjustmentDialogOpen, setAdjustmentDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [editingSale, setEditingSale] = useState(null);
  const [draftSaleProductId, setDraftSaleProductId] = useState('');
  const [sortField, setSortField] = useState('name');
  const [sortDir, setSortDir] = useState('asc');
  const [productPage, setProductPage] = useState(1);

  const [saleSearch, setSaleSearch] = useState('');
  const [saleStatusFilter, setSaleStatusFilter] = useState('all');
  const [saleSortField, setSaleSortField] = useState('sale_date');
  const [saleSortDir, setSaleSortDir] = useState('desc');
  const [salePage, setSalePage] = useState(1);

  const [adjustmentsPage, setAdjustmentsPage] = useState(1);

  const [scanInput, setScanInput] = useState('');
  const [arSearch, setArSearch] = useState('');
  const [arPage, setArPage] = useState(1);

  const money = formatMoney;

  // Support deep links: ?tab=... and ?new=1 (e.g., /inventory?new=1 or /inventory?tab=sales&new=1)
  useEffect(() => {
    const tabParam = (searchParams.get('tab') || '').toLowerCase().trim();
    const mappedTab = TAB_PARAM_MAP[tabParam];
    if (mappedTab && mappedTab !== activeTab) {
      setActiveTab(mappedTab);
    }
    if (searchParams.get('new') === '1') {
      if (mappedTab === 'Sales' || activeTab === 'Sales') {
        setEditingSale(null);
        setDraftSaleProductId('');
        setSaleDialogOpen(true);
      } else {
        setEditingProduct(null);
        setProductDialogOpen(true);
      }
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, activeTab]);

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab.toLowerCase());
    setSearchParams(next, { replace: true });
  };

  const productsQuery = useQuery({
    queryKey: ['products'],
    queryFn: () => crmClient.products.list('-created_date'),
  });

  const warehousesQuery = useQuery({
    queryKey: ['warehouses'],
    queryFn: () => crmClient.warehouses.list('name'),
  });

  const salesQuery = useQuery({
    queryKey: ['sales'],
    queryFn: () => crmClient.sales.list('-sale_date'),
  });

  const adjustmentsQuery = useQuery({
    queryKey: ['stock-adjustments', ADJUSTMENTS_FETCH_LIMIT],
    queryFn: () => crmClient.stockAdjustments.list('-adjustment_date', ADJUSTMENTS_FETCH_LIMIT),
  });

  const products = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);
  const warehouses = useMemo(() => warehousesQuery.data ?? [], [warehousesQuery.data]);
  const sales = useMemo(() => salesQuery.data ?? [], [salesQuery.data]);
  const stockAdjustments = useMemo(() => adjustmentsQuery.data ?? [], [adjustmentsQuery.data]);
  const productsLoading = productsQuery.isPending;
  const salesLoading = salesQuery.isPending;
  const adjustmentsLoading = adjustmentsQuery.isPending;

  const hasQueryError =
    productsQuery.isError || warehousesQuery.isError || salesQuery.isError || adjustmentsQuery.isError;

  const retryAllQueries = () => {
    if (productsQuery.isError) productsQuery.refetch();
    if (warehousesQuery.isError) warehousesQuery.refetch();
    if (salesQuery.isError) salesQuery.refetch();
    if (adjustmentsQuery.isError) adjustmentsQuery.refetch();
  };

  const productMap = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products]
  );

  const completedSales = useMemo(
    () => sales.filter((sale) => sale.payment_status !== 'refunded'),
    [sales]
  );

  const refundedSales = useMemo(
    () => sales.filter((sale) => sale.payment_status === 'refunded'),
    [sales]
  );

  const productMutation = useMutation({
    mutationFn: ({ id, data }) =>
      id ? crmClient.products.update(id, data) : crmClient.products.create(data),
    onSuccess: (_result, variables) => {
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['sales'] });
      // A product update can write a "Manual edit" stock adjustment and renames rows in sales and POs.
      qc.invalidateQueries({ queryKey: ['stock-adjustments'] });
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      toast({
        title: variables.id ? 'Product updated' : 'Product created',
        description: `${variables.data.name} has been saved.`,
      });
      setProductDialogOpen(false);
      setEditingProduct(null);
    },
    onError: (e) => toast({ title: 'Product save failed', description: e.message, variant: 'destructive' }),
  });

  const saleMutation = useMutation({
    mutationFn: ({ id, data }) =>
      id ? crmClient.sales.update(id, data) : crmClient.sales.create(data),
    onSuccess: (_result, variables) => {
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['sales'] });
      // Sales write Payment records (syncSalePayments).
      qc.invalidateQueries({ queryKey: ['payments'] });
      toast({
        title: variables.id ? 'Sale updated' : 'Sale recorded',
        description: variables.id
          ? 'The sale record and inventory have been updated.'
          : 'Stock quantities and payment records are synced.',
      });
      setSaleDialogOpen(false);
      setEditingSale(null);
    },
    onError: (e) => toast({ title: 'Sale save failed', description: e.message, variant: 'destructive' }),
  });

  const deleteProductMutation = useMutation({
    mutationFn: (id) => crmClient.products.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['stock-adjustments'] });
      toast({ title: 'Product deleted', description: 'The product has been removed from inventory.' });
    },
    onError: (e) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const deleteSaleMutation = useMutation({
    mutationFn: (id) => crmClient.sales.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['sales'] });
      // Deleting a sale also removes its Payment records.
      qc.invalidateQueries({ queryKey: ['payments'] });
      toast({ title: 'Sale deleted', description: 'Stock quantity has been restored.' });
    },
    onError: (e) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const adjustmentMutation = useMutation({
    mutationFn: (data) => crmClient.stockAdjustments.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['stock-adjustments'] });
      toast({ title: 'Stock adjusted', description: 'Inventory count has been updated.' });
      setAdjustmentDialogOpen(false);
    },
    onError: (e) => toast({ title: 'Stock adjustment failed', description: e.message, variant: 'destructive' }),
  });

  const {
    lowStockProducts,
    outOfStock,
    inventoryValue,
    totalRevenue,
    refundedRevenue,
    totalUnitsSold,
    pendingPayments,
    grossProfit,
    maxStock,
  } = useMemo(() => {
    const lowStock = [];
    const oos = [];
    let invVal = 0;
    let maxQty = 1;
    for (const p of products) {
      const qty = Number(p.stock_quantity || 0);
      const reorder = Number(p.reorder_level || 0);
      invVal += Number(p.inventory_value || 0);
      if (qty > maxQty) maxQty = qty;
      if (p.status === 'active') {
        if (qty === 0) oos.push(p);
        if (qty <= reorder) lowStock.push(p);
      }
    }

    let rev = 0;
    let units = 0;
    let profit = 0;
    for (const sale of completedSales) {
      const qty = Number(sale.quantity || 0);
      rev += Number(sale.total_amount || 0);
      units += qty;
      const product = productMap.get(sale.product_id);
      if (product) {
        profit += (Number(sale.unit_price || 0) - Number(product.cost_price || 0)) * qty;
      }
    }

    let refRev = 0;
    for (const sale of refundedSales) {
      refRev += Number(sale.total_amount || 0);
    }

    let pending = 0;
    for (const sale of sales) {
      if (sale.payment_status === 'pending') {
        pending += Number(sale.total_amount || 0);
      }
    }

    return {
      lowStockProducts: lowStock,
      outOfStock: oos,
      inventoryValue: invVal,
      totalRevenue: rev,
      refundedRevenue: refRev,
      totalUnitsSold: units,
      pendingPayments: pending,
      grossProfit: profit,
      maxStock: maxQty,
    };
  }, [products, sales, completedSales, refundedSales, productMap]);

  const categories = useMemo(
    () => ['all', ...new Set(products.map((p) => p.category || 'general'))],
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      const matchSearch =
        !q ||
        [p.name, p.sku, p.category, p.barcode, p.ar_reference]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchCat = categoryFilter === 'all' || (p.category || 'general') === categoryFilter;
      const matchStatus = statusFilter === 'all' || p.status === statusFilter;
      const matchWarehouse = warehouseFilter === 'all' || p.warehouse_id === warehouseFilter;
      return matchSearch && matchCat && matchStatus && matchWarehouse;
    });
    return [...list].sort((a, b) => {
      const av = a[sortField] ?? '';
      const bv = b[sortField] ?? '';
      const numericFields = ['stock_quantity', 'unit_price', 'cost_price', 'inventory_value'];
      if (numericFields.includes(sortField)) {
        return sortDir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
      }
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [products, search, categoryFilter, statusFilter, warehouseFilter, sortField, sortDir]);

  useEffect(() => {
    setProductPage(1);
  }, [search, categoryFilter, statusFilter, warehouseFilter, sortField, sortDir]);

  const pagedProducts = useMemo(
    () => paginate(filteredProducts, productPage),
    [filteredProducts, productPage]
  );

  const filteredProductTotals = useMemo(
    () =>
      filteredProducts.reduce(
        (acc, p) => {
          acc.value += Number(p.inventory_value || 0);
          acc.priceSum += Number(p.unit_price || 0);
          acc.units += Number(p.stock_quantity || 0);
          return acc;
        },
        { value: 0, priceSum: 0, units: 0 }
      ),
    [filteredProducts]
  );

  const filteredSales = useMemo(() => {
    const q = saleSearch.trim().toLowerCase();
    const list = sales.filter((s) => {
      const matchSearch =
        !q ||
        [s.product_name, s.customer_name, s.channel, s.invoice_number]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchStatus = saleStatusFilter === 'all' || s.payment_status === saleStatusFilter;
      return matchSearch && matchStatus;
    });
    return [...list].sort((a, b) => {
      const numericFields = ['quantity', 'unit_price', 'total_amount'];
      if (numericFields.includes(saleSortField)) {
        const diff = Number(a[saleSortField] || 0) - Number(b[saleSortField] || 0);
        return saleSortDir === 'asc' ? diff : -diff;
      }
      if (saleSortField === 'sale_date') {
        const da = safeParseDate(a.sale_date)?.getTime() || 0;
        const db = safeParseDate(b.sale_date)?.getTime() || 0;
        return saleSortDir === 'asc' ? da - db : db - da;
      }
      const cmp = String(a[saleSortField] ?? '').localeCompare(String(b[saleSortField] ?? ''));
      return saleSortDir === 'asc' ? cmp : -cmp;
    });
  }, [sales, saleSearch, saleStatusFilter, saleSortField, saleSortDir]);

  useEffect(() => {
    setSalePage(1);
  }, [saleSearch, saleStatusFilter, saleSortField, saleSortDir]);

  const pagedSales = useMemo(() => paginate(filteredSales, salePage), [filteredSales, salePage]);

  const filteredSaleTotals = useMemo(
    () =>
      filteredSales.reduce(
        (acc, x) => {
          const amt = Number(x.total_amount || 0);
          if (x.payment_status !== 'refunded') {
            acc.booked += amt;
            acc.units += Number(x.quantity || 0);
          } else {
            acc.refunded += amt;
          }
          if (x.payment_status === 'pending') {
            acc.pending += amt;
          }
          return acc;
        },
        { booked: 0, units: 0, refunded: 0, pending: 0 }
      ),
    [filteredSales]
  );

  const pagedAdjustments = useMemo(
    () => paginate(stockAdjustments, adjustmentsPage, ADJUSTMENTS_PAGE_SIZE),
    [stockAdjustments, adjustmentsPage]
  );

  const filteredArProducts = useMemo(() => {
    const q = arSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      [p.name, p.sku, p.barcode, p.ar_reference].filter(Boolean).join(' ').toLowerCase().includes(q)
    );
  }, [products, arSearch]);

  useEffect(() => {
    setArPage(1);
  }, [arSearch]);

  const pagedArProducts = useMemo(
    () => paginate(filteredArProducts, arPage, AR_PAGE_SIZE),
    [filteredArProducts, arPage]
  );

  const categoryMix = useMemo(() => {
    const counts = new Map();
    for (const p of products) {
      const k = p.category || 'general';
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, value]) => ({ name, value }));
  }, [products]);

  const stockLevels = useMemo(
    () =>
      [...products]
        .sort((a, b) => Number(b.stock_quantity || 0) - Number(a.stock_quantity || 0))
        .slice(0, 8)
        .map((p) => ({
          name: p.name.length > 14 ? `${p.name.slice(0, 14)}...` : p.name,
          Stock: Number(p.stock_quantity || 0),
          Reorder: Number(p.reorder_level || 0),
        })),
    [products]
  );

  const salesByProductMap = useMemo(() => {
    const map = new Map();
    for (const sale of completedSales) {
      const current = map.get(sale.product_id) || {
        name: sale.product_name || productMap.get(sale.product_id)?.name || 'Unknown',
        revenue: 0,
        units: 0,
      };
      current.revenue += Number(sale.total_amount || 0);
      current.units += Number(sale.quantity || 0);
      map.set(sale.product_id, current);
    }
    return map;
  }, [completedSales, productMap]);

  const topProducts = useMemo(
    () =>
      Array.from(salesByProductMap.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 6)
        .map((p) => ({
          name: p.name.length > 16 ? `${p.name.slice(0, 16)}...` : p.name,
          Revenue: p.revenue,
          Units: p.units,
        })),
    [salesByProductMap]
  );

  const profitMargins = useMemo(() => {
    const rows = [];
    for (const [productId, stats] of salesByProductMap.entries()) {
      const product = productMap.get(productId);
      if (!product || stats.revenue <= 0) continue;
      const cost = stats.units * Number(product.cost_price || 0);
      const profit = stats.revenue - cost;
      const margin = (profit / stats.revenue) * 100;
      rows.push({
        id: productId,
        name: product.name,
        revenue: stats.revenue,
        profit,
        margin,
      });
    }
    return rows.sort((a, b) => b.margin - a.margin);
  }, [salesByProductMap, productMap]);

  const channelData = useMemo(() => {
    const map = new Map();
    for (const s of completedSales) {
      const ch = s.channel || 'direct';
      const current = map.get(ch) || { name: ch, Revenue: 0, Orders: 0 };
      current.Revenue += Number(s.total_amount || 0);
      current.Orders += 1;
      map.set(ch, current);
    }
    return Array.from(map.values()).sort((a, b) => b.Revenue - a.Revenue);
  }, [completedSales]);

  const paymentStatusSummary = useMemo(() => {
    const map = {
      paid: { count: 0, total: 0 },
      pending: { count: 0, total: 0 },
      refunded: { count: 0, total: 0 },
    };
    for (const s of sales) {
      const key = map[s.payment_status] ? s.payment_status : 'pending';
      map[key].count += 1;
      map[key].total += Number(s.total_amount || 0);
    }
    return map;
  }, [sales]);

  const monthlySales = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 6 }, (_, i) => {
      const month = subMonths(now, 5 - i);
      const interval = { start: startOfMonth(month), end: endOfMonth(month) };
      let revenue = 0;
      let orders = 0;
      let units = 0;
      for (const s of completedSales) {
        const parsed = safeParseDate(s.sale_date);
        if (parsed && isWithinInterval(parsed, interval)) {
          revenue += Number(s.total_amount || 0);
          orders += 1;
          units += Number(s.quantity || 0);
        }
      }
      return { month: format(month, 'MMM'), Revenue: revenue, Orders: orders, Units: units };
    });
  }, [completedSales]);

  const warehouseSummary = useMemo(() => {
    const byWarehouse = new Map();
    for (const product of products) {
      const list = byWarehouse.get(product.warehouse_id) || [];
      list.push(product);
      byWarehouse.set(product.warehouse_id, list);
    }
    return warehouses
      .map((warehouse) => {
        const warehouseProducts = byWarehouse.get(warehouse.id) || [];
        let invVal = 0;
        let lowStockCount = 0;
        for (const product of warehouseProducts) {
          invVal += Number(product.inventory_value || 0);
          if (
            product.status === 'active' &&
            Number(product.stock_quantity || 0) <= Number(product.reorder_level || 0)
          ) {
            lowStockCount += 1;
          }
        }
        return {
          id: warehouse.id,
          name: warehouse.name,
          productCount: warehouseProducts.length,
          inventoryValue: invVal,
          lowStockCount,
        };
      })
      .sort((left, right) => right.inventoryValue - left.inventoryValue);
  }, [products, warehouses]);

  const stockHealthProducts = useMemo(
    () =>
      [...products]
        .sort((left, right) => {
          const leftScore = Number(left.stock_quantity || 0) - Number(left.reorder_level || 0);
          const rightScore = Number(right.stock_quantity || 0) - Number(right.reorder_level || 0);
          return leftScore - rightScore;
        })
        .slice(0, 6),
    [products]
  );

  const toggleSort = (field) => {
    if (sortField === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const toggleSaleSort = (field) => {
    if (saleSortField === field) setSaleSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSaleSortField(field);
      setSaleSortDir(field === 'sale_date' ? 'desc' : 'asc');
    }
  };

  const SortIcon = ({ field, activeField, dir }) =>
    activeField === field ? (
      dir === 'asc' ? (
        <ChevronUp className="ml-0.5 inline h-3 w-3" />
      ) : (
        <ChevronDown className="ml-0.5 inline h-3 w-3" />
      )
    ) : null;

  const handleOrderStock = (product) => {
    navigate(`/procurement?new=1&productId=${encodeURIComponent(product.id)}`);
  };

  const handleBarcodeLookup = () => {
    const code = scanInput.trim().toLowerCase();
    if (!code) return;
    const product = products.find((item) =>
      [item.barcode, item.sku, item.ar_reference].some(
        (value) => String(value || '').toLowerCase() === code
      )
    );
    if (!product) {
      toast({
        title: 'No product found',
        description: 'No product matches that barcode, SKU, or AR reference.',
        variant: 'destructive',
      });
      return;
    }
    setSearch(product.barcode || product.sku || product.name);
    handleTabChange('Products');
    toast({ title: 'Product found', description: `${product.name} is now filtered in the product list.` });
  };

  const CustomTooltip = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null;
    return (
      <div className="min-w-[130px] rounded-xl border border-border bg-popover p-3 text-xs text-popover-foreground shadow-xl">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
        {payload.map((entry) => (
          <div key={entry.name} className="mb-0.5 flex items-center justify-between gap-3">
            <span style={{ color: entry.fill || entry.stroke }} className="font-medium">
              {entry.name}
            </span>
            <b className="tabular-nums text-foreground">
              {entry.name.toLowerCase().includes('revenue') || entry.name.toLowerCase().includes('value')
                ? money(entry.value)
                : entry.value}
            </b>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Inventory & Sales"
        subtitle={`${profile.companyName || 'Your business'} | ${products.length} products | ${warehouses.length} ${warehouses.length === 1 ? 'warehouse' : 'warehouses'} | ${sales.length} transactions`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setEditingSale(null);
                setDraftSaleProductId('');
                setSaleDialogOpen(true);
              }}
              disabled={products.length === 0}
            >
              <ShoppingCart className="mr-2 h-4 w-4 text-primary" />
              Record Sale
            </Button>
            <Button
              variant="outline"
              onClick={() => setAdjustmentDialogOpen(true)}
              disabled={products.length === 0}
            >
              <RefreshCw className="mr-2 h-4 w-4 text-amber-500" />
              Adjust Stock
            </Button>
            <Button
              onClick={() => {
                setEditingProduct(null);
                setProductDialogOpen(true);
              }}
            >
              <PackagePlus className="mr-2 h-4 w-4" />
              Add Product
            </Button>
          </div>
        }
      />

      {hasQueryError && (
        <ErrorBanner
          message="Some inventory data failed to load. Try again to refresh."
          onRetry={retryAllQueries}
        />
      )}

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
        <KpiCard label="Total Products" value={products.length} sub={`${outOfStock.length} out of stock`} icon={Boxes} accent="hsl(var(--chart-1))" />
        <KpiCard label="Low Stock" value={lowStockProducts.length} sub="Need reordering" icon={AlertTriangle} accent="hsl(var(--chart-3))" />
        <KpiCard label="Inventory Value" value={money(inventoryValue)} sub="At cost price" icon={Package} accent="hsl(var(--chart-4))" />
        <KpiCard label="Sales Revenue" value={money(totalRevenue)} sub={`${totalUnitsSold} units sold`} icon={TrendingUp} accent="hsl(var(--chart-2))" />
        <KpiCard label="Refunded Sales" value={money(refundedRevenue)} sub={`${refundedSales.length} refunded transactions`} icon={ArrowDownCircle} accent="hsl(var(--chart-5))" />
        <KpiCard label="Gross Profit" value={money(grossProfit)} sub={`${pct(grossProfit, totalRevenue)} margin`} icon={ArrowUpCircle} accent="hsl(var(--chart-1))" />
        <KpiCard label="Pending Payments" value={money(pendingPayments)} sub="Awaiting collection" icon={RefreshCw} accent="hsl(var(--chart-3))" />
      </div>

      {lowStockProducts.length > 0 && (
        <div className="mb-5 flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                {lowStockProducts.length} product{lowStockProducts.length > 1 ? 's' : ''} need restocking
              </p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {lowStockProducts.slice(0, 4).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleOrderStock(p)}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-card/80 px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary hover:text-primary"
                  >
                    <span>{p.name}</span>
                    <span className="tabular-nums text-muted-foreground">({p.stock_quantity})</span>
                    <Truck className="h-3 w-3" />
                  </button>
                ))}
                {lowStockProducts.length > 4 && (
                  <span className="self-center text-xs text-amber-700 dark:text-amber-400">
                    +{lowStockProducts.length - 4} more
                  </span>
                )}
              </div>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => handleOrderStock(lowStockProducts[0])}
          >
            <Truck className="mr-1.5 h-3.5 w-3.5" />
            Create Draft PO
          </Button>
        </div>
      )}

      <div className="mb-5 flex w-fit max-w-full flex-nowrap gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 shadow-sm">
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => handleTabChange(tab)}
            className={cn(
              'shrink-0 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-all duration-200',
              activeTab === tab
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* TAB: OVERVIEW */}
      {activeTab === 'Overview' && (
        <>
          {productsLoading ? (
            <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-3" aria-busy="true" aria-label="Loading inventory">
              <Skeleton className="h-64 w-full rounded-2xl" />
              <Skeleton className="h-64 w-full rounded-2xl" />
              <Skeleton className="h-64 w-full rounded-2xl" />
            </div>
          ) : products.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card shadow-sm">
              <EmptyState
                icon={Boxes}
                title="No inventory yet"
                description="Add products to start tracking stock, sales, and revenue."
                actionLabel="Add Product"
                onAction={() => {
                  setEditingProduct(null);
                  setProductDialogOpen(true);
                }}
              />
            </div>
          ) : (
            <>
              <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm xl:col-span-2">
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-card-foreground">Sales Trend</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">Revenue and orders over the last 6 months</p>
                    </div>
                    <span className="rounded-lg bg-primary/10 px-2 py-1 text-xs font-semibold tabular-nums text-primary">
                      {money(totalRevenue)} total
                    </span>
                  </div>
                  <ResponsiveContainer width="100%" height={240}>
                    <AreaChart data={monthlySales} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="revenueGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="hsl(var(--chart-1))" stopOpacity={0.2} />
                          <stop offset="95%" stopColor="hsl(var(--chart-1))" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="ordersGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="hsl(var(--chart-2))" stopOpacity={0.18} />
                          <stop offset="95%" stopColor="hsl(var(--chart-2))" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                      <XAxis dataKey="month" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                      <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} />
                      <Tooltip content={<CustomTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="Revenue"
                        stroke="hsl(var(--chart-1))"
                        fill="url(#revenueGrad)"
                        strokeWidth={2.5}
                        dot={false}
                        activeDot={{ r: 5, fill: 'hsl(var(--chart-1))' }}
                      />
                      <Area
                        type="monotone"
                        dataKey="Orders"
                        stroke="hsl(var(--chart-2))"
                        fill="url(#ordersGrad)"
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 4, fill: 'hsl(var(--chart-2))' }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                  <div className="mb-4">
                    <h3 className="text-sm font-bold text-card-foreground">Category Mix</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">Products by category</p>
                  </div>
                  {categoryMix.length === 0 ? (
                    <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
                      No categories
                    </div>
                  ) : (
                    <div className="flex flex-col gap-4">
                      <ResponsiveContainer width="100%" height={160}>
                        <PieChart>
                          <Pie
                            data={categoryMix}
                            dataKey="value"
                            innerRadius={44}
                            outerRadius={72}
                            paddingAngle={3}
                            strokeWidth={0}
                          >
                            {categoryMix.map((entry, i) => (
                              <Cell key={entry.name} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip content={<CustomTooltip />} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="space-y-2">
                        {categoryMix.map((entry, i) => (
                          <div key={entry.name} className="flex items-center gap-2">
                            <div
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                            />
                            <span className="flex-1 text-xs capitalize text-muted-foreground">{entry.name}</span>
                            <span className="text-xs font-bold tabular-nums text-card-foreground">{entry.value}</span>
                            <span className="text-[10px] tabular-nums text-muted-foreground">
                              {pct(entry.value, products.length)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                  <div className="mb-4">
                    <h3 className="text-sm font-bold text-card-foreground">Stock Levels</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">Current quantity by product</p>
                  </div>
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={stockLevels} margin={{ top: 0, right: 8, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                      <XAxis dataKey="name" tick={{ ...AXIS_TICK, fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} />
                      <Tooltip content={<CustomTooltip />} cursor={CURSOR_STYLE} />
                      <Bar dataKey="Stock" fill="hsl(var(--chart-1))" radius={[5, 5, 0, 0]} maxBarSize={36} />
                      <Bar dataKey="Reorder" fill="hsl(var(--chart-3))" radius={[5, 5, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                  <div className="mb-4">
                    <h3 className="text-sm font-bold text-card-foreground">Top Products by Revenue</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">Best-performing items</p>
                  </div>
                  {topProducts.length === 0 ? (
                    <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
                      No sales yet
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart data={topProducts} layout="vertical" margin={{ top: 0, right: 8, left: 16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} horizontal={false} />
                        <XAxis type="number" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                        <YAxis
                          dataKey="name"
                          type="category"
                          width={100}
                          tick={{ ...AXIS_TICK, fontSize: 10.5 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip content={<CustomTooltip />} cursor={CURSOR_STYLE} />
                        <Bar dataKey="Revenue" fill="hsl(var(--chart-2))" radius={[0, 5, 5, 0]} maxBarSize={22} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                <h3 className="mb-4 text-sm font-bold text-card-foreground">Stock Health at a Glance</h3>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {stockHealthProducts.map((p) => {
                    const qty = Number(p.stock_quantity || 0);
                    const reorder = Number(p.reorder_level || 0);
                    const isLow = qty <= reorder;
                    return (
                      <div
                        key={p.id}
                        className="rounded-xl border border-border bg-background/50 p-3 transition-colors hover:border-primary/40"
                      >
                        <div className="mb-2 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-card-foreground">{p.name}</p>
                            <p className="text-[10px] font-mono text-muted-foreground">{p.sku}</p>
                          </div>
                          <span
                            className={cn(
                              'shrink-0 text-xs font-bold tabular-nums',
                              qty === 0
                                ? 'text-destructive'
                                : isLow
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                            )}
                          >
                            {qty} units
                          </span>
                        </div>
                        <StockBar qty={qty} reorder={reorder} max={maxStock} />
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-[10px] tabular-nums text-muted-foreground">Reorder at {reorder}</span>
                          {isLow && (
                            <button
                              type="button"
                              onClick={() => handleOrderStock(p)}
                              className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/25 dark:text-amber-400"
                            >
                              <Truck className="h-3 w-3" />
                              Order Stock
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                  <div className="flex items-center justify-between gap-2 p-5 pb-4">
                    <div>
                      <h3 className="text-sm font-bold text-card-foreground">Stock Adjustments</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Manual corrections, returns, and restocks ({stockAdjustments.length} recorded)
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setAdjustmentDialogOpen(true)}
                      disabled={products.length === 0}
                    >
                      New Adjustment
                    </Button>
                  </div>
                  {adjustmentsLoading ? (
                    <div className="space-y-3 px-5 pb-5">
                      {Array.from({ length: 4 }).map((_, i) => (
                        <Skeleton key={i} className="h-16 w-full rounded-xl" />
                      ))}
                    </div>
                  ) : stockAdjustments.length === 0 ? (
                    <div className="flex h-[180px] items-center justify-center px-5 pb-5 text-sm text-muted-foreground">
                      No stock adjustments recorded
                    </div>
                  ) : (
                    <>
                      <div className="space-y-3 px-5 pb-4">
                        {pagedAdjustments.map((adjustment) => {
                          const quantity = Number(adjustment.quantity || 0);
                          const isIncrease = quantity > 0;
                          return (
                            <div
                              key={adjustment.id}
                              className="flex items-start justify-between gap-3 rounded-xl border border-border bg-background/50 p-3"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-card-foreground">
                                  {adjustment.product_name}
                                </p>
                                <p className="text-xs capitalize text-muted-foreground">
                                  {(adjustment.reason || 'count_correction').replace(/_/g, ' ')} |{' '}
                                  {adjustment.warehouse_name || 'Default warehouse'}
                                </p>
                                <p className="mt-1 text-[11px] text-muted-foreground">
                                  {safeFormatDate(adjustment.adjustment_date, 'dd MMM yyyy')}
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p
                                  className={cn(
                                    'text-sm font-bold tabular-nums',
                                    isIncrease
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-destructive'
                                  )}
                                >
                                  {isIncrease ? '+' : ''}
                                  {quantity}
                                </p>
                                {adjustment.notes ? (
                                  <p className="max-w-[160px] truncate text-[11px] text-muted-foreground">
                                    {adjustment.notes}
                                  </p>
                                ) : (
                                  <p className="text-[11px] text-muted-foreground/60">No notes</p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {stockAdjustments.length > ADJUSTMENTS_PAGE_SIZE && (
                        <Pagination
                          page={adjustmentsPage}
                          total={stockAdjustments.length}
                          pageSize={ADJUSTMENTS_PAGE_SIZE}
                          onPageChange={setAdjustmentsPage}
                          label="adjustments"
                        />
                      )}
                    </>
                  )}
                </div>

                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                  <div className="mb-4">
                    <h3 className="text-sm font-bold text-card-foreground">Warehouse Snapshot</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">Inventory coverage and risk by location</p>
                  </div>
                  {warehouseSummary.length === 0 ? (
                    <div className="flex h-[180px] items-center justify-center text-sm text-muted-foreground">
                      No warehouses configured
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {warehouseSummary.map((warehouse) => (
                        <div key={warehouse.id} className="rounded-xl border border-border bg-background/50 p-3">
                          <div className="mb-2 flex items-center justify-between gap-3">
                            <div>
                              <p className="text-sm font-semibold text-card-foreground">{warehouse.name}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {warehouse.productCount} product{warehouse.productCount !== 1 ? 's' : ''}
                              </p>
                            </div>
                            <p className="text-sm font-bold tabular-nums text-card-foreground">
                              {money(warehouse.inventoryValue)}
                            </p>
                          </div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">Low stock items</span>
                            <span
                              className={cn(
                                'font-semibold tabular-nums',
                                warehouse.lowStockCount > 0
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              )}
                            >
                              {warehouse.lowStockCount}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* TAB: PRODUCTS */}
      {activeTab === 'Products' && (
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <div className="border-b border-border p-4">
            <div className="flex flex-col gap-3 md:flex-row">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  type="search"
                  aria-label="Search products"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name, SKU, barcode, AR reference, or category..."
                  className="pl-9 pr-8"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear product search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className={selectClassName}
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c === 'all' ? 'All Categories' : c}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className={selectClassName}
                >
                  <option value="all">All Status</option>
                  <option value="active">Active</option>
                  <option value="draft">Draft</option>
                  <option value="discontinued">Discontinued</option>
                </select>
                <select
                  aria-label="Filter by warehouse"
                  value={warehouseFilter}
                  onChange={(e) => setWarehouseFilter(e.target.value)}
                  className={selectClassName}
                >
                  <option value="all">All Warehouses</option>
                  {warehouses.map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Showing {filteredProducts.length} of {products.length} products across {warehouses.length} warehouse
              {warehouses.length !== 1 ? 's' : ''}
            </p>
          </div>

          {productsLoading ? (
            <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading products">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <EmptyState
              icon={Boxes}
              title="No products found"
              description="Try adjusting your search or filters, or add a new product."
              actionLabel={products.length === 0 ? 'Add Product' : undefined}
              onAction={
                products.length === 0
                  ? () => {
                      setEditingProduct(null);
                      setProductDialogOpen(true);
                    }
                  : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px]">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    {[
                      { label: 'Product', field: 'name' },
                      { label: 'SKU', field: 'sku' },
                      { label: 'Barcode / AR', field: 'barcode' },
                      { label: 'Category', field: 'category' },
                      { label: 'Warehouse', field: 'warehouse_name' },
                      { label: 'Stock', field: 'stock_quantity' },
                      { label: 'Unit Price', field: 'unit_price' },
                      { label: 'Cost Price', field: 'cost_price' },
                      { label: 'Value', field: 'inventory_value' },
                      { label: 'Status', field: 'status' },
                      { label: '', field: null },
                    ].map(({ label, field }) => (
                      <th
                        key={label || 'actions'}
                        onClick={field ? () => toggleSort(field) : undefined}
                        className={cn(
                          'whitespace-nowrap px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground',
                          field && 'cursor-pointer select-none hover:text-foreground'
                        )}
                      >
                        {label}
                        {field && <SortIcon field={field} activeField={sortField} dir={sortDir} />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pagedProducts.map((p) => {
                    const qty = Number(p.stock_quantity || 0);
                    const reorder = Number(p.reorder_level || 0);
                    const isLow = qty <= reorder;
                    return (
                      <tr key={p.id} className="group transition-colors hover:bg-muted/30">
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                              <Package className="h-4 w-4 text-primary" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-card-foreground">{p.name}</p>
                              {p.description && (
                                <p className="max-w-[160px] truncate text-[10px] text-muted-foreground">
                                  {p.description}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
                            {p.sku}
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
                              <Barcode className="h-3 w-3 text-muted-foreground" />
                              {p.barcode || p.sku}
                            </span>
                            {p.ar_reference ? (
                              <p className="text-[10px] text-muted-foreground">AR: {p.ar_reference}</p>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="text-xs capitalize text-muted-foreground">{p.category || 'general'}</span>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="text-xs text-muted-foreground">{p.warehouse_name || 'Default warehouse'}</span>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="min-w-[80px] space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={cn(
                                  'text-sm font-bold tabular-nums',
                                  qty === 0
                                    ? 'text-destructive'
                                    : isLow
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-card-foreground'
                                )}
                              >
                                {qty}
                              </span>
                              {isLow && qty > 0 && (
                                <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-400">
                                  Low
                                </span>
                              )}
                              {qty === 0 && (
                                <span className="rounded-full border border-destructive/25 bg-destructive/10 px-1.5 py-0.5 text-[9px] font-semibold text-destructive">
                                  Out
                                </span>
                              )}
                            </div>
                            <StockBar qty={qty} reorder={reorder} max={maxStock} />
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-sm font-semibold tabular-nums text-card-foreground">
                          {money(p.unit_price)}
                        </td>
                        <td className="px-4 py-3.5 text-sm tabular-nums text-muted-foreground">
                          {money(p.cost_price)}
                        </td>
                        <td className="px-4 py-3.5 text-sm font-semibold tabular-nums text-primary">
                          {money(p.inventory_value)}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusPill status={p.status} />
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Actions for ${p.name}`}
                                className="h-7 w-7 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100"
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                              <DropdownMenuItem
                                onClick={() => {
                                  setEditingProduct(p);
                                  setProductDialogOpen(true);
                                }}
                              >
                                <Pencil className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                Edit Product
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => {
                                  setEditingSale(null);
                                  setDraftSaleProductId(p.id);
                                  setSaleDialogOpen(true);
                                }}
                              >
                                <ShoppingCart className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                Record Sale
                              </DropdownMenuItem>
                              {isLow && (
                                <DropdownMenuItem onClick={() => handleOrderStock(p)}>
                                  <Truck className="mr-2 h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                                  Order Stock (Draft PO)
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem
                                onClick={() => {
                                  setScanInput(p.barcode || p.sku || '');
                                  handleTabChange('Barcode & AR');
                                }}
                              >
                                <Barcode className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                Open Barcode Card
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={async () => {
                                  const confirmed = await confirm({
                                    title: 'Delete product?',
                                    description: `Delete ${p.name}. Products with sales or purchase history cannot be deleted; mark them discontinued instead.`,
                                    confirmLabel: 'Delete product',
                                    destructive: true,
                                  });
                                  if (confirmed) deleteProductMutation.mutate(p.id);
                                }}
                              >
                                <Trash2 className="mr-2 h-3.5 w-3.5" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {filteredProducts.length > 0 && (
            <Pagination page={productPage} total={filteredProducts.length} onPageChange={setProductPage} label="products" />
          )}

          {filteredProducts.length > 0 && (
            <div className="flex flex-wrap gap-4 border-t border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
              <span>
                Total inventory value:{' '}
                <b className="tabular-nums text-foreground">{money(filteredProductTotals.value)}</b>
              </span>
              <span>
                Avg unit price:{' '}
                <b className="tabular-nums text-foreground">
                  {money(filteredProductTotals.priceSum / (filteredProducts.length || 1))}
                </b>
              </span>
              <span>
                Total units: <b className="tabular-nums text-foreground">{filteredProductTotals.units}</b>
              </span>
            </div>
          )}
        </div>
      )}

      {/* TAB: SALES */}
      {activeTab === 'Sales' && (
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <div className="flex flex-col gap-3 border-b border-border p-4 md:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                type="search"
                aria-label="Search sales"
                value={saleSearch}
                onChange={(e) => setSaleSearch(e.target.value)}
                placeholder="Search by product, customer, channel, or invoice..."
                className="pl-9 pr-8"
              />
              {saleSearch && (
                <button
                  type="button"
                  onClick={() => setSaleSearch('')}
                  aria-label="Clear sales search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="Filter sales by payment status"
                value={saleStatusFilter}
                onChange={(e) => setSaleStatusFilter(e.target.value)}
                className={selectClassName}
              >
                <option value="all">All Payment Status</option>
                <option value="paid">Paid</option>
                <option value="pending">Pending</option>
                <option value="refunded">Refunded</option>
              </select>
              <Button
                className="shrink-0"
                onClick={() => {
                  setEditingSale(null);
                  setDraftSaleProductId('');
                  setSaleDialogOpen(true);
                }}
                disabled={products.length === 0}
              >
                <ShoppingCart className="mr-2 h-4 w-4" />
                New Sale
              </Button>
            </div>
          </div>

          {salesLoading ? (
            <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading sales">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filteredSales.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title="No sales recorded"
              description={sales.length === 0 ? 'Add products first, then record sales.' : 'Try adjusting your search or filter.'}
              actionLabel={sales.length === 0 && products.length > 0 ? 'Record Sale' : undefined}
              onAction={
                sales.length === 0 && products.length > 0
                  ? () => {
                      setEditingSale(null);
                      setDraftSaleProductId('');
                      setSaleDialogOpen(true);
                    }
                  : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px]">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    {[
                      { label: 'Product', field: 'product_name' },
                      { label: 'Customer', field: 'customer_name' },
                      { label: 'Date', field: 'sale_date' },
                      { label: 'Qty', field: 'quantity' },
                      { label: 'Unit Price', field: 'unit_price' },
                      { label: 'Total', field: 'total_amount' },
                      { label: 'Channel', field: 'channel' },
                      { label: 'Payment', field: 'payment_status' },
                      { label: '', field: null },
                    ].map(({ label, field }) => (
                      <th
                        key={label || 'actions'}
                        onClick={field ? () => toggleSaleSort(field) : undefined}
                        className={cn(
                          'whitespace-nowrap px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground',
                          field && 'cursor-pointer select-none hover:text-foreground'
                        )}
                      >
                        {label}
                        {field && <SortIcon field={field} activeField={saleSortField} dir={saleSortDir} />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pagedSales.map((sale) => (
                    <tr key={sale.id} className="group transition-colors hover:bg-muted/30">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10">
                            <ShoppingCart className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          </div>
                          <p className="whitespace-nowrap text-sm font-semibold text-card-foreground">
                            {sale.product_name}
                          </p>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-sm text-foreground">
                          {sale.customer_name || <span className="italic text-muted-foreground">Walk-in</span>}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-sm text-muted-foreground">
                        {safeFormatDate(sale.sale_date, 'dd MMM yyyy')}
                      </td>
                      <td className="px-4 py-3.5 text-sm font-semibold tabular-nums text-card-foreground">
                        {sale.quantity}
                      </td>
                      <td className="px-4 py-3.5 text-sm tabular-nums text-muted-foreground">
                        {money(sale.unit_price)}
                      </td>
                      <td className="px-4 py-3.5 text-sm font-bold tabular-nums text-card-foreground">
                        {money(sale.total_amount)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs capitalize text-muted-foreground">
                          {sale.channel || 'direct'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusPill status={sale.payment_status} />
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Actions for sale of ${sale.product_name}`}
                              className="h-7 w-7 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuItem
                              onClick={() => {
                                setEditingSale(sale);
                                setSaleDialogOpen(true);
                              }}
                            >
                              <Pencil className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                              Edit Sale
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() =>
                                generateSaleInvoicePdf({ profile, sale, currencyInfo, convertAmount })
                              }
                            >
                              <FileText className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                              Download Invoice
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() =>
                                openEmailWorkflow({
                                  to: sale.customer_email || '',
                                  subject: `Invoice from ${profile.companyName || 'RiskFlow CRM'}`,
                                  body: buildInvoiceMessage({ profile, sale, total: money(sale.total_amount) }),
                                })
                              }
                            >
                              <Mail className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                              Email Invoice
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() =>
                                openWhatsAppWorkflow({
                                  phone: sale.customer_phone || '',
                                  message: buildInvoiceMessage({ profile, sale, total: money(sale.total_amount) }),
                                })
                              }
                            >
                              <MessageCircle className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                              WhatsApp Invoice
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={async () => {
                                const confirmed = await confirm({
                                  title: 'Delete sale?',
                                  description: 'This will remove the sale and restore the stock quantity.',
                                  confirmLabel: 'Delete sale',
                                  destructive: true,
                                });
                                if (confirmed) deleteSaleMutation.mutate(sale.id);
                              }}
                            >
                              <Trash2 className="mr-2 h-3.5 w-3.5" />
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {filteredSales.length > 0 && (
            <Pagination page={salePage} total={filteredSales.length} onPageChange={setSalePage} label="sales" />
          )}

          {filteredSales.length > 0 && (
            <div className="flex flex-wrap gap-4 border-t border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
              <span>
                Booked sales: <b className="tabular-nums text-foreground">{money(filteredSaleTotals.booked)}</b>
              </span>
              <span>
                Total units sold: <b className="tabular-nums text-foreground">{filteredSaleTotals.units}</b>
              </span>
              <span>
                Refunded: <b className="tabular-nums text-destructive">{money(filteredSaleTotals.refunded)}</b>
              </span>
              <span>
                Pending:{' '}
                <b className="tabular-nums text-amber-600 dark:text-amber-400">
                  {money(filteredSaleTotals.pending)}
                </b>
              </span>
            </div>
          )}
        </div>
      )}

      {/* TAB: ANALYTICS */}
      {activeTab === 'Analytics' && (
        <>
          <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            {['paid', 'pending', 'refunded'].map((status) => {
              const summary = paymentStatusSummary[status];
              const colors = {
                paid: 'hsl(var(--chart-2))',
                pending: 'hsl(var(--chart-3))',
                refunded: 'hsl(var(--chart-5))',
              };
              const icons = { paid: ArrowUpCircle, pending: RefreshCw, refunded: ArrowDownCircle };
              const Icon = icons[status];
              return (
                <div key={status} className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                  <div className="mb-3 flex items-center gap-2">
                    <Icon className="h-4 w-4" style={{ color: colors[status] }} />
                    <span className="text-sm font-semibold capitalize text-foreground">{status}</span>
                  </div>
                  <p className="mb-1 text-2xl font-bold tabular-nums text-card-foreground">{money(summary.total)}</p>
                  <p className="text-xs text-muted-foreground">
                    {summary.count} transaction{summary.count !== 1 ? 's' : ''}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h3 className="mb-4 text-sm font-bold text-card-foreground">Revenue by Channel</h3>
              {channelData.length === 0 ? (
                <div className="flex h-[160px] items-center justify-center text-sm text-muted-foreground">
                  No sales data
                </div>
              ) : (
                <div className="space-y-3">
                  {channelData.map((ch, i) => (
                    <div key={ch.name}>
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-sm font-medium capitalize text-foreground">{ch.name}</span>
                        <span className="text-sm font-bold tabular-nums text-card-foreground">
                          {money(ch.Revenue)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full transition-all duration-700"
                          style={{
                            width: pct(ch.Revenue, totalRevenue),
                            backgroundColor: CHART_COLORS[i % CHART_COLORS.length],
                          }}
                        />
                      </div>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        {ch.Orders} order{ch.Orders !== 1 ? 's' : ''} | {pct(ch.Revenue, totalRevenue)} of total
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h3 className="mb-4 text-sm font-bold text-card-foreground">Profit Margin by Product</h3>
              <div className="max-h-[260px] space-y-3 overflow-y-auto pr-1">
                {profitMargins.length === 0 ? (
                  <div className="flex h-[160px] items-center justify-center text-sm text-muted-foreground">
                    No sales recorded yet
                  </div>
                ) : (
                  profitMargins.map((p) => (
                    <div key={p.id}>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="max-w-[180px] truncate text-xs font-medium text-foreground">{p.name}</span>
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              'text-xs font-bold tabular-nums',
                              p.margin >= 30
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : p.margin >= 10
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-destructive'
                            )}
                          >
                            {p.margin.toFixed(1)}%
                          </span>
                          <span className="text-xs tabular-nums text-muted-foreground">{money(p.profit)}</span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(Math.max(p.margin, 0), 100)}%`,
                            backgroundColor:
                              p.margin >= 30
                                ? 'hsl(var(--chart-2))'
                                : p.margin >= 10
                                  ? 'hsl(var(--chart-3))'
                                  : 'hsl(var(--chart-5))',
                          }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h3 className="mb-4 text-sm font-bold text-card-foreground">Monthly Performance</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    {['Month', 'Orders', 'Revenue', 'Avg Order Value', 'Units Sold'].map((h) => (
                      <th
                        key={h}
                        className="pb-2 pr-6 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {monthlySales.map((row) => (
                    <tr key={row.month} className="hover:bg-muted/30">
                      <td className="py-3 pr-6 font-semibold text-card-foreground">{row.month}</td>
                      <td className="py-3 pr-6 tabular-nums text-foreground">{row.Orders}</td>
                      <td className="py-3 pr-6 font-bold tabular-nums text-card-foreground">{money(row.Revenue)}</td>
                      <td className="py-3 pr-6 tabular-nums text-foreground">
                        {row.Orders > 0 ? money(row.Revenue / row.Orders) : '-'}
                      </td>
                      <td className="py-3 pr-6 tabular-nums text-foreground">{row.Units}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* TAB: BARCODE & AR */}
      {activeTab === 'Barcode & AR' && (
        <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10">
                <Barcode className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-card-foreground">Barcode Lookup</h3>
                <p className="text-xs text-muted-foreground">Type or paste a scanner value, SKU, or AR reference.</p>
              </div>
            </div>
            <div className="mt-5 flex gap-2">
              <Input
                value={scanInput}
                onChange={(event) => setScanInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') handleBarcodeLookup();
                }}
                placeholder="Scan barcode or enter SKU"
              />
              <Button onClick={handleBarcodeLookup}>Find</Button>
            </div>
            <div className="mt-5 rounded-2xl border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
              Hardware barcode scanners work now because they type into this focused field and press Enter. Camera
              scanning and WebXR AR previews need HTTPS/device permissions and can be connected when this moves from
              local desktop mode to hosted deployment.
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div className="space-y-4 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-cyan-500/10">
                    <View className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-card-foreground">AR-ready Inventory Metadata</h3>
                    <p className="text-xs text-muted-foreground">
                      Attach AR references now; connect 3D viewers later.
                    </p>
                  </div>
                </div>
                <div className="relative w-full sm:w-56">
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search barcode and AR metadata"
                    value={arSearch}
                    onChange={(e) => setArSearch(e.target.value)}
                    placeholder="Filter catalog..."
                    className="h-9 pl-8 pr-7 text-xs"
                  />
                  {arSearch && (
                    <button
                      type="button"
                      onClick={() => setArSearch('')}
                      aria-label="Clear metadata search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              {filteredArProducts.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {products.length === 0
                    ? 'Add products to manage barcode and AR references.'
                    : 'No products match that filter.'}
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {pagedArProducts.map((product) => (
                    <div
                      key={product.id}
                      className="rounded-2xl border border-border bg-background/50 p-4"
                    >
                      <p className="text-sm font-semibold text-card-foreground">{product.name}</p>
                      <p className="mt-1 font-mono text-xs text-muted-foreground">{product.barcode || product.sku}</p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        AR ref: {product.ar_reference || 'Not added'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {filteredArProducts.length > 0 && (
              <Pagination
                page={arPage}
                total={filteredArProducts.length}
                pageSize={AR_PAGE_SIZE}
                onPageChange={setArPage}
                label="products"
              />
            )}
          </div>
        </div>
      )}

      <ProductFormDialog
        open={productDialogOpen}
        onOpenChange={setProductDialogOpen}
        product={editingProduct}
        warehouses={warehouses}
        isSaving={productMutation.isPending}
        onSave={(data) => productMutation.mutate({ id: editingProduct?.id, data })}
      />
      <SaleFormDialog
        open={saleDialogOpen}
        onOpenChange={setSaleDialogOpen}
        sale={editingSale}
        products={products}
        initialProductId={draftSaleProductId}
        isSaving={saleMutation.isPending}
        onSave={(data) => saleMutation.mutate({ id: editingSale?.id, data })}
      />
      <StockAdjustmentDialog
        open={adjustmentDialogOpen}
        onOpenChange={setAdjustmentDialogOpen}
        products={products}
        isSaving={adjustmentMutation.isPending}
        onSave={(data) => adjustmentMutation.mutate(data)}
      />
    </div>
  );
}
