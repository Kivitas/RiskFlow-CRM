import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import PageHeader from '@/components/shared/PageHeader';
import Pagination, { paginate } from '@/components/shared/Pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Building2,
  CheckCheck,
  CheckCircle,
  Download,
  FileJson,
  LockKeyhole,
  Plus,
  RefreshCw,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import UserFormDialog from '@/components/workspace/UserFormDialog';
import WarehouseFormDialog from '@/components/workspace/WarehouseFormDialog';
import StockAdjustmentDialog from '@/components/workspace/StockAdjustmentDialog';
import { useBusiness } from '@/lib/BusinessContext';
import { useConfirm } from '@/lib/ConfirmContext';
import { useAuth } from '@/lib/AuthContext';
import { useCurrency } from '@/lib/CurrencyContext';
import { safeFormatDate } from '@/lib/dateUtils';
import { exportRowsToCsv } from '@/lib/dataPortability';
import { toast } from '@/components/ui/use-toast';
import { Skeleton } from '@/components/ui/skeleton';

const tabs = ['Team', 'Approvals', 'Warehouses', 'Activity', 'Backup'];

const statusBadge = (status) =>
  cn(
    'text-[10px] capitalize',
    status === 'approved' || status === 'active' || status === 'received'
      ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-400'
      : status === 'pending'
        ? 'bg-amber-500/10 text-amber-700 border-amber-500/20 dark:text-amber-400'
        : status === 'rejected' || status === 'inactive'
          ? 'bg-red-500/10 text-red-700 border-red-500/20 dark:text-red-400'
          : 'bg-muted text-muted-foreground border-border'
  );

const formatDateTime = (d) => safeFormatDate(d, 'dd MMM yyyy, hh:mm a');
const formatDateShort = (d) => safeFormatDate(d, 'dd MMM yyyy');

const buildBackupDryRunSummary = (snapshot) => {
  const payload = snapshot?.payload && typeof snapshot.payload === 'object' ? snapshot.payload : {};
  const keys = [
    ['Contact', 'Contacts'],
    ['Deal', 'Deals'],
    ['Product', 'Products'],
    ['Sale', 'Sales'],
    ['PurchaseOrder', 'Purchase Orders'],
    ['Expense', 'Expenses'],
    ['Supplier', 'Suppliers'],
    ['Quote', 'Quotes'],
    ['SalesOrder', 'Sales Orders'],
    ['AppUser', 'Users'],
    ['Warehouse', 'Warehouses'],
    ['ApprovalRequest', 'Approvals'],
    ['AuditLog', 'Audit Logs'],
  ];
  const counts = keys
    .map(([key, label]) => [label, Array.isArray(payload[key]) ? payload[key].length : 0])
    .filter(([, count]) => count > 0);
  const totalRecords = Object.values(payload).reduce(
    (sum, rows) => sum + (Array.isArray(rows) ? rows.length : 0),
    0
  );
  const exportedAt = snapshot?.exported_at ? formatDateTime(snapshot.exported_at) : 'Unknown date';
  const summaryLines = counts.length
    ? counts.map(([label, count]) => `${label}: ${count}`).join(' | ')
    : 'No entity records detected in payload';

  return `Exported: ${exportedAt}. Total records: ${totalRecords}. ${summaryLines}. Restoring will overwrite ALL current workspace data.`;
};

export default function Workspace() {
  const qc = useQueryClient();
  const { profile } = useBusiness();
  const { user, checkUserAuth } = useAuth();
  const { formatMoney } = useCurrency();
  const confirm = useConfirm();

  const [activeTab, setActiveTab] = useState('Team');
  const [search, setSearch] = useState('');
  const [userDialogOpen, setUserDialogOpen] = useState(false);
  const [warehouseDialogOpen, setWarehouseDialogOpen] = useState(false);
  const [adjustmentDialogOpen, setAdjustmentDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [editingWarehouse, setEditingWarehouse] = useState(null);

  // Approvals state
  const [approvalStatusFilter, setApprovalStatusFilter] = useState('all');
  const [decisionNotes, setDecisionNotes] = useState({});

  // Notifications state
  const [notifSearch, setNotifSearch] = useState('');
  const [notifPage, setNotifPage] = useState(1);

  // Audit trail state
  const [auditSearch, setAuditSearch] = useState('');
  const [auditEntityFilter, setAuditEntityFilter] = useState('all');
  const [auditActionFilter, setAuditActionFilter] = useState('all');
  const [auditPage, setAuditPage] = useState(1);

  // Backup export option (default unchecked for security)
  const [includeApiKeys, setIncludeApiKeys] = useState(false);

  const usersQuery = useQuery({ queryKey: ['app-users'], queryFn: () => crmClient.users.list() });
  const approvalsQuery = useQuery({ queryKey: ['approvals'], queryFn: () => crmClient.approvals.list() });
  const warehousesQuery = useQuery({ queryKey: ['warehouses'], queryFn: () => crmClient.warehouses.list() });
  const productsQuery = useQuery({ queryKey: ['products'], queryFn: () => crmClient.products.list() });
  const adjustmentsQuery = useQuery({ queryKey: ['stock-adjustments'], queryFn: () => crmClient.stockAdjustments.list() });
  const notificationsQuery = useQuery({ queryKey: ['notifications'], queryFn: () => crmClient.notifications.list() });
  const auditQuery = useQuery({ queryKey: ['audit'], queryFn: () => crmClient.audit.list() });

  const allQueries = [usersQuery, approvalsQuery, warehousesQuery, productsQuery, adjustmentsQuery, notificationsQuery, auditQuery];
  const hasError = allQueries.some((q) => q.isError);
  const errorMessage = allQueries.find((q) => q.isError)?.error?.message;

  const appUsers = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);
  const approvals = useMemo(() => approvalsQuery.data ?? [], [approvalsQuery.data]);
  const warehouses = useMemo(() => warehousesQuery.data ?? [], [warehousesQuery.data]);
  const products = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);
  const adjustments = useMemo(() => adjustmentsQuery.data ?? [], [adjustmentsQuery.data]);
  const notifications = useMemo(() => notificationsQuery.data ?? [], [notificationsQuery.data]);
  const auditLogs = useMemo(() => auditQuery.data ?? [], [auditQuery.data]);

  const usersLoading = usersQuery.isPending;
  const approvalsLoading = approvalsQuery.isPending;
  const warehousesLoading = warehousesQuery.isPending;
  const adjustmentsLoading = adjustmentsQuery.isPending;
  const auditLoading = auditQuery.isPending;
  const summaryLoading =
    usersQuery.isPending ||
    approvalsQuery.isPending ||
    warehousesQuery.isPending ||
    productsQuery.isPending ||
    notificationsQuery.isPending;

  const userMutation = useMutation({
    mutationFn: ({ id, data }) => (id ? crmClient.users.update(id, data) : crmClient.users.create(data)),
    onSuccess: async (_result, variables) => {
      qc.invalidateQueries({ queryKey: ['app-users'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      if (variables?.id && variables.id === user?.id) {
        await checkUserAuth();
      }
      setUserDialogOpen(false);
      setEditingUser(null);
      toast({ title: 'User saved' });
    },
    onError: (error) => toast({ title: 'User update failed', description: error.message, variant: 'destructive' }),
  });

  const deleteUserMutation = useMutation({
    mutationFn: (id) => crmClient.users.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['app-users'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      toast({ title: 'User deleted' });
    },
    onError: (error) => toast({ title: 'User deletion failed', description: error.message, variant: 'destructive' }),
  });

  const warehouseMutation = useMutation({
    mutationFn: ({ id, data }) => (id ? crmClient.warehouses.update(id, data) : crmClient.warehouses.create(data)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['warehouses'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      setWarehouseDialogOpen(false);
      setEditingWarehouse(null);
      toast({ title: 'Warehouse saved' });
    },
    onError: (error) => toast({ title: 'Warehouse update failed', description: error.message, variant: 'destructive' }),
  });

  const deleteWarehouseMutation = useMutation({
    mutationFn: (id) => crmClient.warehouses.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['warehouses'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      toast({ title: 'Warehouse deleted' });
    },
    onError: (error) => toast({ title: 'Warehouse deletion failed', description: error.message, variant: 'destructive' }),
  });

  const adjustmentMutation = useMutation({
    mutationFn: (data) => crmClient.stockAdjustments.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['stock-adjustments'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      setAdjustmentDialogOpen(false);
      toast({ title: 'Stock adjustment applied' });
    },
    onError: (error) => toast({ title: 'Stock adjustment failed', description: error.message, variant: 'destructive' }),
  });

  const approvalMutation = useMutation({
    mutationFn: ({ id, decision, note }) => crmClient.approvals.decide(id, decision, note || ''),
    onSuccess: (_res, variables) => {
      setDecisionNotes((prev) => {
        const next = { ...prev };
        delete next[variables.id];
        return next;
      });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      qc.invalidateQueries({ queryKey: ['expenses'] });
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      qc.invalidateQueries({ queryKey: ['quotes'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      toast({ title: `Request ${variables.decision}` });
    },
    onError: (error) => toast({ title: 'Approval decision failed', description: error.message, variant: 'destructive' }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id) => crmClient.notifications.markRead(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
    onError: (error) => toast({ title: 'Could not mark alert as read', description: error.message, variant: 'destructive' }),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => crmClient.notifications.markAllRead(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      toast({ title: 'All alerts marked as read' });
    },
    onError: (error) => toast({ title: 'Could not mark alerts as read', description: error.message, variant: 'destructive' }),
  });

  const filteredUsers = useMemo(
    () => appUsers.filter((u) => `${u.full_name} ${u.email} ${u.role}`.toLowerCase().includes(search.toLowerCase())),
    [appUsers, search]
  );

  const filteredApprovals = useMemo(
    () => approvals.filter((a) => approvalStatusFilter === 'all' || a.status === approvalStatusFilter),
    [approvals, approvalStatusFilter]
  );

  const filteredNotifs = useMemo(
    () => notifications.filter((n) =>
      !notifSearch || `${n.title} ${n.message}`.toLowerCase().includes(notifSearch.toLowerCase())
    ),
    [notifications, notifSearch]
  );

  const auditEntityOptions = useMemo(
    () => [...new Set(auditLogs.map((l) => l.entity_type).filter(Boolean))].sort(),
    [auditLogs]
  );
  const auditActionOptions = useMemo(
    () => [...new Set(auditLogs.map((l) => l.action).filter(Boolean))].sort(),
    [auditLogs]
  );

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditEntityFilter !== 'all' && log.entity_type !== auditEntityFilter) return false;
      if (auditActionFilter !== 'all' && log.action !== auditActionFilter) return false;
      if (!q) return true;
      return [log.actor_name, log.action, log.entity_type, log.entity_label, log.entity_id, log.details]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [auditLogs, auditSearch, auditEntityFilter, auditActionFilter]);

  useEffect(() => { setNotifPage(1); }, [notifSearch]);
  useEffect(() => { setAuditPage(1); }, [auditSearch, auditEntityFilter, auditActionFilter]);

  const pagedNotifs = paginate(filteredNotifs, notifPage, 10);
  const pagedAuditLogs = paginate(filteredAuditLogs, auditPage, 25);

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const handleExportAuditCsv = () => {
    const rows = filteredAuditLogs.map((log) => ({
      date: formatDateTime(log.created_date),
      actor: log.actor_name || '',
      action: log.action || '',
      entity_type: log.entity_type || '',
      entity_label: log.entity_label || log.entity_id || '',
      details: log.details || '',
    }));
    exportRowsToCsv(rows, `audit-log-${new Date().toISOString().slice(0, 10)}`);
    toast({ title: 'Audit CSV exported', description: `${rows.length} log entries downloaded.` });
  };

  const handleExportAuditJson = () => {
    const blob = new Blob([JSON.stringify(filteredAuditLogs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: 'Audit JSON exported', description: `${filteredAuditLogs.length} log entries downloaded.` });
  };

  const handleExport = async () => {
    try {
      const snapshot = await crmClient.backups.exportAll({ includeApiKeys });
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(profile.companyName || 'workspace').toLowerCase().replace(/\s+/g, '-')}-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast({
        title: 'Backup downloaded',
        description: includeApiKeys
          ? 'Backup includes AI API keys. Store this file securely.'
          : 'API keys were excluded from this backup for safety.',
      });
    } catch (error) {
      toast({ title: 'Backup export failed', description: error.message || 'Could not build the backup file.', variant: 'destructive' });
    }
  };

  const handleImport = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const snapshot = JSON.parse(text);
      if (!snapshot || typeof snapshot !== 'object' || !snapshot.payload || typeof snapshot.payload !== 'object') {
        throw new Error('Invalid backup format: missing payload object.');
      }
      const confirmed = await confirm({
        title: 'Restore workspace backup?',
        description: buildBackupDryRunSummary(snapshot),
        confirmLabel: 'Overwrite & Restore',
        destructive: true,
      });
      if (!confirmed) return;

      await crmClient.backups.importAll(snapshot);
      await qc.invalidateQueries();
      await checkUserAuth();
      toast({ title: 'Backup imported', description: 'Workspace data was restored successfully.' });
    } catch (error) {
      toast({ title: 'Backup import failed', description: error.message || 'Failed to import backup file.', variant: 'destructive' });
    } finally {
      event.target.value = '';
    }
  };

  const handleRetryAll = () => {
    allQueries.forEach((q) => q.refetch());
  };

  return (
    <div>
      <PageHeader
        title="Workspace Control"
        subtitle={`${profile.companyName || 'Your business'} admin console for access, approvals, stock governance, and backup management`}
      />

      {hasError && (
        <div className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3" role="alert">
          <div className="flex items-start gap-2.5 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <div>
              <p className="font-semibold">Failed to load workspace data</p>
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
          { label: 'Team Members', value: appUsers.length, sub: `${appUsers.filter((u) => u.status === 'active').length} active accounts` },
          {
            label: 'Open Approvals',
            value: pendingApprovals.length,
            sub: 'Quotes, purchases, and expenses awaiting review',
            highlight: pendingApprovals.length > 0 ? 'text-amber-600 dark:text-amber-400' : undefined,
          },
          { label: 'Warehouses', value: warehouses.length, sub: `${products.length} products across locations` },
          {
            label: 'Unread Alerts',
            value: unreadNotifs,
            sub: 'System notifications for the signed-in role',
            highlight: unreadNotifs > 0 ? 'text-blue-600 dark:text-blue-400' : undefined,
          },
        ].map(({ label, value, sub, highlight }) => (
          <div key={label} className="bg-card rounded-xl border border-border p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">{label}</p>
            {summaryLoading ? (
              <>
                <Skeleton className="h-8 w-20 mb-2" />
                <Skeleton className="h-3 w-40" />
              </>
            ) : (
              <>
                <p className={cn('text-3xl font-bold', highlight || 'text-card-foreground')}>{value}</p>
                <p className="text-xs text-muted-foreground mt-1.5">{sub}</p>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="flex gap-1 bg-card border border-border rounded-xl p-1 mb-5 w-fit flex-wrap" role="tablist" aria-label="Workspace sections">
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            onClick={() => setActiveTab(tab)}
            className={cn(
              'px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 relative',
              activeTab === tab ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
            )}
          >
            {tab}
            {tab === 'Approvals' && pendingApprovals.length > 0 && (
              <span className="ml-1.5 bg-amber-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full">
                {pendingApprovals.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* TEAM */}
      {activeTab === 'Team' && (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="p-5 border-b border-border flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-card-foreground">Users and Roles</h3>
              <p className="text-xs text-muted-foreground mt-0.5">Separate logins, permissions, and status control for each team member</p>
            </div>
            <div className="flex gap-2">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search team..."
                aria-label="Search team members"
                className="w-full sm:w-56"
              />
              <Button onClick={() => { setEditingUser(null); setUserDialogOpen(true); }}>
                <Plus className="w-4 h-4 mr-2" />Add User
              </Button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  {['User', 'Role', 'Status', 'Access', 'Actions'].map((h) => (
                    <th key={h} className={cn('text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3', h === 'Actions' ? 'text-right' : 'text-left')}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((teamUser) => (
                  <tr key={teamUser.id} className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                          <span className="text-xs font-bold text-primary">{(teamUser.full_name || '?')[0]?.toUpperCase()}</span>
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-card-foreground">
                            {teamUser.full_name}
                            {teamUser.id === user?.id && <span className="ml-1.5 text-[10px] font-medium text-primary">(You)</span>}
                          </p>
                          <p className="text-xs text-muted-foreground">{teamUser.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm capitalize text-card-foreground">{teamUser.role}</td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className={statusBadge(teamUser.status)}>{teamUser.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {teamUser.role === 'admin' ? 'Full access' : `${teamUser.role} module policy`}
                      <span className="block mt-1">{teamUser.ai_enabled !== false ? 'AI enabled' : 'AI disabled'}</span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <Button variant="outline" size="sm" onClick={() => { setEditingUser(teamUser); setUserDialogOpen(true); }}>
                        Edit
                      </Button>
                      {teamUser.id !== user?.id && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive"
                          onClick={async () => {
                            const confirmed = await confirm({
                              title: 'Delete user?',
                              description: `Remove ${teamUser.full_name} from the workspace. This action cannot be undone.`,
                              confirmLabel: 'Delete user',
                              destructive: true,
                            });
                            if (confirmed) deleteUserMutation.mutate(teamUser.id);
                          }}
                        >
                          Delete
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {usersLoading && Array.from({ length: 4 }, (_, rowIndex) => (
                  <tr key={`skeleton-${rowIndex}`} className="border-b border-border last:border-0">
                    {Array.from({ length: 5 }, (_, colIndex) => (
                      <td key={colIndex} className="px-4 py-3"><Skeleton className="h-4 w-full max-w-[120px]" /></td>
                    ))}
                  </tr>
                ))}
                {!usersLoading && filteredUsers.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-8 text-sm text-muted-foreground text-center">No users found.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* APPROVALS */}
      {activeTab === 'Approvals' && (
        <div className="grid lg:grid-cols-[1.35fr_0.65fr] gap-4">
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <div className="p-5 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-card-foreground">Approval Queue</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Threshold-based approvals for quotes, purchases, and expenses</p>
              </div>
              <div className="inline-flex items-center rounded-lg border border-border bg-background p-1" role="group" aria-label="Filter approvals by status">
                {['all', 'pending', 'approved', 'rejected'].map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setApprovalStatusFilter(status)}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors',
                      approvalStatusFilter === status
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
                    )}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>
            <div className="divide-y divide-border">
              {approvalsLoading && (
                <div className="space-y-3 p-4" aria-busy="true">
                  <Skeleton className="h-20 w-full" />
                  <Skeleton className="h-20 w-full" />
                </div>
              )}
              {!approvalsLoading && filteredApprovals.length === 0 && (
                <div className="p-6 text-sm text-muted-foreground text-center">
                  {approvals.length === 0 ? 'No approval requests yet.' : `No ${approvalStatusFilter} approvals found.`}
                </div>
              )}
              {filteredApprovals.map((approval) => (
                <div key={approval.id} className="p-4 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-card-foreground">{approval.title}</p>
                        <Badge variant="outline" className={statusBadge(approval.status)}>{approval.status}</Badge>
                        <Badge variant="outline" className="text-[10px]">{approval.entity_type}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Amount: <span className="font-semibold text-foreground">{formatMoney(approval.amount)}</span> |{' '}
                        Threshold: <span className="font-semibold">{formatMoney(approval.threshold)}</span>
                        {approval.requested_role ? ` | Role: ${approval.requested_role}` : ''}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Requested: {formatDateTime(approval.created_date)}
                        {approval.entity_id ? ` | Ref: ${String(approval.entity_id).slice(0, 8)}` : ''}
                      </p>
                      {approval.status !== 'pending' && approval.decided_by_name && (
                        <p className="text-xs text-muted-foreground">
                          {approval.status === 'approved' ? 'Approved by' : 'Rejected by'}{' '}
                          <span className="font-medium text-card-foreground">{approval.decided_by_name}</span>
                          {approval.decision_note ? ` — "${approval.decision_note}"` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                  {approval.status === 'pending' && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                      <Input
                        value={decisionNotes[approval.id] || ''}
                        onChange={(e) => setDecisionNotes((prev) => ({ ...prev, [approval.id]: e.target.value }))}
                        placeholder="Optional decision note..."
                        aria-label={`Decision note for ${approval.title}`}
                        className="h-9 text-xs flex-1"
                      />
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Button
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white"
                          disabled={approvalMutation.isPending}
                          onClick={() => approvalMutation.mutate({
                            id: approval.id,
                            decision: 'approved',
                            note: decisionNotes[approval.id] || '',
                          })}
                        >
                          <CheckCircle className="w-3.5 h-3.5 mr-1" />Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-destructive text-destructive hover:bg-destructive/10"
                          disabled={approvalMutation.isPending}
                          onClick={() => approvalMutation.mutate({
                            id: approval.id,
                            decision: 'rejected',
                            note: decisionNotes[approval.id] || '',
                          })}
                        >
                          <XCircle className="w-3.5 h-3.5 mr-1" />Reject
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="bg-card rounded-xl border border-border overflow-hidden">
              <div className="p-4 border-b border-border space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-primary" />
                    <h3 className="text-sm font-semibold text-card-foreground">Role Alerts</h3>
                    {unreadNotifs > 0 && (
                      <Badge variant="outline" className="text-[10px] bg-primary/10 text-primary border-primary/20">
                        {unreadNotifs} unread
                      </Badge>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs px-2"
                    disabled={unreadNotifs === 0 || markAllReadMutation.isPending}
                    onClick={() => markAllReadMutation.mutate()}
                  >
                    <CheckCheck className="w-3.5 h-3.5 mr-1" />Mark all read
                  </Button>
                </div>
                <Input
                  value={notifSearch}
                  onChange={(e) => setNotifSearch(e.target.value)}
                  placeholder="Filter alerts..."
                  aria-label="Filter role alerts"
                  className="h-8 text-xs"
                />
              </div>
              <div className="p-3 space-y-2 max-h-[420px] overflow-y-auto">
                {pagedNotifs.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className={cn(
                      'w-full text-left rounded-xl border border-border p-3 transition-colors',
                      !n.read ? 'border-primary/30 bg-primary/5 hover:bg-primary/10' : 'hover:bg-muted/30'
                    )}
                    onClick={() => !n.read && markReadMutation.mutate(n.id)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className={cn('text-sm font-semibold text-card-foreground', !n.read && 'text-primary')}>{n.title}</p>
                      {!n.read && <span className="w-2 h-2 rounded-full bg-primary flex-shrink-0 mt-1.5" />}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">{n.message}</p>
                    <p className="text-[10px] text-muted-foreground mt-1">{formatDateTime(n.created_date)}</p>
                  </button>
                ))}
                {filteredNotifs.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-6">No notifications.</p>
                )}
              </div>
              {filteredNotifs.length > 0 && (
                <Pagination page={notifPage} total={filteredNotifs.length} pageSize={10} onPageChange={setNotifPage} label="alerts" />
              )}
            </div>
            <div className="bg-card rounded-xl border border-border p-5">
              <div className="flex items-center gap-2 mb-3">
                <LockKeyhole className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-semibold text-card-foreground">Policy Snapshot</h3>
              </div>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>Quote approvals above <span className="font-medium text-foreground">{formatMoney(profile.quoteApprovalThreshold)}</span></p>
                <p>Purchase approvals above <span className="font-medium text-foreground">{formatMoney(profile.purchaseApprovalThreshold)}</span></p>
                <p>Expense approvals above <span className="font-medium text-foreground">{formatMoney(profile.expenseApprovalThreshold)}</span></p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WAREHOUSES */}
      {activeTab === 'Warehouses' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setEditingWarehouse(null); setWarehouseDialogOpen(true); }}>
              <Building2 className="w-4 h-4 mr-2" />Add Warehouse
            </Button>
            <Button onClick={() => setAdjustmentDialogOpen(true)}>
              <Plus className="w-4 h-4 mr-2" />Stock Adjustment
            </Button>
          </div>
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="bg-card rounded-xl border border-border overflow-hidden">
              <div className="p-5 border-b border-border">
                <h3 className="text-sm font-semibold text-card-foreground">Warehouse Directory</h3>
              </div>
              <div className="divide-y divide-border">
                {warehousesLoading && (
                  <div className="space-y-3 p-4" aria-busy="true">
                    <Skeleton className="h-14 w-full" />
                    <Skeleton className="h-14 w-full" />
                  </div>
                )}
                {!warehousesLoading && warehouses.length === 0 && (
                  <div className="p-6 text-sm text-muted-foreground text-center">No warehouses added yet.</div>
                )}
                {warehouses.map((wh) => (
                  <div key={wh.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-card-foreground">{wh.name}</p>
                      <p className="text-xs text-muted-foreground">{wh.code} | {wh.location || 'No location set'}</p>
                      {wh.manager_name && <p className="text-xs text-muted-foreground">Manager: {wh.manager_name}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={statusBadge(wh.status)}>{wh.status}</Badge>
                      <Button variant="outline" size="sm" onClick={() => { setEditingWarehouse(wh); setWarehouseDialogOpen(true); }}>Edit</Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={async () => {
                          const confirmed = await confirm({
                            title: 'Delete warehouse?',
                            description: `Delete ${wh.name}. Make sure no products remain assigned to it first.`,
                            confirmLabel: 'Delete warehouse',
                            destructive: true,
                          });
                          if (confirmed) deleteWarehouseMutation.mutate(wh.id);
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-card rounded-xl border border-border overflow-hidden">
              <div className="p-5 border-b border-border">
                <h3 className="text-sm font-semibold text-card-foreground">Recent Stock Adjustments</h3>
              </div>
              <div className="divide-y divide-border">
                {adjustmentsLoading && (
                  <div className="space-y-3 p-4" aria-busy="true">
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                )}
                {!adjustmentsLoading && adjustments.length === 0 && (
                  <div className="p-6 text-sm text-muted-foreground text-center">No stock adjustments yet.</div>
                )}
                {adjustments.slice(0, 15).map((adj) => (
                  <div key={adj.id} className="p-4 flex items-center gap-3">
                    <div className={cn(
                      'w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold',
                      adj.quantity > 0
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                        : 'bg-red-500/10 text-red-700 dark:text-red-400'
                    )}>
                      {adj.quantity > 0 ? '+' : ''}{adj.quantity}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-card-foreground">{adj.product_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {(adj.reason || '').replace(/_/g, ' ')} | {formatDateShort(adj.adjustment_date)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ACTIVITY / AUDIT TRAIL */}
      {activeTab === 'Activity' && (
        <div className="grid lg:grid-cols-[1.3fr_0.7fr] gap-4">
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <div className="p-5 border-b border-border space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-card-foreground">Audit Trail</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Complete searchable record of who changed what and when</p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={handleExportAuditCsv} disabled={filteredAuditLogs.length === 0}>
                    <Download className="w-3.5 h-3.5 mr-1.5" />CSV
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleExportAuditJson} disabled={filteredAuditLogs.length === 0}>
                    <FileJson className="w-3.5 h-3.5 mr-1.5" />JSON
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search actor, label, details..."
                  aria-label="Search audit trail"
                  className="flex-1 min-w-[180px]"
                />
                <Select value={auditEntityFilter} onValueChange={setAuditEntityFilter}>
                  <SelectTrigger className="w-40" aria-label="Filter audit entity type">
                    <SelectValue placeholder="Entity type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Entities</SelectItem>
                    {auditEntityOptions.map((entity) => (
                      <SelectItem key={entity} value={entity}>{entity}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={auditActionFilter} onValueChange={setAuditActionFilter}>
                  <SelectTrigger className="w-36" aria-label="Filter audit action">
                    <SelectValue placeholder="Action" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Actions</SelectItem>
                    {auditActionOptions.map((action) => (
                      <SelectItem key={action} value={action} className="capitalize">
                        {action.replace(/_/g, ' ')}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="divide-y divide-border">
              {auditLoading && (
                <div className="space-y-3 p-4" aria-busy="true">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              )}
              {!auditLoading && filteredAuditLogs.length === 0 && (
                <div className="p-6 text-sm text-muted-foreground text-center">
                  {auditLogs.length === 0 ? 'No activity yet.' : 'No audit entries match your current filters.'}
                </div>
              )}
              {pagedAuditLogs.map((log) => (
                <div key={log.id} className="p-4 flex items-start gap-3">
                  <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center flex-shrink-0 mt-0.5">
                    <span className="text-[10px] font-bold text-muted-foreground">{(log.actor_name || '?')[0]?.toUpperCase()}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-card-foreground">
                      {log.actor_name} <span className="font-normal text-muted-foreground">{String(log.action || '').replace(/_/g, ' ')}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {log.entity_type} | {log.entity_label || log.entity_id} | {formatDateTime(log.created_date)}
                    </p>
                    {log.details && <p className="text-xs text-muted-foreground mt-0.5 italic break-words">{log.details}</p>}
                  </div>
                </div>
              ))}
            </div>
            {filteredAuditLogs.length > 0 && (
              <Pagination page={auditPage} total={filteredAuditLogs.length} pageSize={25} onPageChange={setAuditPage} label="events" />
            )}
          </div>
          <div className="space-y-4">
            <div className="bg-card rounded-xl border border-border p-5">
              <div className="flex items-center gap-2 mb-3">
                <ShieldCheck className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-semibold text-card-foreground">Security Signals</h3>
              </div>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>{appUsers.filter((u) => u.status === 'inactive').length} inactive users on record</p>
                <p>{notifications.filter((n) => n.type === 'warning' && !n.read).length} unread warning alerts</p>
                <p>{pendingApprovals.length} pending approvals can block workflow</p>
                <p>{auditLogs.filter((l) => l.action === 'login').length} login events recorded</p>
              </div>
            </div>
            <div className="bg-card rounded-xl border border-border p-5">
              <div className="flex items-center gap-2 mb-3">
                <AlertTriangle className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-semibold text-card-foreground">Operational Notes</h3>
              </div>
              <div className="space-y-2 text-xs text-muted-foreground">
                <p>Every create/update/delete action writes to the audit log.</p>
                <p>Approvals are triggered automatically from the thresholds in Settings.</p>
                <p>Stock adjustments write separate governance records outside sales and purchases.</p>
                <p>Notifications are role-filtered. Admins see all, users see their own.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* BACKUP */}
      {activeTab === 'Backup' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="bg-card rounded-xl border border-border p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Download className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-semibold text-card-foreground">Export Workspace Backup</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              Download all records, settings, users, approvals, and activity history as one JSON backup file.
            </p>
            <label className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 p-3 cursor-pointer">
              <Checkbox
                checked={includeApiKeys}
                onCheckedChange={(checked) => setIncludeApiKeys(checked === true)}
                aria-label="Include API keys in backup"
                className="mt-0.5"
              />
              <span className="text-xs text-muted-foreground">
                <span className="block font-medium text-card-foreground">Include AI API keys in backup</span>
                Leave unchecked for safer sharing or archival. When enabled, OpenAI/Anthropic/Gemini keys are included in plaintext JSON.
              </span>
            </label>
            <Button onClick={handleExport}><Download className="w-4 h-4 mr-2" />Download Backup</Button>
          </div>
          <div className="bg-card rounded-xl border border-border p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Upload className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-semibold text-card-foreground">Import Workspace Backup</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              Restore a previously exported backup file into this workspace. You will see a dry-run record count summary before confirming. <strong className="text-destructive">This will overwrite all current data.</strong>
            </p>
            <label className="inline-flex cursor-pointer">
              <input type="file" accept="application/json" className="hidden" onChange={handleImport} />
              <span className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 transition-colors">
                <Upload className="w-4 h-4" />Choose Backup File
              </span>
            </label>
          </div>
        </div>
      )}

      <UserFormDialog
        open={userDialogOpen}
        onOpenChange={setUserDialogOpen}
        user={editingUser}
        isSaving={userMutation.isPending}
        onSave={(data) => userMutation.mutate({ id: editingUser?.id, data })}
      />
      <WarehouseFormDialog
        open={warehouseDialogOpen}
        onOpenChange={setWarehouseDialogOpen}
        warehouse={editingWarehouse}
        isSaving={warehouseMutation.isPending}
        onSave={(data) => warehouseMutation.mutate({ id: editingWarehouse?.id, data })}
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
