import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Eye,
  FileText,
  Landmark,
  Mail,
  MessageCircle,
  MoreHorizontal,
  PackageCheck,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { crmClient } from '@/api/crmClient';
import { generateQuotePdf, generateSalesOrderInvoicePdf } from '@/lib/invoices';
import { useAuth } from '@/lib/AuthContext';
import { useConfirm } from '@/lib/ConfirmContext';
import { cn } from '@/lib/utils';
import { useBusiness } from '@/lib/BusinessContext';
import { useCurrency } from '@/lib/CurrencyContext';
import { isDateOverdue, safeFormatDate, safeParseDate } from '@/lib/dateUtils';
import { openEmailWorkflow, openWhatsAppWorkflow } from '@/lib/workflowLinks';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import Pagination, { paginate } from '@/components/shared/Pagination';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import QuoteFormDialog from '@/components/sales/QuoteFormDialog';
import OrderFormDialog from '@/components/sales/OrderFormDialog';
import PaymentFormDialog from '@/components/sales/PaymentFormDialog';
import { toast } from '@/components/ui/use-toast';
import { Skeleton } from '@/components/ui/skeleton';

const TABS = ['Quotes', 'Orders', 'Payments'];
const TAB_PARAM_MAP = {
  quotes: 'Quotes',
  orders: 'Orders',
  payments: 'Payments',
};

const statusBadge = (status) =>
  cn(
    'text-[10px] capitalize',
    ['accepted', 'approved', 'confirmed', 'completed', 'delivered', 'received', 'paid'].includes(status)
      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
      : ['shipped', 'invoiced'].includes(status)
        ? 'border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-400'
        : ['pending', 'sent', 'draft', 'partial', 'unpaid'].includes(status)
          ? 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-400'
          : ['rejected', 'cancelled', 'expired'].includes(status)
            ? 'border-destructive/25 bg-destructive/10 text-destructive'
            : 'border-border bg-muted text-muted-foreground'
  );

const selectClassName =
  'rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

function TableSkeletonRows({ columns, rows = 4 }) {
  return Array.from({ length: rows }, (_, rowIndex) => (
    <tr key={rowIndex} className="border-b border-border last:border-0">
      {Array.from({ length: columns }, (_, colIndex) => (
        <td key={colIndex} className="px-4 py-3">
          <Skeleton className="h-4 w-full max-w-[120px]" />
        </td>
      ))}
    </tr>
  ));
}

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

const buildDocumentShareMessage = ({ profile, doc, type, formatMoney }) => {
  const label = type === 'quote' ? 'Quote' : 'Sales Order';
  const docNumber = doc.document_number || `${type === 'quote' ? 'QT' : 'SO'}-${String(doc.id || '').slice(0, 8).toUpperCase()}`;
  const dateLabel = type === 'quote' ? 'Valid Until' : 'Due Date';
  const dateVal = type === 'quote' ? doc.valid_until : doc.due_date;
  return [
    `Hello ${doc.customer_name || 'Customer'},`,
    '',
    `Please find your ${label.toLowerCase()} from ${profile.companyName || 'RiskFlow CRM'}:`,
    `${label}: ${docNumber}${doc.title ? ` — ${doc.title}` : ''}`,
    `Total: ${formatMoney(doc.total_amount)}`,
    dateVal ? `${dateLabel}: ${safeFormatDate(dateVal, 'MMM d, yyyy')}` : '',
    `Status: ${doc.status || 'draft'}`,
    '',
    doc.notes ? `Notes: ${doc.notes}` : 'Please reply if you have any questions.',
  ]
    .filter((line) => line !== undefined)
    .join('\n');
};

function DocumentPreviewDialog({ preview, onClose, profile, contactsMap, formatMoney, onDownloadPdf }) {
  if (!preview) return null;
  const { type, doc } = preview;
  const isQuote = type === 'quote';
  const contact = doc.contact_id ? contactsMap.get(doc.contact_id) : null;
  const taxRate = Number(doc.tax_rate ?? profile.taxRate ?? 0);
  const taxAmount = Number(doc.tax_amount ?? (Number(doc.subtotal || 0) * taxRate) / 100);
  const docNumber = doc.document_number || `${isQuote ? 'QT' : 'SO'}-${String(doc.id || '').slice(0, 8).toUpperCase()}`;
  const shareMessage = buildDocumentShareMessage({ profile, doc, type, formatMoney });
  const expired = isQuote && !['accepted', 'rejected', 'converted'].includes(doc.status) && isDateOverdue(doc.valid_until);

  return (
    <Dialog open={Boolean(preview)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span>{isQuote ? 'Quote Preview' : 'Sales Order Preview'}</span>
            <Badge variant="outline" className={statusBadge(doc.status)}>{doc.status}</Badge>
            {expired && (
              <Badge variant="outline" className="border-destructive/30 bg-destructive/10 text-[10px] text-destructive">
                Expired
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription>
            {docNumber} · Ready to download, email, or share on WhatsApp.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 rounded-xl border border-border bg-background p-5">
          <div className="flex flex-col justify-between gap-4 border-b border-border pb-4 sm:flex-row">
            <div>
              <p className="text-lg font-bold text-foreground">{profile.companyName || 'RiskFlow Workspace'}</p>
              {profile.companyEmail && <p className="text-xs text-muted-foreground">{profile.companyEmail}</p>}
              {profile.companyPhone && <p className="text-xs text-muted-foreground">{profile.companyPhone}</p>}
              {profile.companyAddress && <p className="mt-1 text-xs text-muted-foreground">{profile.companyAddress}</p>}
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {isQuote ? 'Quote' : 'Sales Order'}
              </p>
              <p className="font-mono text-base font-bold text-foreground">{docNumber}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {isQuote ? 'Issued' : 'Order Date'}: {safeFormatDate(isQuote ? doc.quote_date : doc.order_date)}
              </p>
              <p className="text-xs text-muted-foreground">
                {isQuote ? 'Valid Until' : 'Due Date'}: {safeFormatDate(isQuote ? doc.valid_until : doc.due_date)}
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {isQuote ? 'Prepared For' : 'Bill To'}
              </p>
              <p className="text-sm font-semibold text-foreground">{doc.customer_name || '-'}</p>
              {contact?.email && <p className="text-xs text-muted-foreground">{contact.email}</p>}
              {contact?.phone && <p className="text-xs text-muted-foreground">{contact.phone}</p>}
            </div>
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Summary</p>
              <p className="text-sm font-semibold text-foreground">{doc.title || (isQuote ? 'Quote' : 'Sales order')}</p>
              {isQuote ? (
                <p className="mt-1 text-xs capitalize text-muted-foreground">
                  Approval: {(doc.approval_status || 'not_required').replace(/_/g, ' ')}
                </p>
              ) : (
                <p className="mt-1 text-xs capitalize text-muted-foreground">
                  Payment: {doc.payment_status || 'unpaid'}
                  {doc.fulfillment_status && doc.fulfillment_status !== 'pending'
                    ? ` · Fulfillment: ${doc.fulfillment_status}`
                    : ''}
                </p>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Description
                  </th>
                  <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Qty
                  </th>
                  <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="px-3 py-3 text-foreground">{doc.title || (isQuote ? 'Quoted services' : 'Sales order')}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">1</td>
                  <td className="px-3 py-3 text-right font-medium tabular-nums text-foreground">
                    {formatMoney(doc.subtotal)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="ml-auto max-w-xs space-y-1.5 text-sm">
            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal</span>
              <span className="tabular-nums text-foreground">{formatMoney(doc.subtotal)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Discount</span>
              <span className="tabular-nums text-foreground">-{formatMoney(doc.discount_amount || 0)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>
                {profile.gstNumber ? 'GST' : profile.vatNumber ? 'VAT' : 'Tax'} ({taxRate}%)
              </span>
              <span className="tabular-nums text-foreground">{formatMoney(taxAmount)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-base font-bold text-foreground">
              <span>Grand Total</span>
              <span className="tabular-nums">{formatMoney(doc.total_amount)}</span>
            </div>
            {!isQuote && (
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Balance Due</span>
                <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  {formatMoney(doc.balance_due ?? doc.total_amount)}
                </span>
              </div>
            )}
          </div>

          {doc.notes && (
            <div className="border-t border-border pt-3 text-xs text-muted-foreground">
              <p className="mb-1 font-semibold text-foreground">Notes</p>
              <p className="whitespace-pre-line">{doc.notes}</p>
            </div>
          )}
        </div>

        <DialogFooter className="flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              openEmailWorkflow({
                to: contact?.email || doc.customer_email || '',
                subject: `${isQuote ? 'Quote' : 'Sales Order'} ${docNumber} from ${profile.companyName || 'RiskFlow CRM'}`,
                body: shareMessage,
              })
            }
          >
            <Mail className="mr-1.5 h-4 w-4" />
            Email
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              openWhatsAppWorkflow({
                phone: contact?.phone || doc.customer_phone || '',
                message: shareMessage,
              })
            }
          >
            <MessageCircle className="mr-1.5 h-4 w-4" />
            WhatsApp
          </Button>
          <Button type="button" onClick={onDownloadPdf}>
            <FileText className="mr-1.5 h-4 w-4" />
            Download PDF
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function SalesHub() {
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { can } = useAuth();
  const canManage = can('saleshub.manage');
  const { profile } = useBusiness();
  const { formatMoney, currencyInfo, convertAmount } = useCurrency();
  const confirm = useConfirm();

  const [activeTab, setActiveTab] = useState(() => {
    const param = (searchParams.get('tab') || '').toLowerCase().trim();
    return TAB_PARAM_MAP[param] || 'Quotes';
  });

  const [quoteDialogOpen, setQuoteDialogOpen] = useState(false);
  const [orderDialogOpen, setOrderDialogOpen] = useState(false);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [editingQuote, setEditingQuote] = useState(null);
  const [editingOrder, setEditingOrder] = useState(null);
  const [editingPayment, setEditingPayment] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);

  // Quotes search/filter/sort/pagination
  const [quoteSearch, setQuoteSearch] = useState('');
  const [quoteStatusFilter, setQuoteStatusFilter] = useState('all');
  const [quoteSortField, setQuoteSortField] = useState('quote_date');
  const [quoteSortDir, setQuoteSortDir] = useState('desc');
  const [quotePage, setQuotePage] = useState(1);

  // Orders search/filter/sort/pagination
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [orderSortField, setOrderSortField] = useState('order_date');
  const [orderSortDir, setOrderSortDir] = useState('desc');
  const [orderPage, setOrderPage] = useState(1);

  // Payments search/filter/sort/pagination
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('all');
  const [paymentSortField, setPaymentSortField] = useState('payment_date');
  const [paymentSortDir, setPaymentSortDir] = useState('desc');
  const [paymentPage, setPaymentPage] = useState(1);

  // Deep link handling: ?tab=quotes|orders|payments&new=1
  useEffect(() => {
    const tabParam = (searchParams.get('tab') || '').toLowerCase().trim();
    const mappedTab = TAB_PARAM_MAP[tabParam];
    if (mappedTab && mappedTab !== activeTab) {
      setActiveTab(mappedTab);
    }
    if (searchParams.get('new') === '1') {
      if (canManage) {
        const targetTab = mappedTab || activeTab;
        if (targetTab === 'Orders') {
          setEditingOrder(null);
          setOrderDialogOpen(true);
        } else if (targetTab === 'Payments') {
          setEditingPayment(null);
          setPaymentDialogOpen(true);
        } else {
          setEditingQuote(null);
          setQuoteDialogOpen(true);
        }
      }
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, activeTab, canManage]);

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab.toLowerCase());
    setSearchParams(next, { replace: true });
  };

  const contactsQuery = useQuery({ queryKey: ['contacts'], queryFn: () => crmClient.entities.Contact.list() });
  const quotesQuery = useQuery({ queryKey: ['quotes'], queryFn: () => crmClient.quotes.list() });
  const ordersQuery = useQuery({ queryKey: ['sales-orders'], queryFn: () => crmClient.salesOrders.list() });
  const paymentsQuery = useQuery({ queryKey: ['payments'], queryFn: () => crmClient.payments.list() });

  const contacts = useMemo(() => contactsQuery.data ?? [], [contactsQuery.data]);
  const quotes = useMemo(() => quotesQuery.data ?? [], [quotesQuery.data]);
  const orders = useMemo(() => ordersQuery.data ?? [], [ordersQuery.data]);
  const payments = useMemo(() => paymentsQuery.data ?? [], [paymentsQuery.data]);

  const contactsMap = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);

  const quotesLoading = quotesQuery.isPending;
  const ordersLoading = ordersQuery.isPending;
  const paymentsLoading = paymentsQuery.isPending;
  const summaryLoading = quotesLoading || ordersLoading || paymentsLoading;
  const hasQueryError = quotesQuery.isError || ordersQuery.isError || paymentsQuery.isError;

  const retryAllQueries = () => {
    if (quotesQuery.isError) quotesQuery.refetch();
    if (ordersQuery.isError) ordersQuery.refetch();
    if (paymentsQuery.isError) paymentsQuery.refetch();
    if (contactsQuery.isError) contactsQuery.refetch();
  };

  const orderPayments = useMemo(
    () => payments.filter((payment) => payment.reference_type !== 'sale'),
    [payments]
  );

  const confirmedOrders = useMemo(
    () => orders.filter((order) => order.status !== 'cancelled'),
    [orders]
  );

  const confirmedOrderIds = useMemo(
    () => new Set(confirmedOrders.map((order) => order.id)),
    [confirmedOrders]
  );

  // Only payments linked directly to a non-cancelled sales order should reduce order receivables.
  const orderLinkedReceived = useMemo(
    () =>
      orderPayments.reduce((sum, payment) => {
        if (payment.reference_type === 'sales_order' && confirmedOrderIds.has(payment.reference_id)) {
          return sum + Number(payment.amount || 0);
        }
        return sum;
      }, 0),
    [orderPayments, confirmedOrderIds]
  );

  const manualPaymentsTotal = useMemo(
    () =>
      orderPayments.reduce((sum, payment) => {
        if (payment.reference_type !== 'sales_order') {
          return sum + Number(payment.amount || 0);
        }
        return sum;
      }, 0),
    [orderPayments]
  );

  const quoteValue = useMemo(() => quotes.reduce((sum, item) => sum + Number(item.total_amount || 0), 0), [quotes]);
  const orderValue = useMemo(() => orders.reduce((sum, item) => sum + Number(item.total_amount || 0), 0), [orders]);
  const confirmedOrderValue = useMemo(
    () => confirmedOrders.reduce((sum, item) => sum + Number(item.total_amount || 0), 0),
    [confirmedOrders]
  );
  const receivedPayments = useMemo(
    () => orderPayments.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [orderPayments]
  );
  const outstanding = Math.max(0, confirmedOrderValue - orderLinkedReceived);
  const collectionRate = confirmedOrderValue > 0 ? Math.round((orderLinkedReceived / confirmedOrderValue) * 100) : 0;

  const quoteMutation = useMutation({
    mutationFn: ({ id, data }) => (id ? crmClient.quotes.update(id, data) : crmClient.quotes.create(data)),
    onSuccess: (_res, variables) => {
      qc.invalidateQueries({ queryKey: ['quotes'] });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      toast({
        title: variables.id ? 'Quote updated' : 'Quote created',
        description: variables.data.status ? `Status: ${variables.data.status}` : 'Quote saved successfully.',
      });
      setQuoteDialogOpen(false);
      setEditingQuote(null);
    },
    onError: (error) => toast({ title: 'Quote save failed', description: error.message, variant: 'destructive' }),
  });

  const deleteQuoteMutation = useMutation({
    mutationFn: (id) => crmClient.quotes.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['quotes'] });
      toast({ title: 'Quote deleted', description: 'The quote has been removed.' });
    },
    onError: (error) => toast({ title: 'Quote deletion failed', description: error.message, variant: 'destructive' }),
  });

  const orderMutation = useMutation({
    mutationFn: ({ id, data }) => (id ? crmClient.salesOrders.update(id, data) : crmClient.salesOrders.create(data)),
    onSuccess: (_res, variables) => {
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      toast({
        title: variables.id ? 'Order updated' : 'Order created',
        description: variables.data.fulfillment_status
          ? `Fulfillment updated to ${variables.data.fulfillment_status}.`
          : variables.data.status
            ? `Status: ${variables.data.status}`
            : 'Sales order saved successfully.',
      });
      setOrderDialogOpen(false);
      setEditingOrder(null);
    },
    onError: (error) => toast({ title: 'Order save failed', description: error.message, variant: 'destructive' }),
  });

  const deleteOrderMutation = useMutation({
    mutationFn: (id) => crmClient.salesOrders.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      qc.invalidateQueries({ queryKey: ['payments'] });
      toast({ title: 'Sales order deleted', description: 'Linked receivable tracking has been removed.' });
    },
    onError: (error) => toast({ title: 'Order deletion failed', description: error.message, variant: 'destructive' }),
  });

  const paymentMutation = useMutation({
    mutationFn: ({ id, data }) => (id ? crmClient.payments.update(id, data) : crmClient.payments.create(data)),
    onSuccess: (_res, variables) => {
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      toast({
        title: variables.id ? 'Payment updated' : 'Payment recorded',
        description: 'Order balances have been recalculated.',
      });
      setPaymentDialogOpen(false);
      setEditingPayment(null);
    },
    onError: (error) => toast({ title: 'Payment save failed', description: error.message, variant: 'destructive' }),
  });

  const deletePaymentMutation = useMutation({
    mutationFn: (id) => crmClient.payments.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      toast({ title: 'Payment deleted', description: 'Linked order balance has been recalculated.' });
    },
    onError: (error) => toast({ title: 'Payment deletion failed', description: error.message, variant: 'destructive' }),
  });

  const convertQuoteMutation = useMutation({
    mutationFn: (id) => crmClient.quotes.convertToOrder(id),
    onSuccess: (order) => {
      qc.invalidateQueries({ queryKey: ['quotes'] });
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      toast({
        title: 'Quote converted to order',
        description: order?.document_number
          ? `Created sales order ${order.document_number}.`
          : 'A new sales order has been created.',
      });
    },
    onError: (error) => toast({ title: 'Quote conversion failed', description: error.message, variant: 'destructive' }),
  });

  const openPaymentForOrder = (order) => {
    setEditingPayment({
      reference_type: 'sales_order',
      reference_id: order.id,
      customer_name: order.customer_name,
      amount: order.balance_due ?? order.total_amount,
      payment_date: safeFormatDate(new Date(), 'yyyy-MM-dd', ''),
      method: 'bank_transfer',
      status: 'received',
      notes: '',
    });
    setPaymentDialogOpen(true);
  };

  // Generic sorter helper
  const sortRows = (rows, field, dir, numericFields, dateFields) =>
    [...rows].sort((a, b) => {
      if (numericFields.includes(field)) {
        const diff = Number(a[field] || 0) - Number(b[field] || 0);
        return dir === 'asc' ? diff : -diff;
      }
      if (dateFields.includes(field)) {
        const da = safeParseDate(a[field])?.getTime() || 0;
        const db = safeParseDate(b[field])?.getTime() || 0;
        return dir === 'asc' ? da - db : db - da;
      }
      const cmp = String(a[field] ?? '').localeCompare(String(b[field] ?? ''));
      return dir === 'asc' ? cmp : -cmp;
    });

  const filteredQuotes = useMemo(() => {
    const q = quoteSearch.trim().toLowerCase();
    const list = quotes.filter((item) => {
      const matchSearch =
        !q ||
        [item.document_number, item.title, item.customer_name, item.notes]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchStatus = quoteStatusFilter === 'all' || item.status === quoteStatusFilter;
      return matchSearch && matchStatus;
    });
    return sortRows(list, quoteSortField, quoteSortDir, ['total_amount'], ['quote_date', 'valid_until']);
  }, [quotes, quoteSearch, quoteStatusFilter, quoteSortField, quoteSortDir]);

  useEffect(() => setQuotePage(1), [quoteSearch, quoteStatusFilter, quoteSortField, quoteSortDir]);
  const pagedQuotes = useMemo(() => paginate(filteredQuotes, quotePage), [filteredQuotes, quotePage]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    const list = orders.filter((item) => {
      const matchSearch =
        !q ||
        [item.document_number, item.title, item.customer_name, item.notes]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchStatus =
        orderStatusFilter === 'all' ||
        item.status === orderStatusFilter ||
        item.fulfillment_status === orderStatusFilter;
      return matchSearch && matchStatus;
    });
    return sortRows(list, orderSortField, orderSortDir, ['total_amount'], ['order_date', 'due_date']);
  }, [orders, orderSearch, orderStatusFilter, orderSortField, orderSortDir]);

  useEffect(() => setOrderPage(1), [orderSearch, orderStatusFilter, orderSortField, orderSortDir]);
  const pagedOrders = useMemo(() => paginate(filteredOrders, orderPage), [filteredOrders, orderPage]);

  const filteredPayments = useMemo(() => {
    const q = paymentSearch.trim().toLowerCase();
    const list = orderPayments.filter((item) => {
      const matchSearch =
        !q ||
        [item.document_number, item.customer_name, item.notes, item.method]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchMethod = paymentMethodFilter === 'all' || item.method === paymentMethodFilter;
      return matchSearch && matchMethod;
    });
    return sortRows(list, paymentSortField, paymentSortDir, ['amount'], ['payment_date']);
  }, [orderPayments, paymentSearch, paymentMethodFilter, paymentSortField, paymentSortDir]);

  useEffect(() => setPaymentPage(1), [paymentSearch, paymentMethodFilter, paymentSortField, paymentSortDir]);
  const pagedPayments = useMemo(() => paginate(filteredPayments, paymentPage), [filteredPayments, paymentPage]);

  const toggleSort = (currentField, setField, setDir, targetField, defaultDescFields = []) => {
    if (currentField === targetField) {
      setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setField(targetField);
      setDir(defaultDescFields.includes(targetField) ? 'desc' : 'asc');
    }
  };

  const SortIcon = ({ activeField, field, dir }) =>
    activeField === field ? (
      dir === 'asc' ? (
        <ChevronUp className="ml-0.5 inline h-3 w-3" />
      ) : (
        <ChevronDown className="ml-0.5 inline h-3 w-3" />
      )
    ) : null;

  const shareDocument = (type, doc, channel) => {
    const contact = doc.contact_id ? contactsMap.get(doc.contact_id) : null;
    const docNumber = doc.document_number || `${type === 'quote' ? 'QT' : 'SO'}-${String(doc.id || '').slice(0, 8).toUpperCase()}`;
    const body = buildDocumentShareMessage({ profile, doc, type, formatMoney });
    if (channel === 'email') {
      openEmailWorkflow({
        to: contact?.email || doc.customer_email || '',
        subject: `${type === 'quote' ? 'Quote' : 'Sales Order'} ${docNumber} from ${profile.companyName || 'RiskFlow CRM'}`,
        body,
      });
    } else {
      openWhatsAppWorkflow({
        phone: contact?.phone || doc.customer_phone || '',
        message: body,
      });
    }
  };

  return (
    <div>
      <PageHeader
        title="Sales Operations"
        subtitle={`${profile.companyName || 'Your business'} quote-to-cash workspace with approvals, invoices, and payment tracking`}
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => { setEditingQuote(null); setQuoteDialogOpen(true); }}>
                <FileText className="mr-2 h-4 w-4" />
                New Quote
              </Button>
              <Button variant="outline" onClick={() => { setEditingOrder(null); setOrderDialogOpen(true); }}>
                <Receipt className="mr-2 h-4 w-4" />
                New Order
              </Button>
              <Button onClick={() => { setEditingPayment(null); setPaymentDialogOpen(true); }}>
                <CreditCard className="mr-2 h-4 w-4" />
                Record Payment
              </Button>
            </div>
          ) : (
            <Badge variant="outline" className="border-border bg-muted text-xs text-muted-foreground">
              Read-only access
            </Badge>
          )
        }
      />

      {hasQueryError && (
        <ErrorBanner
          message="Some sales data failed to load. Try again to refresh."
          onRetry={retryAllQueries}
        />
      )}

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Quote Pipeline', value: formatMoney(quoteValue), sub: `${quotes.length} quotes created` },
          { label: 'Order Book', value: formatMoney(orderValue), sub: `${orders.length} orders recorded (${confirmedOrders.length} active)` },
          { label: 'Payments Received', value: formatMoney(receivedPayments), sub: `${orderPayments.length} payment entries` },
          {
            label: 'Outstanding',
            value: formatMoney(outstanding),
            sub: 'Active orders minus order-linked receipts',
            highlight: outstanding > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400',
          },
        ].map(({ label, value, sub, highlight }) => (
          <div key={label} className="rounded-xl border border-border bg-card p-5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
            {summaryLoading ? (
              <>
                <Skeleton className="mb-2 h-8 w-32" />
                <Skeleton className="h-3 w-40" />
              </>
            ) : (
              <>
                <p className={cn('break-words text-3xl font-bold tabular-nums', highlight || 'text-card-foreground')}>
                  {value}
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">{sub}</p>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="mb-5 flex w-fit max-w-full flex-nowrap gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1">
        {TABS.map((tab) => {
          const count = tab === 'Quotes' ? quotes.length : tab === 'Orders' ? orders.length : orderPayments.length;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => handleTabChange(tab)}
              className={cn(
                'shrink-0 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-all duration-200',
                activeTab === tab
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
            >
              {tab}
              {count > 0 && (
                <span
                  className={cn(
                    'ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                    activeTab === tab ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-primary/15 text-primary'
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* QUOTES TAB */}
      {activeTab === 'Quotes' && (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-col gap-3 border-b border-border p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-card-foreground">Quotes and Proposals</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Prepare offers, send for approval, and convert accepted quotes into sales orders
                </p>
              </div>
              {canManage && (
                <Button size="sm" onClick={() => { setEditingQuote(null); setQuoteDialogOpen(true); }}>
                  <Plus className="mr-1 h-4 w-4" />
                  New Quote
                </Button>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  aria-label="Search quotes"
                  value={quoteSearch}
                  onChange={(e) => setQuoteSearch(e.target.value)}
                  placeholder="Search quote number, title, or customer..."
                  className="pl-9 pr-8"
                />
                {quoteSearch && (
                  <button
                    type="button"
                    aria-label="Clear quote search"
                    onClick={() => setQuoteSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <select
                aria-label="Filter quotes by status"
                value={quoteStatusFilter}
                onChange={(e) => setQuoteStatusFilter(e.target.value)}
                className={selectClassName}
              >
                <option value="all">All Status</option>
                <option value="draft">Draft</option>
                <option value="sent">Sent</option>
                <option value="accepted">Accepted</option>
                <option value="expired">Expired</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px]">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  {[
                    { label: 'Quote', field: 'document_number' },
                    { label: 'Customer', field: 'customer_name' },
                    { label: 'Date', field: 'quote_date' },
                    { label: 'Valid Until', field: 'valid_until' },
                    { label: 'Status', field: 'status' },
                    { label: 'Approval', field: 'approval_status' },
                    { label: 'Amount', field: 'total_amount' },
                    { label: 'Actions', field: null },
                  ].map(({ label, field }) => (
                    <th
                      key={label}
                      onClick={
                        field
                          ? () => toggleSort(quoteSortField, setQuoteSortField, setQuoteSortDir, field, ['quote_date', 'valid_until', 'total_amount'])
                          : undefined
                      }
                      className={cn(
                        'whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground',
                        label === 'Actions' ? 'text-right' : 'text-left',
                        field && 'cursor-pointer select-none hover:text-foreground'
                      )}
                    >
                      {label}
                      {field && <SortIcon activeField={quoteSortField} field={field} dir={quoteSortDir} />}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {quotesLoading && <TableSkeletonRows columns={8} />}
                {!quotesLoading &&
                  pagedQuotes.map((quote) => {
                    const isExpired =
                      !['accepted', 'rejected', 'converted'].includes(quote.status) &&
                      isDateOverdue(quote.valid_until);
                    return (
                      <tr key={quote.id} className="border-b border-border last:border-0 transition-colors hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <p className="text-sm font-semibold text-card-foreground">{quote.document_number}</p>
                          <p className="max-w-[160px] truncate text-xs text-muted-foreground">{quote.title}</p>
                        </td>
                        <td className="px-4 py-3 text-sm text-card-foreground">{quote.customer_name || '-'}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                          {safeFormatDate(quote.quote_date)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                          <div className="flex items-center gap-1.5">
                            <span>{safeFormatDate(quote.valid_until)}</span>
                            {isExpired && (
                              <Badge
                                variant="outline"
                                className="border-destructive/30 bg-destructive/10 px-1.5 py-0 text-[9px] text-destructive"
                              >
                                Expired
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="outline" className={statusBadge(quote.status)}>
                            {quote.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="outline" className={statusBadge(quote.approval_status)}>
                            {(quote.approval_status || 'not_required').replace(/_/g, ' ')}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-sm font-semibold tabular-nums text-card-foreground">
                          {formatMoney(quote.total_amount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                aria-label={`Quote actions for ${quote.document_number || 'quote'}`}
                              >
                                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                              <DropdownMenuItem onClick={() => setPreviewDoc({ type: 'quote', doc: quote })}>
                                <Eye className="mr-2 h-3.5 w-3.5" />
                                Preview
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => generateQuotePdf({ profile, quote, currencyInfo, convertAmount })}
                              >
                                <FileText className="mr-2 h-3.5 w-3.5" />
                                Download PDF
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => shareDocument('quote', quote, 'email')}>
                                <Mail className="mr-2 h-3.5 w-3.5" />
                                Email Quote
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => shareDocument('quote', quote, 'whatsapp')}>
                                <MessageCircle className="mr-2 h-3.5 w-3.5" />
                                WhatsApp Quote
                              </DropdownMenuItem>
                              {canManage && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onClick={() => { setEditingQuote(quote); setQuoteDialogOpen(true); }}>
                                    <Pencil className="mr-2 h-3.5 w-3.5" />
                                    Edit
                                  </DropdownMenuItem>
                                  {quote.status === 'draft' && (
                                    <DropdownMenuItem
                                      disabled={quoteMutation.isPending}
                                      onClick={() =>
                                        quoteMutation.mutate({ id: quote.id, data: { status: 'sent' } })
                                      }
                                    >
                                      <Send className="mr-2 h-3.5 w-3.5" />
                                      Mark Sent
                                    </DropdownMenuItem>
                                  )}
                                  {quote.status !== 'accepted' && (
                                    <DropdownMenuItem
                                      disabled={quoteMutation.isPending}
                                      onClick={() =>
                                        quoteMutation.mutate({ id: quote.id, data: { status: 'accepted' } })
                                      }
                                    >
                                      <CheckCircle2 className="mr-2 h-3.5 w-3.5" />
                                      Mark Accepted
                                    </DropdownMenuItem>
                                  )}
                                  {quote.status !== 'accepted' && (
                                    <DropdownMenuItem
                                      disabled={
                                        convertQuoteMutation.isPending ||
                                        ['pending', 'rejected'].includes(quote.approval_status)
                                      }
                                      onClick={() => {
                                        if (convertQuoteMutation.isPending) return;
                                        convertQuoteMutation.mutate(quote.id);
                                      }}
                                    >
                                      <ArrowRightLeft className="mr-2 h-3.5 w-3.5" />
                                      {convertQuoteMutation.isPending ? 'Converting…' : 'Convert to Order'}
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    className="text-destructive focus:text-destructive"
                                    onClick={async () => {
                                      const confirmed = await confirm({
                                        title: 'Delete quote?',
                                        description: 'This will permanently remove the quote from the sales workflow.',
                                        confirmLabel: 'Delete quote',
                                        destructive: true,
                                      });
                                      if (confirmed) deleteQuoteMutation.mutate(quote.id);
                                    }}
                                  >
                                    <Trash2 className="mr-2 h-3.5 w-3.5" />
                                    Delete
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          {!quotesLoading && filteredQuotes.length === 0 && (
            <EmptyState
              icon={FileText}
              title="No quotes found"
              description={quotes.length === 0 ? 'Create your first proposal to kick off the sales pipeline.' : 'Try adjusting your search or status filter.'}
              actionLabel={quotes.length === 0 && canManage ? 'New Quote' : undefined}
              onAction={
                quotes.length === 0 && canManage
                  ? () => {
                      setEditingQuote(null);
                      setQuoteDialogOpen(true);
                    }
                  : undefined
              }
            />
          )}
          {filteredQuotes.length > 0 && (
            <Pagination page={quotePage} total={filteredQuotes.length} onPageChange={setQuotePage} label="quotes" />
          )}
        </div>
      )}

      {/* ORDERS TAB */}
      {activeTab === 'Orders' && (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-col gap-3 border-b border-border p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-card-foreground">Sales Orders</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Track confirmed business, fulfillment progress, invoice PDFs, and payment status
                </p>
              </div>
              {canManage && (
                <Button size="sm" onClick={() => { setEditingOrder(null); setOrderDialogOpen(true); }}>
                  <Plus className="mr-1 h-4 w-4" />
                  New Order
                </Button>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  aria-label="Search orders"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search order number, title, or customer..."
                  className="pl-9 pr-8"
                />
                {orderSearch && (
                  <button
                    type="button"
                    aria-label="Clear order search"
                    onClick={() => setOrderSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <select
                aria-label="Filter orders by status"
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value)}
                className={selectClassName}
              >
                <option value="all">All Status</option>
                <option value="draft">Draft</option>
                <option value="confirmed">Confirmed</option>
                <option value="shipped">Shipped</option>
                <option value="delivered">Delivered</option>
                <option value="invoiced">Invoiced</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px]">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  {[
                    { label: 'Order', field: 'document_number' },
                    { label: 'Customer', field: 'customer_name' },
                    { label: 'Date', field: 'order_date' },
                    { label: 'Due Date', field: 'due_date' },
                    { label: 'Status', field: 'status' },
                    { label: 'Payment', field: 'payment_status' },
                    { label: 'Amount', field: 'total_amount' },
                    { label: 'Actions', field: null },
                  ].map(({ label, field }) => (
                    <th
                      key={label}
                      onClick={
                        field
                          ? () => toggleSort(orderSortField, setOrderSortField, setOrderSortDir, field, ['order_date', 'due_date', 'total_amount'])
                          : undefined
                      }
                      className={cn(
                        'whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground',
                        label === 'Actions' ? 'text-right' : 'text-left',
                        field && 'cursor-pointer select-none hover:text-foreground'
                      )}
                    >
                      {label}
                      {field && <SortIcon activeField={orderSortField} field={field} dir={orderSortDir} />}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ordersLoading && <TableSkeletonRows columns={8} />}
                {!ordersLoading &&
                  pagedOrders.map((order) => (
                    <tr key={order.id} className="border-b border-border last:border-0 transition-colors hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <p className="text-sm font-semibold text-card-foreground">{order.document_number}</p>
                        <p className="max-w-[160px] truncate text-xs text-muted-foreground">{order.title}</p>
                      </td>
                      <td className="px-4 py-3 text-sm text-card-foreground">{order.customer_name || '-'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                        {safeFormatDate(order.order_date)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                        {safeFormatDate(order.due_date)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant="outline" className={statusBadge(order.status)}>
                            {order.status}
                          </Badge>
                          {order.fulfillment_status && order.fulfillment_status !== 'pending' && (
                            <Badge variant="outline" className={statusBadge(order.fulfillment_status)}>
                              {order.fulfillment_status}
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className={statusBadge(order.payment_status || 'unpaid')}>
                          {order.payment_status || 'unpaid'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-sm font-semibold tabular-nums text-card-foreground">
                        {formatMoney(order.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label={`Order actions for ${order.document_number || 'order'}`}
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuItem onClick={() => setPreviewDoc({ type: 'order', doc: order })}>
                              <Eye className="mr-2 h-3.5 w-3.5" />
                              Preview
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => generateSalesOrderInvoicePdf({ profile, order, currencyInfo, convertAmount })}
                            >
                              <FileText className="mr-2 h-3.5 w-3.5" />
                              Invoice PDF
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => shareDocument('order', order, 'email')}>
                              <Mail className="mr-2 h-3.5 w-3.5" />
                              Email Order
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => shareDocument('order', order, 'whatsapp')}>
                              <MessageCircle className="mr-2 h-3.5 w-3.5" />
                              WhatsApp Order
                            </DropdownMenuItem>
                            {canManage && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => { setEditingOrder(order); setOrderDialogOpen(true); }}>
                                  <Pencil className="mr-2 h-3.5 w-3.5" />
                                  Edit
                                </DropdownMenuItem>
                                {order.status === 'draft' && (
                                  <DropdownMenuItem
                                    disabled={orderMutation.isPending}
                                    onClick={() => orderMutation.mutate({ id: order.id, data: { status: 'confirmed' } })}
                                  >
                                    <CheckCircle2 className="mr-2 h-3.5 w-3.5" />
                                    Mark Confirmed
                                  </DropdownMenuItem>
                                )}
                                {order.status !== 'cancelled' && order.fulfillment_status !== 'shipped' && order.fulfillment_status !== 'delivered' && (
                                  <DropdownMenuItem
                                    disabled={orderMutation.isPending}
                                    onClick={() =>
                                      orderMutation.mutate({ id: order.id, data: { fulfillment_status: 'shipped' } })
                                    }
                                  >
                                    <Truck className="mr-2 h-3.5 w-3.5" />
                                    Mark Shipped
                                  </DropdownMenuItem>
                                )}
                                {order.status !== 'cancelled' && order.fulfillment_status !== 'delivered' && (
                                  <DropdownMenuItem
                                    disabled={orderMutation.isPending}
                                    onClick={() =>
                                      orderMutation.mutate({ id: order.id, data: { fulfillment_status: 'delivered' } })
                                    }
                                  >
                                    <PackageCheck className="mr-2 h-3.5 w-3.5" />
                                    Mark Delivered
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem onClick={() => openPaymentForOrder(order)}>
                                  <CreditCard className="mr-2 h-3.5 w-3.5" />
                                  Record Payment
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={async () => {
                                    const confirmed = await confirm({
                                      title: 'Delete sales order?',
                                      description: 'Deleting the order will also remove linked receivable tracking for it.',
                                      confirmLabel: 'Delete order',
                                      destructive: true,
                                    });
                                    if (confirmed) deleteOrderMutation.mutate(order.id);
                                  }}
                                >
                                  <Trash2 className="mr-2 h-3.5 w-3.5" />
                                  Delete
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {!ordersLoading && filteredOrders.length === 0 && (
            <EmptyState
              icon={Receipt}
              title="No sales orders found"
              description={orders.length === 0 ? 'Convert an accepted quote or create a sales order directly.' : 'Try adjusting your search or status filter.'}
              actionLabel={orders.length === 0 && canManage ? 'New Order' : undefined}
              onAction={
                orders.length === 0 && canManage
                  ? () => {
                      setEditingOrder(null);
                      setOrderDialogOpen(true);
                    }
                  : undefined
              }
            />
          )}
          {filteredOrders.length > 0 && (
            <Pagination page={orderPage} total={filteredOrders.length} onPageChange={setOrderPage} label="orders" />
          )}
        </div>
      )}

      {/* PAYMENTS TAB */}
      {activeTab === 'Payments' && (
        <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-col gap-3 border-b border-border p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-card-foreground">Payments and Receipts</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Match incoming payments against orders and keep receivables current
                  </p>
                </div>
                {canManage && (
                  <Button size="sm" onClick={() => { setEditingPayment(null); setPaymentDialogOpen(true); }}>
                    <Plus className="mr-1 h-4 w-4" />
                    Record Payment
                  </Button>
                )}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search payments"
                    value={paymentSearch}
                    onChange={(e) => setPaymentSearch(e.target.value)}
                    placeholder="Search receipt, customer, or note..."
                    className="pl-9 pr-8"
                  />
                  {paymentSearch && (
                    <button
                      type="button"
                      aria-label="Clear payment search"
                      onClick={() => setPaymentSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <select
                  aria-label="Filter payments by method"
                  value={paymentMethodFilter}
                  onChange={(e) => setPaymentMethodFilter(e.target.value)}
                  className={selectClassName}
                >
                  <option value="all">All Methods</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="upi">UPI</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px]">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    {[
                      { label: 'Receipt', field: 'document_number' },
                      { label: 'Customer', field: 'customer_name' },
                      { label: 'Date', field: 'payment_date' },
                      { label: 'Method', field: 'method' },
                      { label: 'Amount', field: 'amount' },
                      { label: 'Actions', field: null },
                    ].map(({ label, field }) => (
                      <th
                        key={label}
                        onClick={
                          field
                            ? () => toggleSort(paymentSortField, setPaymentSortField, setPaymentSortDir, field, ['payment_date', 'amount'])
                            : undefined
                        }
                        className={cn(
                          'whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground',
                          label === 'Actions' ? 'text-right' : 'text-left',
                          field && 'cursor-pointer select-none hover:text-foreground'
                        )}
                      >
                        {label}
                        {field && <SortIcon activeField={paymentSortField} field={field} dir={paymentSortDir} />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paymentsLoading && <TableSkeletonRows columns={6} />}
                  {!paymentsLoading &&
                    pagedPayments.map((payment) => (
                      <tr key={payment.id} className="border-b border-border last:border-0 transition-colors hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-semibold text-card-foreground">{payment.document_number}</p>
                            {payment.reference_type === 'manual' && (
                              <Badge variant="outline" className="border-border bg-muted px-1.5 py-0 text-[9px] text-muted-foreground">
                                Manual
                              </Badge>
                            )}
                          </div>
                          {payment.notes && (
                            <p className="max-w-[140px] truncate text-xs text-muted-foreground">{payment.notes}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm text-card-foreground">{payment.customer_name || 'Manual'}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                          {safeFormatDate(payment.payment_date)}
                        </td>
                        <td className="px-4 py-3 text-sm capitalize text-card-foreground">
                          {(payment.method || '').replace(/_/g, ' ')}
                        </td>
                        <td className="px-4 py-3 text-sm font-semibold tabular-nums text-card-foreground">
                          {formatMoney(payment.amount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {canManage ? (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  aria-label={`Payment actions for ${payment.document_number || 'receipt'}`}
                                >
                                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                  onClick={() => { setEditingPayment(payment); setPaymentDialogOpen(true); }}
                                >
                                  <Pencil className="mr-2 h-3.5 w-3.5" />
                                  Edit
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={async () => {
                                    const confirmed = await confirm({
                                      title: 'Delete payment?',
                                      description: 'This will recalculate the linked order balance immediately.',
                                      confirmLabel: 'Delete payment',
                                      destructive: true,
                                    });
                                    if (confirmed) deletePaymentMutation.mutate(payment.id);
                                  }}
                                >
                                  <Trash2 className="mr-2 h-3.5 w-3.5" />
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          ) : (
                            <span className="text-xs text-muted-foreground">-</span>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            {!paymentsLoading && filteredPayments.length === 0 && (
              <EmptyState
                icon={CreditCard}
                title="No payments found"
                description={orderPayments.length === 0 ? 'Record receipts against sales orders or as manual payments.' : 'Try adjusting your search or method filter.'}
                actionLabel={orderPayments.length === 0 && canManage ? 'Record Payment' : undefined}
                onAction={
                  orderPayments.length === 0 && canManage
                    ? () => {
                        setEditingPayment(null);
                        setPaymentDialogOpen(true);
                      }
                    : undefined
                }
              />
            )}
            {filteredPayments.length > 0 && (
              <Pagination
                page={paymentPage}
                total={filteredPayments.length}
                onPageChange={setPaymentPage}
                label="payments"
              />
            )}
          </div>

          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-card p-5">
              <div className="mb-4 flex items-center gap-2">
                <Wallet className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-semibold text-card-foreground">Receivables Snapshot</h3>
              </div>
              <div className="space-y-3">
                {[
                  { label: 'Active order value', value: formatMoney(confirmedOrderValue) },
                  {
                    label: 'Order-linked collected',
                    value: formatMoney(orderLinkedReceived),
                    color: 'text-emerald-600 dark:text-emerald-400',
                  },
                  {
                    label: 'Outstanding balance',
                    value: formatMoney(outstanding),
                    color:
                      outstanding > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400',
                  },
                  ...(manualPaymentsTotal > 0
                    ? [{ label: 'Unlinked manual receipts', value: formatMoney(manualPaymentsTotal), color: 'text-muted-foreground' }]
                    : []),
                ].map(({ label, value, color }) => (
                  <div key={label} className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{label}</span>
                    <span className={cn('font-semibold tabular-nums', color || 'text-card-foreground')}>{value}</span>
                  </div>
                ))}
                {confirmedOrderValue > 0 && (
                  <div className="pt-2">
                    <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                      <span>Collection rate</span>
                      <span className="tabular-nums">{collectionRate}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${Math.min(100, collectionRate)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <div className="mb-3 flex items-center gap-2">
                <Landmark className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-semibold text-card-foreground">Workflow Coverage</h3>
              </div>
              <div className="space-y-2 text-xs text-muted-foreground">
                <p>Quotes can trigger approvals before conversion.</p>
                <p>Orders support branded previews, invoice PDFs, Email, and WhatsApp sharing.</p>
                <p>Only payments linked to active sales orders reduce order receivables.</p>
                <p>Order payment status updates automatically from linked receipts.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      <DocumentPreviewDialog
        preview={previewDoc}
        onClose={() => setPreviewDoc(null)}
        profile={profile}
        contactsMap={contactsMap}
        formatMoney={formatMoney}
        onDownloadPdf={() => {
          if (!previewDoc) return;
          if (previewDoc.type === 'quote') {
            generateQuotePdf({ profile, quote: previewDoc.doc, currencyInfo, convertAmount });
          } else {
            generateSalesOrderInvoicePdf({ profile, order: previewDoc.doc, currencyInfo, convertAmount });
          }
        }}
      />

      <QuoteFormDialog
        open={quoteDialogOpen}
        onOpenChange={setQuoteDialogOpen}
        quote={editingQuote}
        contacts={contacts}
        defaultTaxRate={profile.taxRate}
        isSaving={quoteMutation.isPending}
        onSave={(data) => quoteMutation.mutate({ id: editingQuote?.id, data })}
      />
      <OrderFormDialog
        open={orderDialogOpen}
        onOpenChange={setOrderDialogOpen}
        order={editingOrder}
        contacts={contacts}
        defaultTaxRate={profile.taxRate}
        isSaving={orderMutation.isPending}
        onSave={(data) => orderMutation.mutate({ id: editingOrder?.id, data })}
      />
      <PaymentFormDialog
        open={paymentDialogOpen}
        onOpenChange={setPaymentDialogOpen}
        payment={editingPayment}
        orders={orders}
        isSaving={paymentMutation.isPending}
        onSave={(data) => paymentMutation.mutate({ id: editingPayment?.id, data })}
      />
    </div>
  );
}
