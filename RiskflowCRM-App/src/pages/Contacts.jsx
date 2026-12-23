import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus, Search, MoreHorizontal, Pencil, Trash2, Mail, Phone, Users,
  ArrowUp, ArrowDown, ArrowUpDown, Download, AlertCircle, RotateCw, X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/use-toast';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import Pagination, { paginate } from '@/components/shared/Pagination';
import ContactFormDialog from '@/components/contacts/ContactFormDialog';
import { cn } from '@/lib/utils';
import { safeFormatDate } from '@/lib/dateUtils';
import { exportRowsToCsv } from '@/lib/dataPortability';
import { useConfirm } from '@/lib/ConfirmContext';
import { useCurrency } from '@/lib/CurrencyContext';

const STATUS_OPTIONS = ['all', 'lead', 'prospect', 'customer', 'churned'];

const SOURCE_OPTIONS = [
  { value: 'all', label: 'All Sources' },
  { value: 'website', label: 'Website' },
  { value: 'referral', label: 'Referral' },
  { value: 'cold_call', label: 'Cold Call' },
  { value: 'social_media', label: 'Social Media' },
  { value: 'event', label: 'Event' },
  { value: 'other', label: 'Other' },
];

const statusColors = {
  lead: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25',
  prospect: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
  customer: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  churned: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/25',
};

const thClass = 'text-left text-[11px] font-semibold text-muted-foreground uppercase tracking-wider px-2.5 py-2.5 2xl:px-4 whitespace-nowrap';

function SortHeader({ label, sortKey, sort, onSort }) {
  const active = sort.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th className={thClass} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded"
      >
        {label}
        <Icon className="w-3 h-3" aria-hidden="true" />
      </button>
    </th>
  );
}

function getInitials(contact) {
  const first = contact.first_name?.trim()?.[0] || '';
  const last = contact.last_name?.trim()?.[0] || '';
  const combined = `${first}${last}`.toUpperCase();
  if (combined) return combined;
  if (contact.email?.trim()?.[0]) return contact.email.trim()[0].toUpperCase();
  return '?';
}

export default function Contacts() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sort, setSort] = useState({ key: 'created', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editContact, setEditContact] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState('prospect');
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { formatMoney } = useCurrency();
  const confirm = useConfirm();

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditContact(null);
      setDialogOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data: contacts = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['contacts'],
    queryFn: () => crmClient.entities.Contact.list('-created_date'),
  });

  useEffect(() => {
    const validIds = new Set(contacts.map((c) => c.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [contacts]);

  const createMutation = useMutation({
    mutationFn: (data) => crmClient.entities.Contact.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contacts'] });
      setDialogOpen(false);
      setEditContact(null);
      toast({ title: 'Contact created', description: 'The new contact has been added to your CRM.' });
    },
    onError: (e) => toast({ title: 'Contact save failed', description: e.message, variant: 'destructive' }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => crmClient.entities.Contact.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contacts'] });
      setDialogOpen(false);
      setEditContact(null);
      toast({ title: 'Contact updated', description: 'Changes have been saved.' });
    },
    onError: (e) => toast({ title: 'Contact save failed', description: e.message, variant: 'destructive' }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => crmClient.contacts.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['deals'] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      toast({ title: 'Contact deleted' });
    },
    onError: (e) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const bulkStatusMutation = useMutation({
    mutationFn: async ({ ids, status }) => {
      await Promise.all(
        ids.map((id) => crmClient.entities.Contact.update(id, { status }))
      );
      return ids.length;
    },
    onSuccess: (count, { status }) => {
      qc.invalidateQueries({ queryKey: ['contacts'] });
      setSelectedIds([]);
      toast({ title: 'Status updated', description: `Updated ${count} ${count === 1 ? 'contact' : 'contacts'} to ${status}.` });
    },
    onError: (e) => toast({ title: 'Bulk update failed', description: e.message, variant: 'destructive' }),
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids) => {
      await Promise.all(ids.map((id) => crmClient.contacts.delete(id)));
      return ids.length;
    },
    onSuccess: (count) => {
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['deals'] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      setSelectedIds([]);
      toast({ title: 'Contacts deleted', description: `Removed ${count} ${count === 1 ? 'contact' : 'contacts'}.` });
    },
    onError: (e) => toast({ title: 'Bulk delete failed', description: e.message, variant: 'destructive' }),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = contacts.filter((c) => {
      const matchesSearch =
        !q ||
        [c.first_name, c.last_name, c.email, c.company, c.job_title]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
      const matchesSource = sourceFilter === 'all' || c.source === sourceFilter;
      return matchesSearch && matchesStatus && matchesSource;
    });
    const mult = sort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sort.key) {
        case 'name':
          return mult * `${a.last_name || ''} ${a.first_name || ''}`.localeCompare(`${b.last_name || ''} ${b.first_name || ''}`);
        case 'company':
          return mult * String(a.company || '').localeCompare(String(b.company || ''));
        case 'status':
          return mult * String(a.status || '').localeCompare(String(b.status || ''));
        case 'source':
          return mult * String(a.source || '').localeCompare(String(b.source || ''));
        case 'lifetime_value':
          return mult * ((Number(a.lifetime_value) || 0) - (Number(b.lifetime_value) || 0));
        case 'created':
        default:
          return mult * String(a.created_date || '').localeCompare(String(b.created_date || ''));
      }
    });
  }, [contacts, search, statusFilter, sourceFilter, sort]);

  const pageRows = paginate(filtered, page);
  const pageIds = pageRows.map((c) => c.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
  const somePageSelected = pageIds.some((id) => selectedIds.includes(id));
  const hasFilters = Boolean(search.trim()) || statusFilter !== 'all' || sourceFilter !== 'all';

  const handleSearch = (value) => { setSearch(value); setPage(1); };
  const handleStatus = (value) => { setStatusFilter(value); setPage(1); };
  const handleSource = (value) => { setSourceFilter(value); setPage(1); };
  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setSourceFilter('all');
    setPage(1);
  };

  const handleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: ['name', 'company', 'status', 'source'].includes(key) ? 'asc' : 'desc' }
    );
    setPage(1);
  };

  const toggleSelectAllPage = (checked) => {
    if (checked) {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    } else {
      const pageSet = new Set(pageIds);
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    }
  };

  const toggleSelectOne = (id, checked) => {
    setSelectedIds((prev) => {
      if (checked) return prev.includes(id) ? prev : [...prev, id];
      return prev.filter((item) => item !== id);
    });
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const confirmed = await confirm({
      title: `Delete ${selectedIds.length} ${selectedIds.length === 1 ? 'contact' : 'contacts'}?`,
      description: 'This removes the selected contacts and clears linked deals and activity records.',
      confirmLabel: 'Delete selected',
      destructive: true,
    });
    if (confirmed) {
      bulkDeleteMutation.mutate(selectedIds);
    }
  };

  const handleExportCsv = () => {
    if (filtered.length === 0) return;
    const rows = filtered.map((c) => ({
      first_name: c.first_name || '',
      last_name: c.last_name || '',
      email: c.email || '',
      phone: c.phone || '',
      company: c.company || '',
      job_title: c.job_title || '',
      status: c.status || '',
      source: c.source || '',
      lifetime_value: Number(c.lifetime_value) || 0,
      created_date: c.created_date || '',
      notes: c.notes || '',
    }));
    exportRowsToCsv(rows, `contacts-export-${new Date().toISOString().slice(0, 10)}`);
    toast({ title: 'CSV exported', description: `Exported ${filtered.length} ${filtered.length === 1 ? 'contact' : 'contacts'}.` });
  };

  const handleOpenCreate = () => {
    setEditContact(null);
    setDialogOpen(true);
  };

  const handleSave = (data) => {
    if (editContact) updateMutation.mutate({ id: editContact.id, data });
    else createMutation.mutate(data);
  };

  const counts = { all: contacts.length, lead: 0, prospect: 0, customer: 0, churned: 0 };
  contacts.forEach((c) => { if (counts[c.status] !== undefined) counts[c.status]++; });

  return (
    <div>
      <PageHeader
        title="Contacts"
        subtitle={`${contacts.length} ${contacts.length === 1 ? 'contact' : 'contacts'} in your CRM`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={handleExportCsv} disabled={filtered.length === 0}>
              <Download className="w-4 h-4 mr-2" />Export CSV
            </Button>
            <Button type="button" onClick={handleOpenCreate}>
              <Plus className="w-4 h-4 mr-2" />Add Contact
            </Button>
          </div>
        }
      />

      {/* Status tabs */}
      <div
        role="tablist"
        aria-label="Filter contacts by status"
        className="flex items-center gap-1 mb-4 border-b border-border overflow-x-auto overflow-y-hidden"
      >
        {STATUS_OPTIONS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={statusFilter === s}
            onClick={() => handleStatus(s)}
            className={cn(
              'px-4 py-2.5 text-sm font-medium capitalize border-b-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring rounded-t',
              statusFilter === s
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            {s} <span className="ml-1 text-xs text-muted-foreground">({counts[s] || 0})</span>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search contacts"
            placeholder="Search by name, email, company..."
            value={search}
            onChange={(e) => handleSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={sourceFilter} onValueChange={handleSource}>
          <SelectTrigger className="w-full sm:w-[175px]" aria-label="Filter by source">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SOURCE_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button type="button" variant="ghost" onClick={clearFilters} className="whitespace-nowrap">
            <X className="w-4 h-4 mr-1.5" />Clear Filters
          </Button>
        )}
      </div>

      {/* Bulk action bar */}
      {selectedIds.length > 0 && (
        <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <span>{selectedIds.length} selected</span>
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setSelectedIds([])}>
              Clear
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={bulkStatus} onValueChange={setBulkStatus}>
              <SelectTrigger className="h-8 w-[140px] text-xs bg-card" aria-label="Bulk status value">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="lead">Lead</SelectItem>
                <SelectItem value="prospect">Prospect</SelectItem>
                <SelectItem value="customer">Customer</SelectItem>
                <SelectItem value="churned">Churned</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              disabled={bulkStatusMutation.isPending}
              onClick={() => bulkStatusMutation.mutate({ ids: selectedIds, status: bulkStatus })}
            >
              Update Status
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="h-8 text-xs"
              disabled={bulkDeleteMutation.isPending}
              onClick={handleBulkDelete}
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" />Delete Selected
            </Button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="bg-card rounded-xl border border-border overflow-hidden" aria-busy="true" aria-label="Loading contacts">
          <div className="overflow-x-auto">
            <div className="min-w-[800px] p-4 space-y-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4">
                  <Skeleton className="h-4 w-4 rounded" />
                  <Skeleton className="h-9 w-9 rounded-xl" />
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-5 w-20" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-20" />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : isError ? (
        <div className="bg-card rounded-xl border border-destructive/30 p-8 text-center">
          <AlertCircle className="w-8 h-8 text-destructive mx-auto mb-3" />
          <h3 className="text-base font-semibold text-foreground mb-1">Could not load contacts</h3>
          <p className="text-sm text-muted-foreground mb-4">{error?.message || 'Something went wrong while fetching contacts.'}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            <RotateCw className="w-4 h-4 mr-1.5" />Retry
          </Button>
        </div>
      ) : contacts.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No contacts yet"
          description="Start building your CRM by adding your first contact."
          actionLabel="Add Contact"
          onAction={handleOpenCreate}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No contacts match your filters"
          description="Try adjusting your search query, status tab, or source filter."
          actionLabel="Clear Filters"
          onAction={clearFilters}
        />
      ) : (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="w-9 px-2.5 py-2.5 2xl:w-10 2xl:px-4">
                    <Checkbox
                      aria-label="Select all contacts on this page"
                      checked={allPageSelected ? true : somePageSelected ? 'indeterminate' : false}
                      onCheckedChange={(checked) => toggleSelectAllPage(Boolean(checked))}
                    />
                  </th>
                  <SortHeader label="Name" sortKey="name" sort={sort} onSort={handleSort} />
                  <SortHeader label="Company" sortKey="company" sort={sort} onSort={handleSort} />
                  <SortHeader label="Status" sortKey="status" sort={sort} onSort={handleSort} />
                  <SortHeader label="Source" sortKey="source" sort={sort} onSort={handleSort} />
                  <SortHeader label="Lifetime Value" sortKey="lifetime_value" sort={sort} onSort={handleSort} />
                  <SortHeader label="Added" sortKey="created" sort={sort} onSort={handleSort} />
                  <th className="w-16 text-right text-[11px] font-semibold text-muted-foreground uppercase tracking-wider px-2.5 py-2.5 2xl:px-4 whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((contact) => {
                  const name = `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || contact.email || 'Contact';
                  const isSelected = selectedIds.includes(contact.id);
                  return (
                    <tr
                      key={contact.id}
                      className={cn(
                        'border-b border-border last:border-0 hover:bg-muted/20 transition-colors cursor-pointer',
                        isSelected && 'bg-primary/5'
                      )}
                      onClick={() => navigate(`/contacts/${contact.id}`)}
                    >
                      <td className="px-2.5 py-2.5 2xl:px-4" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          aria-label={`Select ${name}`}
                          checked={isSelected}
                          onCheckedChange={(checked) => toggleSelectOne(contact.id, Boolean(checked))}
                        />
                      </td>
                      <td className="px-2.5 py-2.5 2xl:px-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                            <span className="text-xs font-bold text-primary">{getInitials(contact)}</span>
                          </div>
                          <div className="min-w-0 max-w-[160px] 2xl:max-w-[200px]">
                            <Link
                              to={`/contacts/${contact.id}`}
                              onClick={(e) => e.stopPropagation()}
                              title={name}
                              className="block truncate text-sm font-semibold text-card-foreground rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {name}
                            </Link>
                            <p className="truncate text-xs text-muted-foreground" title={contact.email || undefined}>{contact.email || '—'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 2xl:px-4">
                        <p className="truncate max-w-[140px] 2xl:max-w-[180px] text-sm text-card-foreground" title={contact.company || undefined}>{contact.company || '—'}</p>
                        {contact.job_title && (
                          <p className="truncate max-w-[140px] 2xl:max-w-[180px] text-xs text-muted-foreground" title={contact.job_title}>{contact.job_title}</p>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 2xl:px-4 whitespace-nowrap">
                        <Badge variant="outline" className={cn('text-xs capitalize', statusColors[contact.status])}>
                          {contact.status || 'unknown'}
                        </Badge>
                      </td>
                      <td className="px-2.5 py-2.5 2xl:px-4 whitespace-nowrap">
                        <span className="text-sm text-muted-foreground capitalize">
                          {contact.source ? contact.source.replace(/_/g, ' ') : '—'}
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5 2xl:px-4 whitespace-nowrap">
                        <span className="text-sm font-semibold tabular-nums text-card-foreground">
                          {formatMoney(contact.lifetime_value || 0)}
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5 2xl:px-4 whitespace-nowrap">
                        <span className="text-xs text-muted-foreground">
                          {safeFormatDate(contact.created_date, 'MMM d, yyyy')}
                        </span>
                      </td>
                      <td className="w-16 px-2.5 py-2.5 2xl:px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${name}`}>
                              <MoreHorizontal className="w-4 h-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => navigate(`/contacts/${contact.id}`)}>
                              <Users className="w-3.5 h-3.5 mr-2" />View Profile
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => { setEditContact(contact); setDialogOpen(true); }}>
                              <Pencil className="w-3.5 h-3.5 mr-2" />Edit
                            </DropdownMenuItem>
                            {contact.email && (
                              <DropdownMenuItem onClick={() => window.open(`mailto:${contact.email}`)}>
                                <Mail className="w-3.5 h-3.5 mr-2" />Email
                              </DropdownMenuItem>
                            )}
                            {contact.phone && (
                              <DropdownMenuItem onClick={() => window.open(`tel:${contact.phone}`)}>
                                <Phone className="w-3.5 h-3.5 mr-2" />Call
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              className="text-destructive"
                              onClick={async () => {
                                const confirmed = await confirm({
                                  title: 'Delete contact?',
                                  description: 'This removes the contact and clears linked deals and activity records.',
                                  confirmLabel: 'Delete contact',
                                  destructive: true,
                                });
                                if (confirmed) deleteMutation.mutate(contact.id);
                              }}
                            >
                              <Trash2 className="w-3.5 h-3.5 mr-2" />Delete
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
          <Pagination page={page} total={filtered.length} onPageChange={setPage} label="contacts" />
        </div>
      )}

      <ContactFormDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditContact(null);
        }}
        contact={editContact}
        isSaving={createMutation.isPending || updateMutation.isPending}
        onSave={handleSave}
      />
    </div>
  );
}
