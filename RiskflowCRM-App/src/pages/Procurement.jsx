import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import Pagination, { paginate } from '@/components/shared/Pagination';
import { Skeleton } from '@/components/ui/skeleton';
import SupplierFormDialog from '@/components/procurement/SupplierFormDialog';
import PurchaseOrderFormDialog from '@/components/procurement/PurchaseOrderFormDialog';
import {
  AlertCircle,
  CheckCircle2,
  FileDown,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Plus,
  RefreshCw,
  ShoppingBag,
  Truck,
  Users,
} from 'lucide-react';
import { useBusiness } from '@/lib/BusinessContext';
import { useConfirm } from '@/lib/ConfirmContext';
import { useCurrency } from '@/lib/CurrencyContext';
import { safeFormatDate, safeParseDate, isWithinDateRange } from '@/lib/dateUtils';
import { exportPurchaseOrderPdf } from '@/lib/invoices';
import { openEmailWorkflow, openWhatsAppWorkflow } from '@/lib/workflowLinks';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/use-toast';

const CHART_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
];

const PO_STATUS_STYLES = {
  received: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-400',
  ordered: 'bg-blue-500/10 text-blue-700 border-blue-500/20 dark:text-blue-400',
  draft: 'bg-muted text-muted-foreground border-border',
  cancelled: 'bg-red-500/10 text-red-700 border-red-500/20 dark:text-red-400',
};

const APPROVAL_STATUS_STYLES = {
  approved: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-400',
  not_required: 'bg-muted text-muted-foreground border-border',
  pending: 'bg-amber-500/10 text-amber-700 border-amber-500/20 dark:text-amber-400',
  rejected: 'bg-red-500/10 text-red-700 border-red-500/20 dark:text-red-400',
};

const PAYMENT_STATUS_STYLES = {
  paid: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-400',
  partially_paid: 'bg-amber-500/10 text-amber-700 border-amber-500/20 dark:text-amber-400',
  pending: 'bg-muted text-muted-foreground border-border',
};

const SUPPLIER_STATUS_STYLES = {
  active: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-400',
  inactive: 'bg-muted text-muted-foreground border-border',
};

function ProcurementChartTooltip({ active, payload, label, formatMoney }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover text-popover-foreground border border-border rounded-lg p-3 shadow-lg text-xs">
      {label && <p className="font-semibold mb-1">{label}</p>}
      {payload.map((entry) => (
        <p key={entry.name} className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.payload?.fill || entry.color || entry.fill }} />
            {entry.name}
          </span>
          <b className="text-foreground">
            {String(entry.name).toLowerCase().includes('spend') || entry.dataKey === 'Spend'
              ? formatMoney(entry.value)
              : entry.value}
          </b>
        </p>
      ))}
    </div>
  );
}

export default function Procurement() {
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { profile } = useBusiness();
  const { formatMoney } = useCurrency();
  const confirm = useConfirm();

  const [activeTab, setActiveTab] = useState('orders');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierStatus, setSupplierStatus] = useState('all');
  const [supplierSort, setSupplierSort] = useState('name_asc');
  const [supplierPage, setSupplierPage] = useState(1);

  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatus, setOrderStatus] = useState('all');
  const [orderSort, setOrderSort] = useState('order_date_desc');
  const [orderPage, setOrderPage] = useState(1);

  const [supplierDialogOpen, setSupplierDialogOpen] = useState(false);
  const [orderDialogOpen, setOrderDialogOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [editingOrder, setEditingOrder] = useState(null);
  const [prefillProductId, setPrefillProductId] = useState('');
  const [prefillStatus, setPrefillStatus] = useState('');

  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => crmClient.suppliers.list('-created_date'),
  });
  const ordersQuery = useQuery({
    queryKey: ['purchase-orders'],
    queryFn: () => crmClient.purchases.list('-order_date'),
  });
  const productsQuery = useQuery({
    queryKey: ['products'],
    queryFn: () => crmClient.products.list('-created_date'),
  });

  const suppliers = useMemo(() => suppliersQuery.data ?? [], [suppliersQuery.data]);
  const purchaseOrders = useMemo(() => ordersQuery.data ?? [], [ordersQuery.data]);
  const products = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);

  const suppliersLoading = suppliersQuery.isPending;
  const ordersLoading = ordersQuery.isPending;
  const kpiLoading = suppliersLoading || ordersLoading;
  const hasError = suppliersQuery.isError || ordersQuery.isError || productsQuery.isError;
  const errorMessage = suppliersQuery.error?.message || ordersQuery.error?.message || productsQuery.error?.message;

  const supplierMap = useMemo(
    () => new Map(suppliers.map((s) => [s.id, s])),
    [suppliers]
  );

  // Deep links: ?new=1 and ?productId=... (e.g. from Inventory low-stock "Create Draft PO")
  useEffect(() => {
    const wantsNew = searchParams.get('new') === '1';
    const productId = searchParams.get('productId') || '';
    if (!wantsNew && !productId) return;
    if (suppliersLoading || productsQuery.isPending) return;

    setActiveTab('orders');
    setEditingOrder(null);
    setPrefillProductId(productId);
    setPrefillStatus(productId ? 'draft' : '');
    setOrderDialogOpen(true);

    const next = new URLSearchParams(searchParams);
    next.delete('new');
    next.delete('productId');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, suppliersLoading, productsQuery.isPending]);

  const supplierMutation = useMutation({
    mutationFn: ({ id, data }) => (id ? crmClient.suppliers.update(id, data) : crmClient.suppliers.create(data)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      setSupplierDialogOpen(false);
      setEditingSupplier(null);
      toast({ title: 'Supplier saved' });
    },
    onError: (error) => toast({ title: 'Supplier save failed', description: error.message, variant: 'destructive' }),
  });

  const purchaseMutation = useMutation({
    mutationFn: ({ id, data }) => (id ? crmClient.purchases.update(id, data) : crmClient.purchases.create(data)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      setOrderDialogOpen(false);
      setEditingOrder(null);
      setPrefillProductId('');
      setPrefillStatus('');
      toast({ title: 'Purchase order saved' });
    },
    onError: (error) => toast({ title: 'Purchase order failed', description: error.message, variant: 'destructive' }),
  });

  const markReceivedMutation = useMutation({
    mutationFn: (orderId) => crmClient.purchases.update(orderId, { status: 'received' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      toast({ title: 'Order marked as received', description: 'Inventory stock quantities have been updated.' });
    },
    onError: (error) => toast({ title: 'Could not mark order received', description: error.message, variant: 'destructive' }),
  });

  const deleteSupplierMutation = useMutation({
    mutationFn: (id) => crmClient.suppliers.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      toast({ title: 'Supplier deleted' });
    },
    onError: (error) => toast({ title: 'Delete failed', description: error.message, variant: 'destructive' }),
  });

  const deletePurchaseMutation = useMutation({
    mutationFn: (id) => crmClient.purchases.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      toast({ title: 'Purchase order deleted' });
    },
    onError: (error) => toast({ title: 'Delete failed', description: error.message, variant: 'destructive' }),
  });

  // Memoized KPI stats (excluding cancelled POs from spend)
  const kpiStats = useMemo(() => {
    const activeOrders = purchaseOrders.filter((o) => o.status !== 'cancelled');
    const receivedOrders = purchaseOrders.filter((o) => o.status === 'received');
    const openOrders = purchaseOrders.filter((o) => o.status === 'ordered' || o.status === 'draft');
    const pendingApprovals = purchaseOrders.filter((o) => o.approval_status === 'pending' && o.status !== 'cancelled');
    const totalPurchaseValue = activeOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    const receivedUnits = receivedOrders.reduce((sum, o) => sum + Number(o.quantity || 0), 0);
    const activeSuppliers = suppliers.filter((s) => s.status === 'active').length;

    return {
      supplierCount: suppliers.length,
      activeSuppliers,
      totalPurchaseValue,
      activeOrderCount: activeOrders.length,
      receivedUnits,
      openOrderCount: openOrders.length,
      pendingApprovalsCount: pendingApprovals.length,
    };
  }, [purchaseOrders, suppliers]);

  const spendBySupplierId = useMemo(() => {
    const totals = new Map();
    purchaseOrders.forEach((order) => {
      if (order.status === 'cancelled') return;
      totals.set(order.supplier_id, (totals.get(order.supplier_id) || 0) + Number(order.total_amount || 0));
    });
    return totals;
  }, [purchaseOrders]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    const list = suppliers.filter((s) => {
      if (supplierStatus !== 'all' && s.status !== supplierStatus) return false;
      if (!q) return true;
      return [s.name, s.contact_person, s.email, s.phone, s.payment_terms]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });

    return [...list].sort((a, b) => {
      if (supplierSort === 'name_desc') return String(b.name || '').localeCompare(String(a.name || ''));
      if (supplierSort === 'spend_desc') return (spendBySupplierId.get(b.id) || 0) - (spendBySupplierId.get(a.id) || 0);
      if (supplierSort === 'newest') {
        return (safeParseDate(b.created_date)?.getTime() || 0) - (safeParseDate(a.created_date)?.getTime() || 0);
      }
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
  }, [suppliers, supplierSearch, supplierStatus, supplierSort, spendBySupplierId]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    const list = purchaseOrders.filter((o) => {
      if (orderStatus !== 'all' && o.status !== orderStatus) return false;
      if (!q) return true;
      return [o.product_name, o.supplier_name, o.status, o.approval_status, o.payment_status, o.notes]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });

    return [...list].sort((a, b) => {
      if (orderSort === 'order_date_asc') {
        return (safeParseDate(a.order_date)?.getTime() || 0) - (safeParseDate(b.order_date)?.getTime() || 0);
      }
      if (orderSort === 'amount_desc') return Number(b.total_amount || 0) - Number(a.total_amount || 0);
      if (orderSort === 'amount_asc') return Number(a.total_amount || 0) - Number(b.total_amount || 0);
      if (orderSort === 'status') return String(a.status || '').localeCompare(String(b.status || ''));
      return (safeParseDate(b.order_date)?.getTime() || 0) - (safeParseDate(a.order_date)?.getTime() || 0);
    });
  }, [purchaseOrders, orderSearch, orderStatus, orderSort]);

  useEffect(() => { setSupplierPage(1); }, [supplierSearch, supplierStatus, supplierSort]);
  useEffect(() => { setOrderPage(1); }, [orderSearch, orderStatus, orderSort]);

  const pagedSuppliers = paginate(filteredSuppliers, supplierPage);
  const pagedOrders = paginate(filteredOrders, orderPage);

  const supplierSpend = useMemo(() => {
    const acc = {};
    purchaseOrders.forEach((order) => {
      if (order.status === 'cancelled') return;
      const key = order.supplier_id || order.supplier_name || 'unknown';
      if (!acc[key]) {
        acc[key] = { name: order.supplier_name || 'Supplier', Spend: 0, Orders: 0 };
      }
      acc[key].Spend += Number(order.total_amount || 0);
      acc[key].Orders += 1;
    });
    return Object.values(acc).sort((a, b) => b.Spend - a.Spend).slice(0, 6);
  }, [purchaseOrders]);

  const monthlyPurchases = useMemo(() => Array.from({ length: 6 }, (_, index) => {
    const month = subMonths(new Date(), 5 - index);
    const start = startOfMonth(month);
    const end = endOfMonth(month);
    const orders = purchaseOrders.filter(
      (o) => o.status !== 'cancelled' && isWithinDateRange(o.order_date, start, end)
    );
    return {
      month: format(month, 'MMM'),
      Spend: orders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0),
      Orders: orders.length,
    };
  }), [purchaseOrders]);

  const handleMarkReceived = async (order) => {
    const confirmed = await confirm({
      title: 'Mark purchase order as received?',
      description: `Receiving ${order.quantity} units of ${order.product_name} will add stock to your inventory.`,
      confirmLabel: 'Mark Received',
    });
    if (confirmed) {
      markReceivedMutation.mutate(order.id);
    }
  };

  const handleEmailSupplier = (supplier, order = null) => {
    const subject = order
      ? `Purchase Order: ${order.product_name} (${safeFormatDate(order.order_date)})`
      : `Supplier Inquiry from ${profile.companyName || 'RiskFlow CRM'}`;
    const body = order
      ? [
        `Hello ${supplier?.contact_person || supplier?.name || 'Supplier'},`,
        '',
        `Regarding our purchase order for ${order.product_name}:`,
        `Quantity: ${order.quantity}`,
        `Total Amount: ${formatMoney(order.total_amount)}`,
        `Expected Date: ${safeFormatDate(order.expected_date)}`,
        `Status: ${order.status}`,
        '',
        `Regards,`,
        profile.companyName || 'RiskFlow CRM',
      ].join('\n')
      : [
        `Hello ${supplier?.contact_person || supplier?.name || 'Supplier'},`,
        '',
        `We are reaching out from ${profile.companyName || 'RiskFlow CRM'}.`,
        '',
        'Regards,',
        profile.companyName || 'RiskFlow CRM',
      ].join('\n');

    openEmailWorkflow({ to: supplier?.email || '', subject, body });
  };

  const handleWhatsAppSupplier = (supplier, order = null) => {
    const message = order
      ? `Hello ${supplier?.name || 'Supplier'}, following up on our PO from ${profile.companyName || 'RiskFlow CRM'} for ${order.quantity}x ${order.product_name} (${formatMoney(order.total_amount)}). Expected: ${safeFormatDate(order.expected_date)}.`
      : `Hello ${supplier?.name || 'Supplier'}, reaching out from ${profile.companyName || 'RiskFlow CRM'} regarding supply coordination.`;
    openWhatsAppWorkflow({ phone: supplier?.phone || '', message });
  };

  const handleExportPoPdf = (order) => {
    const supplier = supplierMap.get(order.supplier_id) || { name: order.supplier_name };
    try {
      exportPurchaseOrderPdf(order, supplier, profile, formatMoney);
      toast({ title: 'PO PDF exported', description: `${order.product_name} purchase order downloaded.` });
    } catch (error) {
      toast({ title: 'PDF export failed', description: error.message || 'Could not generate PO PDF.', variant: 'destructive' });
    }
  };

  const handleRetryAll = () => {
    suppliersQuery.refetch();
    ordersQuery.refetch();
    productsQuery.refetch();
  };

  return (
    <div>
      <PageHeader
        title="Procurement"
        subtitle={`${profile.companyName || 'Your business'} supplier operations | ${suppliers.length} suppliers | ${purchaseOrders.length} purchase orders`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setEditingSupplier(null); setSupplierDialogOpen(true); }}>
              <Users className="w-4 h-4 mr-2" />Add Supplier
            </Button>
            <Button
              onClick={() => {
                setEditingOrder(null);
                setPrefillProductId('');
                setPrefillStatus('');
                setOrderDialogOpen(true);
              }}
              disabled={suppliers.length === 0 || products.length === 0}
            >
              <Plus className="w-4 h-4 mr-2" />New Purchase Order
            </Button>
          </div>
        }
      />

      {hasError && (
        <div className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3" role="alert">
          <div className="flex items-start gap-2.5 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <div>
              <p className="font-semibold">Failed to load procurement data</p>
              <p className="text-xs opacity-90">{errorMessage || 'Please try again.'}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={handleRetryAll} className="shrink-0">
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />Retry
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        {[
          {
            label: 'Suppliers',
            value: kpiStats.supplierCount,
            sub: `${kpiStats.activeSuppliers} active vendor relationships`,
          },
          {
            label: 'Purchase Spend',
            value: formatMoney(kpiStats.totalPurchaseValue),
            sub: `${kpiStats.activeOrderCount} active orders (excl. cancelled)`,
          },
          {
            label: 'Received Units',
            value: kpiStats.receivedUnits.toLocaleString(),
            sub: 'Stock moved into inventory',
          },
          {
            label: 'Open Orders',
            value: kpiStats.openOrderCount,
            sub: kpiStats.pendingApprovalsCount > 0
              ? `${kpiStats.pendingApprovalsCount} pending approval`
              : 'Draft or awaiting receipt',
            highlight: kpiStats.pendingApprovalsCount > 0 ? 'text-amber-600 dark:text-amber-400' : undefined,
          },
        ].map(({ label, value, sub, highlight }) => (
          <div key={label} className="bg-card rounded-xl border border-border p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">{label}</p>
            {kpiLoading ? (
              <>
                <Skeleton className="h-8 w-24 mb-2" />
                <Skeleton className="h-3 w-40" />
              </>
            ) : (
              <>
                <p className={cn('text-3xl font-bold break-words', highlight || 'text-card-foreground')}>{value}</p>
                <p className="text-xs text-muted-foreground mt-1.5">{sub}</p>
              </>
            )}
          </div>
        ))}
      </div>

      {suppliersLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" aria-busy="true" aria-label="Loading procurement">
          <Skeleton className="h-[280px] w-full rounded-xl" />
          <Skeleton className="h-[280px] w-full rounded-xl" />
          <Skeleton className="h-[320px] w-full rounded-xl lg:col-span-2" />
        </div>
      ) : suppliers.length === 0 ? (
        <EmptyState
          icon={Truck}
          title="No suppliers yet"
          description="Add suppliers first, then place purchase orders to bring stock into inventory."
          actionLabel="Add Supplier"
          onAction={() => { setEditingSupplier(null); setSupplierDialogOpen(true); }}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
            <div className="bg-card rounded-xl border border-border p-5">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-card-foreground">Monthly Procurement</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Active PO spend over the last 6 months (excl. cancelled)</p>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={monthlyPurchases} margin={{ top: 0, right: 5, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip content={<ProcurementChartTooltip formatMoney={formatMoney} />} />
                  <Bar dataKey="Spend" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="min-w-0 bg-card rounded-xl border border-border p-5">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-card-foreground">Top Supplier Spend</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Largest vendor relationships by active purchase value</p>
              </div>
              {supplierSpend.length === 0 ? (
                <div className="flex items-center justify-center h-[240px] text-sm text-muted-foreground">No active purchase orders yet</div>
              ) : (
                <div className="grid grid-cols-1 2xl:grid-cols-[minmax(180px,1fr)_minmax(200px,1.1fr)] gap-4 items-center">
                  <ResponsiveContainer width="100%" height={220}>
                    <PieChart>
                      <Pie data={supplierSpend} dataKey="Spend" nameKey="name" innerRadius={56} outerRadius={86} paddingAngle={3}>
                        {supplierSpend.map((entry, index) => (
                          <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip content={<ProcurementChartTooltip formatMoney={formatMoney} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <ul className="min-w-0 space-y-2 text-xs">
                    {supplierSpend.map((entry, index) => (
                      <li key={entry.name} className="flex items-start justify-between gap-3 min-w-0">
                        <span className="flex items-start gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 mt-1 rounded-full flex-shrink-0" style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} />
                          <span className="text-card-foreground leading-snug break-words">{entry.name}</span>
                        </span>
                        <span className="font-medium text-muted-foreground shrink-0 tabular-nums">{formatMoney(entry.Spend)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="flex gap-1 bg-card border border-border rounded-xl p-1 mb-4 w-fit" role="tablist" aria-label="Procurement sections">
            {[
              { id: 'orders', label: 'Purchase Orders', count: purchaseOrders.length },
              { id: 'suppliers', label: 'Suppliers', count: suppliers.length },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2',
                  activeTab === tab.id
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                )}
              >
                {tab.label}
                <span className={cn(
                  'text-[11px] px-1.5 py-0.5 rounded-full',
                  activeTab === tab.id ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-muted-foreground'
                )}>
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {activeTab === 'orders' && (
            <div className="bg-card rounded-xl border border-border overflow-hidden">
              <div className="p-5 border-b border-border flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-card-foreground">Purchase Orders</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Track order status, approvals, payments, PDFs, and stock receipts</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Input
                    type="search"
                    aria-label="Search purchase orders"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Search orders..."
                    className="w-full sm:w-52"
                  />
                  <Select value={orderStatus} onValueChange={setOrderStatus}>
                    <SelectTrigger className="w-36" aria-label="Filter purchase order status">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Statuses</SelectItem>
                      <SelectItem value="draft">Draft</SelectItem>
                      <SelectItem value="ordered">Ordered</SelectItem>
                      <SelectItem value="received">Received</SelectItem>
                      <SelectItem value="cancelled">Cancelled</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={orderSort} onValueChange={setOrderSort}>
                    <SelectTrigger className="w-40" aria-label="Sort purchase orders">
                      <SelectValue placeholder="Sort by" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="order_date_desc">Newest First</SelectItem>
                      <SelectItem value="order_date_asc">Oldest First</SelectItem>
                      <SelectItem value="amount_desc">Highest Amount</SelectItem>
                      <SelectItem value="amount_asc">Lowest Amount</SelectItem>
                      <SelectItem value="status">Status</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {ordersLoading ? (
                <div className="p-4 space-y-3" aria-busy="true" aria-label="Loading purchase orders">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="p-8">
                  <EmptyState
                    icon={ShoppingBag}
                    title={purchaseOrders.length === 0 ? 'No purchase orders yet' : 'No matching purchase orders'}
                    description={
                      purchaseOrders.length === 0
                        ? 'Create a purchase order once suppliers and products are available.'
                        : 'Try clearing your search or status filter.'
                    }
                    actionLabel={purchaseOrders.length === 0 ? 'New Purchase Order' : undefined}
                    onAction={
                      purchaseOrders.length === 0
                        ? () => {
                          setEditingOrder(null);
                          setPrefillProductId('');
                          setPrefillStatus('');
                          setOrderDialogOpen(true);
                        }
                        : undefined
                    }
                  />
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px]">
                      <thead>
                        <tr className="border-b border-border bg-muted/30">
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Order</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Qty</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Amount</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Status</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Approval</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Payment</th>
                          <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedOrders.map((order) => {
                          const supplier = supplierMap.get(order.supplier_id);
                          const canMarkReceived =
                            ['draft', 'ordered'].includes(order.status) &&
                            order.approval_status !== 'pending' &&
                            order.approval_status !== 'rejected';
                          const approvalStatus = order.approval_status || 'approved';
                          const paymentStatus = order.payment_status || 'pending';

                          return (
                            <tr key={order.id} className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                              <td className="px-4 py-3">
                                <p className="text-sm font-semibold text-card-foreground">{order.product_name}</p>
                                <p className="text-xs text-muted-foreground">
                                  {order.supplier_name} | Ordered {safeFormatDate(order.order_date)}
                                  {order.expected_date ? ` | Due ${safeFormatDate(order.expected_date)}` : ''}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-sm text-card-foreground">{order.quantity}</td>
                              <td className="px-4 py-3">
                                <p className="text-sm font-medium text-card-foreground">{formatMoney(order.total_amount)}</p>
                                {paymentStatus === 'partially_paid' && Number(order.amount_paid || 0) > 0 && (
                                  <p className="text-[11px] text-muted-foreground">Paid {formatMoney(order.amount_paid)}</p>
                                )}
                              </td>
                              <td className="px-4 py-3">
                                <Badge variant="outline" className={cn('text-[10px] capitalize', PO_STATUS_STYLES[order.status] || PO_STATUS_STYLES.draft)}>
                                  {order.status}
                                </Badge>
                              </td>
                              <td className="px-4 py-3">
                                <Badge variant="outline" className={cn('text-[10px] capitalize', APPROVAL_STATUS_STYLES[approvalStatus] || APPROVAL_STATUS_STYLES.approved)}>
                                  {approvalStatus.replace(/_/g, ' ')}
                                </Badge>
                              </td>
                              <td className="px-4 py-3">
                                <Badge variant="outline" className={cn('text-[10px] capitalize', PAYMENT_STATUS_STYLES[paymentStatus] || PAYMENT_STATUS_STYLES.pending)}>
                                  {paymentStatus.replace(/_/g, ' ')}
                                </Badge>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center justify-end gap-1">
                                  {canMarkReceived && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="h-8 text-xs"
                                      disabled={markReceivedMutation.isPending}
                                      onClick={() => handleMarkReceived(order)}
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-600 dark:text-emerald-400" />
                                      Receive
                                    </Button>
                                  )}
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    title="Export PO PDF"
                                    aria-label={`Export PDF for ${order.product_name}`}
                                    onClick={() => handleExportPoPdf(order)}
                                  >
                                    <FileDown className="w-4 h-4" />
                                  </Button>
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for purchase order ${order.product_name}`}>
                                        <MoreHorizontal className="w-4 h-4" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                      <DropdownMenuItem onClick={() => { setEditingOrder(order); setOrderDialogOpen(true); }}>
                                        Edit Order
                                      </DropdownMenuItem>
                                      {canMarkReceived && (
                                        <DropdownMenuItem onClick={() => handleMarkReceived(order)}>
                                          <CheckCircle2 className="w-3.5 h-3.5 mr-2" />Mark as Received
                                        </DropdownMenuItem>
                                      )}
                                      <DropdownMenuItem onClick={() => handleExportPoPdf(order)}>
                                        <FileDown className="w-3.5 h-3.5 mr-2" />Export PDF
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem onClick={() => handleEmailSupplier(supplier, order)}>
                                        <Mail className="w-3.5 h-3.5 mr-2" />Email Supplier
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => handleWhatsAppSupplier(supplier, order)}>
                                        <MessageCircle className="w-3.5 h-3.5 mr-2" />WhatsApp Supplier
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        className="text-destructive"
                                        onClick={async () => {
                                          const confirmed = await confirm({
                                            title: 'Delete purchase order?',
                                            description: 'If stock was already received, deleting this order will reverse that stock movement.',
                                            confirmLabel: 'Delete purchase order',
                                            destructive: true,
                                          });
                                          if (confirmed) deletePurchaseMutation.mutate(order.id);
                                        }}
                                      >
                                        Delete
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <Pagination page={orderPage} total={filteredOrders.length} onPageChange={setOrderPage} label="orders" />
                </>
              )}
            </div>
          )}

          {activeTab === 'suppliers' && (
            <div className="bg-card rounded-xl border border-border overflow-hidden">
              <div className="p-5 border-b border-border flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-card-foreground">Suppliers</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Manage vendors, payment terms, direct outreach, and active spend</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Input
                    type="search"
                    aria-label="Search suppliers"
                    value={supplierSearch}
                    onChange={(e) => setSupplierSearch(e.target.value)}
                    placeholder="Search suppliers..."
                    className="w-full sm:w-52"
                  />
                  <Select value={supplierStatus} onValueChange={setSupplierStatus}>
                    <SelectTrigger className="w-36" aria-label="Filter supplier status">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Statuses</SelectItem>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={supplierSort} onValueChange={setSupplierSort}>
                    <SelectTrigger className="w-40" aria-label="Sort suppliers">
                      <SelectValue placeholder="Sort by" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="name_asc">Name (A–Z)</SelectItem>
                      <SelectItem value="name_desc">Name (Z–A)</SelectItem>
                      <SelectItem value="spend_desc">Highest Spend</SelectItem>
                      <SelectItem value="newest">Newest First</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {filteredSuppliers.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  No suppliers match your current search or filter.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px]">
                      <thead>
                        <tr className="border-b border-border bg-muted/30">
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Supplier</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Terms</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Active Spend</th>
                          <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Status</th>
                          <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedSuppliers.map((supplier) => (
                          <tr key={supplier.id} className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                            <td className="px-4 py-3">
                              <p className="text-sm font-semibold text-card-foreground">{supplier.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {supplier.contact_person || supplier.email || supplier.phone || 'No contact details'}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-sm text-card-foreground">{supplier.payment_terms || 'Net 30'}</td>
                            <td className="px-4 py-3 text-sm text-card-foreground">
                              {formatMoney(spendBySupplierId.get(supplier.id) || 0)}
                            </td>
                            <td className="px-4 py-3">
                              <Badge variant="outline" className={cn('text-[10px] capitalize', SUPPLIER_STATUS_STYLES[supplier.status] || SUPPLIER_STATUS_STYLES.inactive)}>
                                {supplier.status}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Email supplier"
                                  aria-label={`Email ${supplier.name}`}
                                  onClick={() => handleEmailSupplier(supplier)}
                                >
                                  <Mail className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="WhatsApp supplier"
                                  aria-label={`WhatsApp ${supplier.name}`}
                                  onClick={() => handleWhatsAppSupplier(supplier)}
                                >
                                  <MessageCircle className="w-4 h-4" />
                                </Button>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${supplier.name}`}>
                                      <MoreHorizontal className="w-4 h-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem onClick={() => { setEditingSupplier(supplier); setSupplierDialogOpen(true); }}>
                                      Edit Supplier
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => handleEmailSupplier(supplier)}>
                                      <Mail className="w-3.5 h-3.5 mr-2" />Email
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => handleWhatsAppSupplier(supplier)}>
                                      <MessageCircle className="w-3.5 h-3.5 mr-2" />WhatsApp
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive"
                                      onClick={async () => {
                                        const confirmed = await confirm({
                                          title: 'Delete supplier?',
                                          description: `Delete ${supplier.name}. Suppliers with purchase order history cannot be deleted; mark them inactive instead.`,
                                          confirmLabel: 'Delete supplier',
                                          destructive: true,
                                        });
                                        if (confirmed) deleteSupplierMutation.mutate(supplier.id);
                                      }}
                                    >
                                      Delete
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pagination page={supplierPage} total={filteredSuppliers.length} onPageChange={setSupplierPage} label="suppliers" />
                </>
              )}
            </div>
          )}
        </>
      )}

      <SupplierFormDialog
        open={supplierDialogOpen}
        onOpenChange={setSupplierDialogOpen}
        supplier={editingSupplier}
        isSaving={supplierMutation.isPending}
        onSave={(data) => supplierMutation.mutate({ id: editingSupplier?.id, data })}
      />
      <PurchaseOrderFormDialog
        open={orderDialogOpen}
        onOpenChange={(open) => {
          setOrderDialogOpen(open);
          if (!open) {
            setPrefillProductId('');
            setPrefillStatus('');
          }
        }}
        order={editingOrder}
        suppliers={suppliers}
        products={products}
        initialProductId={prefillProductId}
        initialStatus={prefillStatus}
        isSaving={purchaseMutation.isPending}
        onSave={(data) => purchaseMutation.mutate({ id: editingOrder?.id, data })}
      />
    </div>
  );
}
