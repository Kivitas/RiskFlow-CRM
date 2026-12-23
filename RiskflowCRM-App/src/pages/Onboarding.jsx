import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus, UserPlus, MoreHorizontal, Pencil, Trash2, CheckCircle, FileText,
  Search, AlertCircle, RotateCw, X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/use-toast';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import Pagination, { paginate } from '@/components/shared/Pagination';
import OnboardingFormDialog from '@/components/onboarding/OnboardingFormDialog';
import { cn } from '@/lib/utils';
import { safeFormatDate, isDateOverdue } from '@/lib/dateUtils';
import { useConfirm } from '@/lib/ConfirmContext';

const stageOrder = ['intake', 'kyc_verification', 'risk_profiling', 'document_collection', 'account_setup', 'completed'];
const stageLabels = {
  intake: 'Intake',
  kyc_verification: 'KYC Verification',
  risk_profiling: 'Risk Profiling',
  document_collection: 'Document Collection',
  account_setup: 'Account Setup',
  completed: 'Completed',
};

const kycColors = {
  pending: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25',
  in_review: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
  approved: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  rejected: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/25',
};

const priorityColors = {
  low: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25',
  medium: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
  high: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/25',
};

export default function Onboarding() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editClient, setEditClient] = useState(null);
  const [stageFilter, setStageFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('created_desc');
  const [page, setPage] = useState(1);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const confirm = useConfirm();

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditClient(null);
      setDialogOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data: clients = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['onboarding'],
    queryFn: () => crmClient.entities.OnboardingClient.list('-created_date'),
  });

  const createMutation = useMutation({
    mutationFn: (data) => crmClient.entities.OnboardingClient.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['onboarding'] });
      setDialogOpen(false);
      setEditClient(null);
      toast({ title: 'Client added', description: 'Onboarding workflow started.' });
    },
    onError: (e) => toast({ title: 'Client save failed', description: e.message, variant: 'destructive' }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => crmClient.entities.OnboardingClient.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['onboarding'] });
      setDialogOpen(false);
      setEditClient(null);
      toast({ title: 'Client updated' });
    },
    onError: (e) => toast({ title: 'Update failed', description: e.message, variant: 'destructive' }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => crmClient.entities.OnboardingClient.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['onboarding'] });
      toast({ title: 'Client deleted' });
    },
    onError: (e) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = clients.filter((c) => {
      const matchesStage = stageFilter === 'all' || c.onboarding_stage === stageFilter;
      const matchesSearch =
        !q ||
        [c.client_name, c.company, c.email, c.assigned_to]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      return matchesStage && matchesSearch;
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'name_asc':
          return String(a.client_name || '').localeCompare(String(b.client_name || ''));
        case 'progress_desc':
          return stageOrder.indexOf(b.onboarding_stage) - stageOrder.indexOf(a.onboarding_stage);
        case 'target_asc':
          if (!a.target_completion_date && !b.target_completion_date) return 0;
          if (!a.target_completion_date) return 1;
          if (!b.target_completion_date) return -1;
          return String(a.target_completion_date).localeCompare(String(b.target_completion_date));
        case 'kyc_asc':
          return String(a.kyc_status || '').localeCompare(String(b.kyc_status || ''));
        case 'created_desc':
        default:
          return String(b.created_date || '').localeCompare(String(a.created_date || ''));
      }
    });
  }, [clients, stageFilter, search, sortBy]);

  const pageRows = paginate(filtered, page);
  const hasFilters = stageFilter !== 'all' || Boolean(search.trim());

  const handleDeleteClient = async (client) => {
    const confirmed = await confirm({
      title: 'Delete onboarding client?',
      description: `This permanently removes "${client.client_name}" and their onboarding progress.`,
      confirmLabel: 'Delete client',
      destructive: true,
    });
    if (confirmed) deleteMutation.mutate(client.id);
  };

  const handleSave = (data) => {
    if (editClient) updateMutation.mutate({ id: editClient.id, data });
    else createMutation.mutate(data);
  };

  const handleOpenCreate = () => {
    setEditClient(null);
    setDialogOpen(true);
  };

  const clearFilters = () => {
    setStageFilter('all');
    setSearch('');
    setPage(1);
  };

  const completedCount = clients.filter((c) => c.onboarding_stage === 'completed').length;
  const activeCount = clients.filter((c) => c.onboarding_stage !== 'completed').length;

  return (
    <div>
      <PageHeader
        title="Client Onboarding"
        subtitle={`${activeCount} in progress · ${completedCount} completed`}
        actions={
          <Button type="button" onClick={handleOpenCreate}>
            <Plus className="w-4 h-4 mr-2" />New Client
          </Button>
        }
      />

      {/* Clickable stage filter cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-5" role="group" aria-label="Filter by onboarding stage">
        {stageOrder.map((stage) => {
          const count = clients.filter((c) => c.onboarding_stage === stage).length;
          const isCompleted = stage === 'completed';
          const isActive = stageFilter === stage;
          return (
            <button
              key={stage}
              type="button"
              aria-pressed={isActive}
              onClick={() => {
                setStageFilter((prev) => (prev === stage ? 'all' : stage));
                setPage(1);
              }}
              className={cn(
                'bg-card rounded-xl border p-3 text-center transition-all hover:border-primary/50 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isActive
                  ? 'border-primary ring-1 ring-primary bg-primary/5'
                  : isCompleted && count > 0
                    ? 'border-emerald-500/35 bg-emerald-500/5'
                    : 'border-border'
              )}
            >
              <p className="text-xl font-bold text-card-foreground">{count}</p>
              <p className={cn('text-[10px] mt-0.5 uppercase tracking-wider font-medium', isActive ? 'text-primary' : 'text-muted-foreground')}>
                {stageLabels[stage]}
              </p>
            </button>
          );
        })}
      </div>

      {/* Search & Sort */}
      <div className="flex flex-col sm:flex-row gap-3 mb-5">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search onboarding clients"
            placeholder="Search by client name, company, email, or owner..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="pl-9"
          />
        </div>
        <Select value={sortBy} onValueChange={(v) => { setSortBy(v); setPage(1); }}>
          <SelectTrigger className="w-full sm:w-[175px]" aria-label="Sort onboarding clients">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="created_desc">Newest First</SelectItem>
            <SelectItem value="name_asc">Name (A–Z)</SelectItem>
            <SelectItem value="target_asc">Target Date</SelectItem>
            <SelectItem value="progress_desc">Highest Progress</SelectItem>
            <SelectItem value="kyc_asc">KYC Status</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button type="button" variant="ghost" onClick={clearFilters} className="whitespace-nowrap">
            <X className="w-4 h-4 mr-1.5" />Clear Filters
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading onboarding clients">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-card rounded-xl border border-border p-5 space-y-3">
              <div className="flex items-center gap-3">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-28" />
                </div>
              </div>
              <Skeleton className="h-4 w-2/3" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="bg-card rounded-xl border border-destructive/30 p-8 text-center">
          <AlertCircle className="w-8 h-8 text-destructive mx-auto mb-3" />
          <h3 className="text-base font-semibold text-foreground mb-1">Could not load onboarding clients</h3>
          <p className="text-sm text-muted-foreground mb-4">{error?.message || 'Something went wrong while fetching clients.'}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            <RotateCw className="w-4 h-4 mr-1.5" />Retry
          </Button>
        </div>
      ) : clients.length === 0 ? (
        <EmptyState
          icon={UserPlus}
          title="No onboarding clients yet"
          description="Start onboarding a new client to track their progress."
          actionLabel="Add Client"
          onAction={handleOpenCreate}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={UserPlus}
          title="No clients match your filters"
          description="Try selecting a different stage or clearing your search query."
          actionLabel="Clear Filters"
          onAction={clearFilters}
        />
      ) : (
        <div className="space-y-3">
          {pageRows.map((client) => {
            const stageIndex = Math.max(0, stageOrder.indexOf(client.onboarding_stage));
            const progress = ((stageIndex + 1) / stageOrder.length) * 100;
            const requiredDocs = client.documents_required || 5;
            const docCount = client.uploaded_files?.length ?? client.documents_uploaded ?? 0;
            const docProgress = Math.min(100, (docCount / requiredDocs) * 100);
            const targetOverdue =
              client.onboarding_stage !== 'completed' && isDateOverdue(client.target_completion_date);

            return (
              <div
                key={client.id}
                className="bg-card rounded-xl border border-border p-5 hover:shadow-md transition-shadow group cursor-pointer"
                onClick={() => navigate(`/onboarding/${client.id}`)}
              >
                <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                        <span className="text-xs font-bold text-primary">
                          {client.client_name?.trim()?.[0]?.toUpperCase() || '?'}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-card-foreground truncate">
                          <Link
                            to={`/onboarding/${client.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {client.client_name}
                          </Link>
                        </h3>
                        <p className="text-xs text-muted-foreground truncate">{client.company || client.email}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="text-[10px] bg-primary/10 text-primary border-primary/25">
                        {stageLabels[client.onboarding_stage] || client.onboarding_stage}
                      </Badge>
                      <Badge variant="outline" className={cn('text-[10px] capitalize', kycColors[client.kyc_status])}>
                        KYC: {client.kyc_status?.replace(/_/g, ' ') || 'pending'}
                      </Badge>
                      <Badge variant="outline" className={cn('text-[10px] capitalize', priorityColors[client.priority])}>
                        {client.priority || 'medium'}
                      </Badge>
                      {client.assigned_to && (
                        <span className="text-[10px] text-muted-foreground">Assigned: {client.assigned_to}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-5 lg:w-[360px]">
                    <div className="flex-1 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Onboarding</span>
                        <span className="font-semibold text-card-foreground">{Math.round(progress)}%</span>
                      </div>
                      <Progress value={progress} className="h-1.5" />
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground flex items-center gap-1">
                          <FileText className="w-3 h-3" /> Docs
                        </span>
                        <span className="font-semibold text-card-foreground">{docCount}/{requiredDocs}</span>
                      </div>
                      <Progress value={docProgress} className="h-1.5" />
                    </div>

                    {client.target_completion_date && (
                      <div className="text-right flex-shrink-0">
                        <p className="text-[10px] text-muted-foreground">Target</p>
                        <p className={cn('text-xs font-semibold', targetOverdue ? 'text-destructive' : 'text-card-foreground')}>
                          {safeFormatDate(client.target_completion_date, 'MMM d')}
                        </p>
                        {targetOverdue && (
                          <span className="text-[10px] font-medium text-destructive">Overdue</span>
                        )}
                      </div>
                    )}

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Actions for ${client.client_name}`}
                          className="h-8 w-8 flex-shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 focus-visible:opacity-100 transition-opacity"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenuItem onClick={() => navigate(`/onboarding/${client.id}`)}>
                          <FileText className="w-3.5 h-3.5 mr-2" />View Details
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setEditClient(client); setDialogOpen(true); }}>
                          <Pencil className="w-3.5 h-3.5 mr-2" />Edit
                        </DropdownMenuItem>
                        {client.onboarding_stage !== 'completed' && (
                          <DropdownMenuItem
                            onClick={() => {
                              const nextStage = stageOrder[stageIndex + 1];
                              if (nextStage) {
                                updateMutation.mutate({
                                  id: client.id,
                                  data: { ...client, onboarding_stage: nextStage },
                                });
                              }
                            }}
                          >
                            <CheckCircle className="w-3.5 h-3.5 mr-2" />Advance Stage
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => handleDeleteClient(client)}
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-2" />Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              </div>
            );
          })}
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <Pagination page={page} total={filtered.length} onPageChange={setPage} label="clients" />
          </div>
        </div>
      )}

      <OnboardingFormDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditClient(null);
        }}
        client={editClient}
        isSaving={createMutation.isPending || updateMutation.isPending}
        onSave={handleSave}
      />
    </div>
  );
}
