import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Plus, ShieldAlert, MoreHorizontal, Pencil, Trash2, Search,
  Calendar, AlertCircle, RotateCw, X, ShieldCheck
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';
import Pagination, { paginate } from '@/components/shared/Pagination';
import RiskFormDialog from '@/components/risk/RiskFormDialog';
import { cn } from '@/lib/utils';
import { safeFormatDate, isDateOverdue } from '@/lib/dateUtils';
import { useConfirm } from '@/lib/ConfirmContext';
import { crmClient } from '@/api/crmClient';

const severityConfig = {
  critical: {
    label: 'Critical',
    color: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
    bar: 'bg-rose-500',
  },
  high: {
    label: 'High',
    color: 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/25',
    bar: 'bg-orange-500',
  },
  medium: {
    label: 'Medium',
    color: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
    bar: 'bg-amber-500',
  },
  low: {
    label: 'Low',
    color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    bar: 'bg-emerald-500',
  },
};

const statusConfig = {
  identified: { label: 'Identified', color: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25' },
  analyzing: { label: 'Analyzing', color: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25' },
  mitigating: { label: 'Mitigating', color: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25' },
  resolved: { label: 'Resolved', color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25' },
  accepted: { label: 'Accepted', color: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/25' },
};

const LIKELIHOOD_ROWS = [
  { key: 'almost_certain', label: 'Almost Certain', level: 5 },
  { key: 'likely', label: 'Likely', level: 4 },
  { key: 'possible', label: 'Possible', level: 3 },
  { key: 'unlikely', label: 'Unlikely', level: 2 },
  { key: 'rare', label: 'Rare', level: 1 },
];

const IMPACT_COLS = [
  { bucket: 1, label: '1–2', fullLabel: 'Minimal (1–2)' },
  { bucket: 2, label: '3–4', fullLabel: 'Minor (3–4)' },
  { bucket: 3, label: '5–6', fullLabel: 'Moderate (5–6)' },
  { bucket: 4, label: '7–8', fullLabel: 'Major (7–8)' },
  { bucket: 5, label: '9–10', fullLabel: 'Severe (9–10)' },
];

const likelihoodLevel = (value) =>
  LIKELIHOOD_ROWS.find((row) => row.key === value)?.level || 3;

const impactBucket = (score) => {
  const num = Number(score);
  if (!Number.isFinite(num) || num <= 2) return 1;
  if (num <= 4) return 2;
  if (num <= 6) return 3;
  if (num <= 8) return 4;
  return 5;
};

const computeRiskScore = (risk) =>
  likelihoodLevel(risk.likelihood) * impactBucket(risk.impact_score);

const getMatrixCellTone = (score) => {
  if (score >= 16) return 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-500/35 text-rose-800 dark:text-rose-200';
  if (score >= 10) return 'bg-orange-500/20 hover:bg-orange-500/30 border-orange-500/35 text-orange-800 dark:text-orange-200';
  if (score >= 5) return 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/30 text-amber-800 dark:text-amber-200';
  return 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/30 text-emerald-800 dark:text-emerald-200';
};

export default function RiskManagement() {
  const confirm = useConfirm();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editRisk, setEditRisk] = useState(null);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [sevFilter, setSevFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('score_desc');
  const [matrixFilter, setMatrixFilter] = useState(null); // { likelihood, bucket } | null
  const [page, setPage] = useState(1);
  const [searchParams, setSearchParams] = useSearchParams();
  const qc = useQueryClient();

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditRisk(null);
      setDialogOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data: risks = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['risks'],
    queryFn: () => crmClient.entities.RiskAssessment.list('-created_date'),
  });

  const createMutation = useMutation({
    mutationFn: (data) => crmClient.entities.RiskAssessment.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['risks'] });
      setDialogOpen(false);
      setEditRisk(null);
      toast({ title: 'Risk added', description: 'Added to the risk register.' });
    },
    onError: (e) => toast({ title: 'Risk save failed', description: e.message, variant: 'destructive' }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => crmClient.entities.RiskAssessment.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['risks'] });
      setDialogOpen(false);
      setEditRisk(null);
      toast({ title: 'Risk updated' });
    },
    onError: (e) => toast({ title: 'Risk save failed', description: e.message, variant: 'destructive' }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => crmClient.entities.RiskAssessment.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['risks'] });
      toast({ title: 'Risk deleted' });
    },
    onError: (e) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const handleSave = (data) => {
    if (editRisk) updateMutation.mutate({ id: editRisk.id, data });
    else createMutation.mutate(data);
  };

  const matrixCounts = useMemo(() => {
    const counts = {};
    risks.forEach((r) => {
      const lKey = LIKELIHOOD_ROWS.some((row) => row.key === r.likelihood) ? r.likelihood : 'possible';
      const b = impactBucket(r.impact_score);
      const cellKey = `${lKey}:${b}`;
      counts[cellKey] = (counts[cellKey] || 0) + 1;
    });
    return counts;
  }, [risks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = risks.filter((r) => {
      const matchesSearch =
        !q ||
        [r.title, r.description, r.mitigation_plan, r.owner, r.category]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchesCat = catFilter === 'all' || r.category === catFilter;
      const matchesSev = sevFilter === 'all' || r.severity === sevFilter;
      const matchesStatus = statusFilter === 'all' || r.status === statusFilter;
      const matchesMatrix =
        !matrixFilter ||
        ((LIKELIHOOD_ROWS.some((row) => row.key === r.likelihood) ? r.likelihood : 'possible') === matrixFilter.likelihood &&
          impactBucket(r.impact_score) === matrixFilter.bucket);
      return matchesSearch && matchesCat && matchesSev && matchesStatus && matchesMatrix;
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'review_asc':
          if (!a.review_date && !b.review_date) return 0;
          if (!a.review_date) return 1;
          if (!b.review_date) return -1;
          return String(a.review_date).localeCompare(String(b.review_date));
        case 'title_asc':
          return String(a.title || '').localeCompare(String(b.title || ''));
        case 'score_desc':
        default: {
          const diff = computeRiskScore(b) - computeRiskScore(a);
          if (diff !== 0) return diff;
          return (Number(b.impact_score) || 0) - (Number(a.impact_score) || 0);
        }
      }
    });
  }, [risks, search, catFilter, sevFilter, statusFilter, matrixFilter, sortBy]);

  const pageRows = paginate(filtered, page, 12);
  const hasFilters =
    Boolean(search.trim()) ||
    catFilter !== 'all' ||
    sevFilter !== 'all' ||
    statusFilter !== 'all' ||
    Boolean(matrixFilter);

  const overdueCount = risks.filter(
    (r) => r.status !== 'resolved' && isDateOverdue(r.review_date)
  ).length;
  const criticalCount = risks.filter((r) => r.severity === 'critical').length;

  const clearFilters = () => {
    setSearch('');
    setCatFilter('all');
    setSevFilter('all');
    setStatusFilter('all');
    setMatrixFilter(null);
    setPage(1);
  };

  const handleOpenCreate = () => {
    setEditRisk(null);
    setDialogOpen(true);
  };

  const toggleMatrixCell = (likelihood, bucket) => {
    setMatrixFilter((prev) =>
      prev && prev.likelihood === likelihood && prev.bucket === bucket
        ? null
        : { likelihood, bucket }
    );
    setPage(1);
  };

  const activeMatrixLabel = matrixFilter
    ? `${LIKELIHOOD_ROWS.find((r) => r.key === matrixFilter.likelihood)?.label || matrixFilter.likelihood} × Impact ${IMPACT_COLS.find((c) => c.bucket === matrixFilter.bucket)?.label || matrixFilter.bucket}`
    : '';

  return (
    <div>
      <PageHeader
        title="Risk Management"
        subtitle={`${risks.length} ${risks.length === 1 ? 'risk' : 'risks'} tracked · ${criticalCount} critical${overdueCount > 0 ? ` · ${overdueCount} overdue review${overdueCount === 1 ? '' : 's'}` : ''}`}
        actions={
          <Button type="button" onClick={handleOpenCreate}>
            <Plus className="w-4 h-4 mr-2" />Add Risk
          </Button>
        }
      />

      {/* Interactive 5x5 Risk Heat Map */}
      <section aria-label="Risk Heat Map Matrix" className="bg-card rounded-xl border border-border p-4 sm:p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-card-foreground">Risk Matrix (Likelihood × Impact)</h2>
            <p className="text-xs text-muted-foreground">Click any cell to filter risks below.</p>
          </div>
          {matrixFilter && (
            <button
              type="button"
              onClick={() => { setMatrixFilter(null); setPage(1); }}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 text-primary border border-primary/25 px-3 py-1 text-xs font-medium hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Cell: {activeMatrixLabel}
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="min-w-[460px]">
            <div className="grid grid-cols-[110px_repeat(5,minmax(0,1fr))] gap-1.5">
              {/* Matrix rows (top = Almost Certain, bottom = Rare) */}
              {LIKELIHOOD_ROWS.map((row) => (
                <React.Fragment key={row.key}>
                  <div className="flex items-center justify-end pr-2 text-[11px] font-medium text-muted-foreground">
                    {row.label}
                  </div>
                  {IMPACT_COLS.map((col) => {
                    const cellKey = `${row.key}:${col.bucket}`;
                    const count = matrixCounts[cellKey] || 0;
                    const cellScore = row.level * col.bucket;
                    const isSelected =
                      matrixFilter?.likelihood === row.key && matrixFilter?.bucket === col.bucket;

                    return (
                      <button
                        key={cellKey}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`${row.label}, Impact ${col.fullLabel}: ${count} ${count === 1 ? 'risk' : 'risks'} (score ${cellScore})`}
                        onClick={() => toggleMatrixCell(row.key, col.bucket)}
                        className={cn(
                          'h-11 rounded-lg border flex flex-col items-center justify-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          getMatrixCellTone(cellScore),
                          isSelected && 'ring-2 ring-primary ring-offset-2 ring-offset-card scale-[1.03]'
                        )}
                      >
                        <span className={cn('text-sm font-bold leading-none', count === 0 && 'opacity-40 font-medium')}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </React.Fragment>
              ))}

              {/* X-axis labels */}
              <div className="flex items-center justify-end pr-2 pt-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                Impact →
              </div>
              {IMPACT_COLS.map((col) => (
                <div key={col.bucket} className="text-center pt-1 text-[11px] font-medium text-muted-foreground">
                  {col.label}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Filters */}
      <div className="flex flex-col lg:flex-row gap-3 mb-6">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search risks"
            placeholder="Search risks, owners, or mitigation plans..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="pl-9"
          />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 lg:flex">
          <Select value={catFilter} onValueChange={(v) => { setCatFilter(v); setPage(1); }}>
            <SelectTrigger className="w-full lg:w-[145px]" aria-label="Filter by category"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              <SelectItem value="credit">Credit</SelectItem>
              <SelectItem value="market">Market</SelectItem>
              <SelectItem value="operational">Operational</SelectItem>
              <SelectItem value="liquidity">Liquidity</SelectItem>
              <SelectItem value="compliance">Compliance</SelectItem>
              <SelectItem value="strategic">Strategic</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sevFilter} onValueChange={(v) => { setSevFilter(v); setPage(1); }}>
            <SelectTrigger className="w-full lg:w-[135px]" aria-label="Filter by severity"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Severity</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
            <SelectTrigger className="w-full lg:w-[135px]" aria-label="Filter by status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="identified">Identified</SelectItem>
              <SelectItem value="analyzing">Analyzing</SelectItem>
              <SelectItem value="mitigating">Mitigating</SelectItem>
              <SelectItem value="resolved">Resolved</SelectItem>
              <SelectItem value="accepted">Accepted</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sortBy} onValueChange={(v) => { setSortBy(v); setPage(1); }}>
            <SelectTrigger className="w-full lg:w-[145px]" aria-label="Sort risks"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="score_desc">Risk Score</SelectItem>
              <SelectItem value="review_asc">Review Date</SelectItem>
              <SelectItem value="title_asc">Title (A–Z)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {hasFilters && (
          <Button type="button" variant="ghost" onClick={clearFilters} className="whitespace-nowrap">
            <X className="w-4 h-4 mr-1.5" />Reset
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4" aria-busy="true" aria-label="Loading risks">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="bg-card rounded-xl border border-border p-5 space-y-3">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-2 w-full" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="bg-card rounded-xl border border-destructive/30 p-8 text-center">
          <AlertCircle className="w-8 h-8 text-destructive mx-auto mb-3" />
          <h3 className="text-base font-semibold text-foreground mb-1">Could not load risks</h3>
          <p className="text-sm text-muted-foreground mb-4">{error?.message || 'Something went wrong while fetching risk assessments.'}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            <RotateCw className="w-4 h-4 mr-1.5" />Retry
          </Button>
        </div>
      ) : risks.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No risks yet"
          description="Start tracking financial risks by adding your first assessment."
          actionLabel="Add Risk"
          onAction={handleOpenCreate}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No risks match your filters"
          description="Try clearing the matrix cell or adjusting your search and dropdown filters."
          actionLabel="Clear Filters"
          onAction={clearFilters}
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {pageRows.map((risk) => {
              const sev = severityConfig[risk.severity] || severityConfig.medium;
              const stat = statusConfig[risk.status] || statusConfig.identified;
              const score = computeRiskScore(risk);
              const impactPct = Math.min(100, Math.max(0, (Number(risk.impact_score) || 0) * 10));
              const reviewOverdue =
                risk.status !== 'resolved' && isDateOverdue(risk.review_date);

              return (
                <div
                  key={risk.id}
                  className="bg-card rounded-xl border border-border p-5 hover:shadow-md transition-shadow group flex flex-col"
                >
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="flex-1 min-w-0">
                      <h3 className="text-sm font-semibold text-card-foreground leading-snug">{risk.title}</h3>
                      <p className="text-xs text-muted-foreground capitalize mt-0.5">{risk.category} Risk</p>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Actions for ${risk.title}`}
                          className="h-7 w-7 flex-shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 focus-visible:opacity-100 transition-opacity"
                        >
                          <MoreHorizontal className="w-3.5 h-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => { setEditRisk(risk); setDialogOpen(true); }}>
                          <Pencil className="w-3.5 h-3.5 mr-2" />Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={async () => {
                            const confirmed = await confirm({
                              title: 'Delete risk?',
                              description: `Delete "${risk.title}" from the risk register.`,
                              confirmLabel: 'Delete risk',
                              destructive: true,
                            });
                            if (confirmed) deleteMutation.mutate(risk.id);
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-2" />Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <Badge variant="outline" className={cn('text-[10px]', sev.color)}>
                      {sev.label}
                    </Badge>
                    <Badge variant="outline" className={cn('text-[10px]', stat.color)}>
                      {stat.label}
                    </Badge>
                    <span className="text-[10px] font-semibold text-muted-foreground ml-auto">
                      Score {score}/25
                    </span>
                  </div>

                  {risk.description && (
                    <p className="text-xs text-muted-foreground mb-3 line-clamp-2">{risk.description}</p>
                  )}

                  {risk.mitigation_plan && (
                    <div className="mb-3 rounded-lg bg-muted/40 border border-border/60 p-2.5">
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1 mb-1">
                        <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        Mitigation Plan
                      </p>
                      <p className="text-xs text-card-foreground line-clamp-2">{risk.mitigation_plan}</p>
                    </div>
                  )}

                  <div className="space-y-1.5 mt-auto">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Impact Score</span>
                      <span className="font-semibold text-card-foreground">{risk.impact_score ?? 0}/10</span>
                    </div>
                    <div
                      className="h-1.5 w-full rounded-full bg-muted overflow-hidden"
                      role="progressbar"
                      aria-valuenow={Number(risk.impact_score) || 0}
                      aria-valuemin={0}
                      aria-valuemax={10}
                      aria-label={`Impact score for ${risk.title}`}
                    >
                      <div
                        className={cn('h-full rounded-full transition-all', sev.bar)}
                        style={{ width: `${impactPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-border text-xs">
                    <span className="text-muted-foreground truncate">
                      {risk.owner ? `Owner: ${risk.owner}` : 'Unassigned'}
                    </span>
                    <span className="text-[10px] text-muted-foreground capitalize">
                      {risk.likelihood?.replace(/_/g, ' ') || 'possible'}
                    </span>
                  </div>

                  {risk.review_date && (
                    <div className="flex items-center justify-between gap-2 mt-2 text-[11px]">
                      <span className={cn('inline-flex items-center gap-1', reviewOverdue ? 'text-destructive font-medium' : 'text-muted-foreground')}>
                        <Calendar className="w-3 h-3" />
                        Review: {safeFormatDate(risk.review_date, 'MMM d, yyyy')}
                      </span>
                      {reviewOverdue && (
                        <Badge variant="outline" className="text-[10px] bg-destructive/10 text-destructive border-destructive/30 py-0">
                          Overdue
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <Pagination page={page} total={filtered.length} pageSize={12} onPageChange={setPage} label="risks" />
          </div>
        </div>
      )}

      <RiskFormDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditRisk(null);
        }}
        risk={editRisk}
        isSaving={createMutation.isPending || updateMutation.isPending}
        onSave={handleSave}
      />
    </div>
  );
}
