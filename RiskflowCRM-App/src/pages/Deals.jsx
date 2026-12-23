import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { crmClient } from '@/api/crmClient';
import {
  Plus, TrendingUp, MoreHorizontal, Pencil, Trash2, FileText,
  Search, ArrowUp, ArrowDown, ArrowUpDown, AlertCircle, RotateCw, X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/use-toast';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import Pagination, { paginate } from '@/components/shared/Pagination';
import DealFormDialog, { STAGE_DEFAULT_PROBABILITY } from '@/components/deals/DealFormDialog';
import { cn } from '@/lib/utils';
import { safeFormatDate } from '@/lib/dateUtils';
import { useBusiness } from '@/lib/BusinessContext';
import { useConfirm } from '@/lib/ConfirmContext';
import { useCurrency } from '@/lib/CurrencyContext';
import { generateDealInvoicePdf } from '@/lib/invoices';

const STAGES = ['discovery', 'proposal', 'negotiation', 'closed_won', 'closed_lost'];

const stageConfig = {
  discovery: {
    label: 'Discovery',
    color: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25',
    dot: 'bg-blue-500',
  },
  proposal: {
    label: 'Proposal',
    color: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
    dot: 'bg-indigo-500',
  },
  negotiation: {
    label: 'Negotiation',
    color: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
    dot: 'bg-amber-500',
  },
  closed_won: {
    label: 'Won',
    color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    dot: 'bg-emerald-500',
  },
  closed_lost: {
    label: 'Lost',
    color: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/25',
    dot: 'bg-red-500',
  },
};

const priorityColors = {
  low: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25',
  medium: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
  high: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/25',
};

const priorityRank = { low: 1, medium: 2, high: 3 };
const thClass = 'text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3';
const pluralDeals = (count) => `${count} ${count === 1 ? 'deal' : 'deals'}`;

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

export default function Deals() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editDeal, setEditDeal] = useState(null);
  const [viewMode, setViewMode] = useState('board');
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [sort, setSort] = useState({ key: 'created', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [searchParams, setSearchParams] = useSearchParams();
  const qc = useQueryClient();
  const { profile } = useBusiness();
  const { formatMoney, currencyInfo, convertAmount } = useCurrency();
  const confirm = useConfirm();

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditDeal(null);
      setDialogOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data: deals = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['deals'],
    queryFn: () => crmClient.entities.Deal.list('-created_date'),
  });

  const createMutation = useMutation({
    mutationFn: (data) => crmClient.entities.Deal.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deals'] });
      setDialogOpen(false);
      setEditDeal(null);
      toast({ title: 'Deal created', description: 'Added to your pipeline.' });
    },
    onError: (e) => toast({ title: 'Deal save failed', description: e.message, variant: 'destructive' }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => crmClient.entities.Deal.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deals'] });
      setDialogOpen(false);
      setEditDeal(null);
      toast({ title: 'Deal updated' });
    },
    onError: (e) => toast({ title: 'Deal save failed', description: e.message, variant: 'destructive' }),
  });

  const moveStageMutation = useMutation({
    mutationFn: ({ id, stage, probability }) =>
      crmClient.entities.Deal.update(id, { stage, probability }),
    onMutate: async ({ id, stage, probability }) => {
      await qc.cancelQueries({ queryKey: ['deals'] });
      const previous = qc.getQueryData(['deals']);
      qc.setQueryData(['deals'], (old = []) =>
        old.map((d) => (d.id === id ? { ...d, stage, probability } : d))
      );
      return { previous };
    },
    onError: (e, _vars, context) => {
      if (context?.previous) {
        qc.setQueryData(['deals'], context.previous);
      }
      toast({ title: 'Could not move deal', description: e.message, variant: 'destructive' });
    },
    onSuccess: (_result, { stage }) => {
      toast({ title: 'Stage updated', description: `Moved deal to ${stageConfig[stage]?.label || stage}.` });
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['deals'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => crmClient.entities.Deal.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deals'] });
      toast({ title: 'Deal deleted' });
    },
    onError: (e) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = deals.filter((d) => {
      const matchesSearch =
        !q ||
        [d.title, d.contact_name, d.notes]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchesStage = stageFilter === 'all' || d.stage === stageFilter;
      const matchesPriority = priorityFilter === 'all' || d.priority === priorityFilter;
      return matchesSearch && matchesStage && matchesPriority;
    });
    const mult = sort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sort.key) {
        case 'title':
          return mult * String(a.title || '').localeCompare(String(b.title || ''));
        case 'value':
          return mult * ((Number(a.value) || 0) - (Number(b.value) || 0));
        case 'stage':
          return mult * (STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage));
        case 'priority':
          return mult * ((priorityRank[a.priority] || 0) - (priorityRank[b.priority] || 0));
        case 'probability':
          return mult * ((Number(a.probability) || 0) - (Number(b.probability) || 0));
        case 'close_date':
          return mult * String(a.expected_close_date || '').localeCompare(String(b.expected_close_date || ''));
        case 'created':
        default:
          return mult * String(a.created_date || '').localeCompare(String(b.created_date || ''));
      }
    });
  }, [deals, search, stageFilter, priorityFilter, sort]);

  const pageRows = paginate(filtered, page);
  const hasFilters = Boolean(search.trim()) || stageFilter !== 'all' || priorityFilter !== 'all';

  const totalValue = filtered.reduce((s, d) => s + (Number(d.value) || 0), 0);
  const weightedValue = filtered.reduce(
    (s, d) => s + (Number(d.value) || 0) * ((Number(d.probability) || 0) / 100),
    0
  );
  const wonValue = filtered
    .filter((d) => d.stage === 'closed_won')
    .reduce((s, d) => s + (Number(d.value) || 0), 0);
  const openCount = filtered.filter((d) => d.stage !== 'closed_won' && d.stage !== 'closed_lost').length;

  const visibleStages = stageFilter === 'all' ? STAGES : STAGES.filter((s) => s === stageFilter);

  const handleDragEnd = (result) => {
    const { destination, source, draggableId } = result;
    if (!destination) return;
    const newStage = destination.droppableId;
    const oldStage = source.droppableId;
    if (newStage === oldStage) return;

    const deal = deals.find((d) => d.id === draggableId);
    if (!deal) return;

    const oldDefault = STAGE_DEFAULT_PROBABILITY[oldStage];
    const newDefault = STAGE_DEFAULT_PROBABILITY[newStage];
    let nextProbability = Number(deal.probability ?? newDefault ?? 0);
    if (newStage === 'closed_won' || newStage === 'closed_lost' || deal.probability === oldDefault) {
      nextProbability = newDefault;
    }

    moveStageMutation.mutate({ id: deal.id, stage: newStage, probability: nextProbability });
  };

  const handleDeleteDeal = async (deal) => {
    const confirmed = await confirm({
      title: 'Delete deal?',
      description: `Delete "${deal.title}" from the pipeline.`,
      confirmLabel: 'Delete deal',
      destructive: true,
    });
    if (confirmed) {
      deleteMutation.mutate(deal.id);
    }
  };

  const handleSave = (data) => {
    if (editDeal) updateMutation.mutate({ id: editDeal.id, data });
    else createMutation.mutate(data);
  };

  const handleInvoice = (deal) => {
    generateDealInvoicePdf({ profile, deal, currencyInfo, convertAmount });
  };

  const handleOpenCreate = () => {
    setEditDeal(null);
    setDialogOpen(true);
  };

  const clearFilters = () => {
    setSearch('');
    setStageFilter('all');
    setPriorityFilter('all');
    setPage(1);
  };

  const handleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: ['title', 'stage'].includes(key) ? 'asc' : 'desc' }
    );
    setPage(1);
  };

  return (
    <div>
      <PageHeader
        title="Deals Pipeline"
        subtitle={`${pluralDeals(filtered.length)} · ${formatMoney(totalValue)} total · ${formatMoney(weightedValue)} weighted`}
        actions={
          <div className="flex flex-wrap gap-2">
            <div className="flex bg-muted rounded-lg p-0.5" role="group" aria-label="View mode">
              <button
                type="button"
                aria-pressed={viewMode === 'board'}
                onClick={() => setViewMode('board')}
                className={cn(
                  'px-3 py-1.5 rounded-md text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  viewMode === 'board' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                Board
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className={cn(
                  'px-3 py-1.5 rounded-md text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  viewMode === 'list' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                List
              </button>
            </div>
            <Button type="button" onClick={handleOpenCreate}>
              <Plus className="w-4 h-4 mr-2" />Add Deal
            </Button>
          </div>
        }
      />

      {/* Pipeline KPI summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div className="bg-card rounded-xl border border-border p-3.5">
          <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Total Pipeline</p>
          <p className="text-lg font-bold text-card-foreground mt-1">{formatMoney(totalValue)}</p>
        </div>
        <div className="bg-card rounded-xl border border-border p-3.5">
          <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Weighted Pipeline</p>
          <p className="text-lg font-bold text-primary mt-1">{formatMoney(weightedValue)}</p>
        </div>
        <div className="bg-card rounded-xl border border-border p-3.5">
          <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Open Deals</p>
          <p className="text-lg font-bold text-card-foreground mt-1">{openCount}</p>
        </div>
        <div className="bg-card rounded-xl border border-border p-3.5">
          <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Closed Won</p>
          <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400 mt-1">{formatMoney(wonValue)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-5">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search deals"
            placeholder="Search deals or contacts..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="pl-9"
          />
        </div>
        <Select value={stageFilter} onValueChange={(v) => { setStageFilter(v); setPage(1); }}>
          <SelectTrigger className="w-full sm:w-[160px]" aria-label="Filter by stage"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Stages</SelectItem>
            {STAGES.map((s) => (
              <SelectItem key={s} value={s}>{stageConfig[s].label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={priorityFilter} onValueChange={(v) => { setPriorityFilter(v); setPage(1); }}>
          <SelectTrigger className="w-full sm:w-[155px]" aria-label="Filter by priority"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Priorities</SelectItem>
            <SelectItem value="high">High</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="low">Low</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button type="button" variant="ghost" onClick={clearFilters} className="whitespace-nowrap">
            <X className="w-4 h-4 mr-1.5" />Clear Filters
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex gap-4 overflow-x-auto pb-2" aria-busy="true" aria-label="Loading deals">
          {STAGES.map((stage) => (
            <div key={stage} className="min-w-[265px] flex-1 bg-muted/30 rounded-xl p-3 space-y-3">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-24 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="bg-card rounded-xl border border-destructive/30 p-8 text-center">
          <AlertCircle className="w-8 h-8 text-destructive mx-auto mb-3" />
          <h3 className="text-base font-semibold text-foreground mb-1">Could not load deals</h3>
          <p className="text-sm text-muted-foreground mb-4">{error?.message || 'Something went wrong while fetching deals.'}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            <RotateCw className="w-4 h-4 mr-1.5" />Retry
          </Button>
        </div>
      ) : deals.length === 0 ? (
        <EmptyState
          icon={TrendingUp}
          title="No deals yet"
          description="Create your first deal to start tracking your pipeline."
          actionLabel="Add Deal"
          onAction={handleOpenCreate}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={TrendingUp}
          title="No deals match your filters"
          description="Try adjusting your search query, stage, or priority filters."
          actionLabel="Clear Filters"
          onAction={clearFilters}
        />
      ) : viewMode === 'board' ? (
        <DragDropContext onDragEnd={handleDragEnd}>
          <div className="flex gap-4 overflow-x-auto pb-2">
            {visibleStages.map((stage) => {
              const stageDeals = filtered.filter((d) => d.stage === stage);
              const stageTotal = stageDeals.reduce((s, d) => s + (Number(d.value) || 0), 0);
              return (
                <Droppable droppableId={stage} key={stage}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={cn(
                        'min-w-[265px] flex-1 rounded-xl p-3 border transition-colors min-h-[220px] flex flex-col',
                        snapshot.isDraggingOver
                          ? 'bg-primary/5 border-primary/40'
                          : 'bg-muted/30 border-border/60'
                      )}
                    >
                      <div className="flex items-center justify-between mb-3 px-0.5">
                        <div>
                          <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-2">
                            <span className={cn('w-2 h-2 rounded-full', stageConfig[stage].dot)} aria-hidden="true" />
                            {stageConfig[stage].label}
                          </h3>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            {pluralDeals(stageDeals.length)} · {formatMoney(stageTotal)}
                          </p>
                        </div>
                      </div>
                      <div className="space-y-2 flex-1">
                        {stageDeals.map((deal, index) => (
                          <Draggable draggableId={deal.id} index={index} key={deal.id}>
                            {(dragProvided, dragSnapshot) => (
                              <div
                                ref={dragProvided.innerRef}
                                {...dragProvided.draggableProps}
                                {...dragProvided.dragHandleProps}
                                role="button"
                                tabIndex={0}
                                onClick={() => { setEditDeal(deal); setDialogOpen(true); }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setEditDeal(deal);
                                    setDialogOpen(true);
                                  }
                                }}
                                className={cn(
                                  'bg-card rounded-lg border border-border p-3 hover:shadow-md transition-shadow cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                  dragSnapshot.isDragging && 'shadow-xl ring-2 ring-primary/40'
                                )}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <p className="text-sm font-medium text-card-foreground leading-snug">{deal.title}</p>
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={(e) => e.stopPropagation()}
                                        className="h-6 w-6 flex-shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 focus-visible:opacity-100 transition-opacity"
                                        aria-label={`Actions for ${deal.title}`}
                                      >
                                        <MoreHorizontal className="w-3.5 h-3.5" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                                      <DropdownMenuItem onClick={() => { setEditDeal(deal); setDialogOpen(true); }}>
                                        <Pencil className="w-3.5 h-3.5 mr-2" />Edit
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => handleInvoice(deal)}>
                                        <FileText className="w-3.5 h-3.5 mr-2" />Invoice PDF
                                      </DropdownMenuItem>
                                      <DropdownMenuItem className="text-destructive" onClick={() => handleDeleteDeal(deal)}>
                                        <Trash2 className="w-3.5 h-3.5 mr-2" />Delete
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>
                                <p className="text-lg font-bold text-card-foreground mt-1">{formatMoney(deal.value || 0)}</p>
                                {deal.contact_name && (
                                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{deal.contact_name}</p>
                                )}
                                <div className="flex items-center justify-between gap-2 mt-2.5">
                                  <div className="flex items-center gap-1.5">
                                    <Badge variant="outline" className={cn('text-[10px] capitalize', priorityColors[deal.priority])}>
                                      {deal.priority || 'medium'}
                                    </Badge>
                                    <span className="text-[10px] text-muted-foreground">{deal.probability ?? 0}%</span>
                                  </div>
                                  {deal.expected_close_date && (
                                    <span className="text-[10px] text-muted-foreground">
                                      {safeFormatDate(deal.expected_close_date, 'MMM d')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </Draggable>
                        ))}
                        {provided.placeholder}
                      </div>
                    </div>
                  )}
                </Droppable>
              );
            })}
          </div>
        </DragDropContext>
      ) : (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <SortHeader label="Deal" sortKey="title" sort={sort} onSort={handleSort} />
                  <SortHeader label="Value" sortKey="value" sort={sort} onSort={handleSort} />
                  <SortHeader label="Stage" sortKey="stage" sort={sort} onSort={handleSort} />
                  <SortHeader label="Priority" sortKey="priority" sort={sort} onSort={handleSort} />
                  <SortHeader label="Probability" sortKey="probability" sort={sort} onSort={handleSort} />
                  <SortHeader label="Close Date" sortKey="close_date" sort={sort} onSort={handleSort} />
                  <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((deal) => (
                  <tr
                    key={deal.id}
                    className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors cursor-pointer"
                    onClick={() => { setEditDeal(deal); setDialogOpen(true); }}
                  >
                    <td className="px-4 py-3">
                      <p className="text-sm font-medium text-card-foreground">{deal.title}</p>
                      {deal.contact_name && <p className="text-xs text-muted-foreground">{deal.contact_name}</p>}
                    </td>
                    <td className="px-4 py-3 text-sm font-semibold text-card-foreground">{formatMoney(deal.value || 0)}</td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className={cn('text-xs', stageConfig[deal.stage]?.color)}>
                        {stageConfig[deal.stage]?.label || deal.stage}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className={cn('text-xs capitalize', priorityColors[deal.priority])}>
                        {deal.priority || 'medium'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">{deal.probability ?? 0}%</td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      {safeFormatDate(deal.expected_close_date, 'MMM d, yyyy')}
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${deal.title}`}>
                            <MoreHorizontal className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => { setEditDeal(deal); setDialogOpen(true); }}>
                            <Pencil className="w-3.5 h-3.5 mr-2" />Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleInvoice(deal)}>
                            <FileText className="w-3.5 h-3.5 mr-2" />Invoice PDF
                          </DropdownMenuItem>
                          <DropdownMenuItem className="text-destructive" onClick={() => handleDeleteDeal(deal)}>
                            <Trash2 className="w-3.5 h-3.5 mr-2" />Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} total={filtered.length} onPageChange={setPage} label="deals" />
        </div>
      )}

      <DealFormDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditDeal(null);
        }}
        deal={editDeal}
        isSaving={createMutation.isPending || updateMutation.isPending}
        onSave={handleSave}
      />
    </div>
  );
}
