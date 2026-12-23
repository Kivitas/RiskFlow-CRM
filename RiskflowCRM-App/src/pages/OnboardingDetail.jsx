import React, { useState, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft, Upload, FileText, Trash2, Download, CheckCircle2,
  Clock, Pencil, ChevronRight, File, UserPlus,
  FileImage, FileSpreadsheet, User, Mail, Phone, Calendar,
  DollarSign, Globe, Shield, StickyNote, Loader2, X, ShieldCheck, AlertCircle, RotateCw
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';
import EmptyState from '@/components/shared/EmptyState';
import { cn } from '@/lib/utils';
import { safeFormatDate } from '@/lib/dateUtils';
import OnboardingFormDialog from '@/components/onboarding/OnboardingFormDialog';
import { useConfirm } from '@/lib/ConfirmContext';
import { useCurrency } from '@/lib/CurrencyContext';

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

const DOC_CATEGORIES = [
  'Government ID', 'Passport', 'Proof of Address', 'Bank Statement',
  'Tax Return', 'Source of Funds', 'Corporate Docs', 'Other',
];

const KYC_CHECKLIST_ITEMS = [
  { key: 'identity_verified', label: 'Identity verified' },
  { key: 'proof_of_address', label: 'Proof of address' },
  { key: 'aml_screening', label: 'AML screening passed' },
  { key: 'source_of_funds', label: 'Source of funds verified' },
  { key: 'contract_signed', label: 'Contract signed' },
  { key: 'account_provisioned', label: 'Account provisioned' },
];

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx', 'ods', 'csv']);
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.spreadsheet',
  'text/csv',
  'application/csv',
]);

function isAllowedFile(file) {
  const ext = String(file.name || '').split('.').pop()?.toLowerCase() || '';
  if (file.type && ALLOWED_MIME_TYPES.has(file.type)) return true;
  if (ext && ALLOWED_EXTENSIONS.has(ext)) return true;
  return false;
}

function getFileIcon(type) {
  if (!type) return File;
  if (type.startsWith('image/')) return FileImage;
  if (type.includes('spreadsheet') || type.includes('excel') || type.includes('csv')) return FileSpreadsheet;
  return FileText;
}

function formatBytes(bytes) {
  if (bytes == null || Number.isNaN(Number(bytes))) return '';
  const num = Number(bytes);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

export default function OnboardingDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fileInputRef = useRef();
  const { formatMoney } = useCurrency();
  const confirm = useConfirm();
  const [editOpen, setEditOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadCategory, setUploadCategory] = useState('Other');
  const [dragOver, setDragOver] = useState(false);

  const { data: client, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['onboarding-client', id],
    queryFn: async () => {
      const all = await crmClient.entities.OnboardingClient.list();
      return all.find((c) => c.id === id) || null;
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload) => {
      const clean = { ...payload };
      delete clean.__toastTitle;
      delete clean.__toastDesc;
      return crmClient.entities.OnboardingClient.update(id, clean);
    },
    onSuccess: (_result, variables) => {
      qc.invalidateQueries({ queryKey: ['onboarding-client', id] });
      qc.invalidateQueries({ queryKey: ['onboarding'] });
      setEditOpen(false);
      if (variables?.__toastTitle) {
        toast({ title: variables.__toastTitle, description: variables.__toastDesc });
      }
    },
    onError: (e) => toast({ title: 'Update failed', description: e.message, variant: 'destructive' }),
  });

  const saveClient = (patch, toastTitle, toastDesc) => {
    const cleanPatch = { ...patch };
    delete cleanPatch.__toastTitle;
    delete cleanPatch.__toastDesc;
    return crmClient.entities.OnboardingClient.update(id, cleanPatch).then(() => {
      qc.invalidateQueries({ queryKey: ['onboarding-client', id] });
      qc.invalidateQueries({ queryKey: ['onboarding'] });
      if (toastTitle) toast({ title: toastTitle, description: toastDesc });
    }).catch((e) => {
      toast({ title: 'Update failed', description: e.message, variant: 'destructive' });
    });
  };

  const deleteMutation = useMutation({
    mutationFn: () => crmClient.entities.OnboardingClient.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['onboarding'] });
      toast({ title: 'Client deleted' });
      navigate('/onboarding');
    },
    onError: (e) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const handleUploadFile = async (file) => {
    if (!file || !client) return;

    if (!isAllowedFile(file)) {
      toast({
        title: 'Unsupported file type',
        description: 'Please upload a PDF, JPG, PNG, Word (.doc/.docx), ODS, or CSV file.',
        variant: 'destructive',
      });
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      toast({
        title: 'File too large',
        description: `Maximum allowed file size is 5 MB (selected file is ${formatBytes(file.size)}).`,
        variant: 'destructive',
      });
      return;
    }

    setUploading(true);
    try {
      const { fileUrl } = await crmClient.files.upload(file);
      const newFile = {
        name: file.name,
        url: fileUrl,
        type: file.type,
        size: file.size,
        uploaded_at: new Date().toISOString(),
        category: uploadCategory,
      };
      const existingFiles = client.uploaded_files || [];
      const updatedFiles = [...existingFiles, newFile];
      await crmClient.entities.OnboardingClient.update(id, {
        ...client,
        uploaded_files: updatedFiles,
        documents_uploaded: updatedFiles.length,
      });
      qc.invalidateQueries({ queryKey: ['onboarding-client', id] });
      qc.invalidateQueries({ queryKey: ['onboarding'] });
      toast({ title: 'Document uploaded', description: `${file.name} added under ${uploadCategory}.` });
    } catch (e) {
      toast({
        title: 'Upload failed',
        description: e?.message || 'The document could not be uploaded.',
        variant: 'destructive',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleFileInput = (e) => {
    const file = e.target.files?.[0];
    if (file) handleUploadFile(file);
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleUploadFile(file);
  };

  const handleDeleteFile = async (file) => {
    if (!client) return;
    const confirmed = await confirm({
      title: 'Delete document?',
      description: `Remove "${file.name}" from this client's onboarding files?`,
      confirmLabel: 'Delete document',
      destructive: true,
    });
    if (!confirmed) return;

    const updatedFiles = (client.uploaded_files || []).filter((f) => f.url !== file.url);
    await saveClient(
      {
        ...client,
        uploaded_files: updatedFiles,
        documents_uploaded: updatedFiles.length,
      },
      'Document removed',
      `${file.name} has been deleted.`
    );
  };

  const handleSelectStage = async (targetStage) => {
    if (!client || client.onboarding_stage === targetStage) return;
    const confirmed = await confirm({
      title: 'Update onboarding stage?',
      description: `Move ${client.client_name} to "${stageLabels[targetStage]}"?`,
      confirmLabel: `Move to ${stageLabels[targetStage]}`,
    });
    if (!confirmed) return;
    await saveClient(
      { ...client, onboarding_stage: targetStage },
      'Stage updated',
      `Moved to ${stageLabels[targetStage]}.`
    );
  };

  const handleAdvanceStage = () => {
    if (!client) return;
    const idx = stageOrder.indexOf(client.onboarding_stage);
    const next = stageOrder[idx + 1];
    if (next) {
      saveClient(
        { ...client, onboarding_stage: next },
        'Stage updated',
        `Advanced to ${stageLabels[next]}.`
      );
    }
  };

  const handleToggleChecklist = (key, checked) => {
    if (!client) return;
    const currentChecklist = client.kyc_checklist || {};
    const updatedChecklist = { ...currentChecklist, [key]: Boolean(checked) };
    saveClient({
      ...client,
      kyc_checklist: updatedChecklist,
    });
  };

  if (isLoading) return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading onboarding client">
      <div className="flex justify-between">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-8 w-64" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="space-y-4">
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
        <div className="lg:col-span-2 space-y-4">
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );

  if (isError) return (
    <div className="bg-card rounded-xl border border-destructive/30 p-8 text-center">
      <AlertCircle className="w-8 h-8 text-destructive mx-auto mb-3" />
      <h3 className="text-base font-semibold text-foreground mb-1">Could not load client</h3>
      <p className="text-sm text-muted-foreground mb-4">{error?.message || 'An unexpected error occurred.'}</p>
      <div className="flex items-center justify-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
          <RotateCw className="w-4 h-4 mr-1.5" />Retry
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => navigate('/onboarding')}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />Back to Onboarding
        </Button>
      </div>
    </div>
  );

  if (!client) return (
    <EmptyState
      icon={UserPlus}
      title="Client not found"
      description="This onboarding record may have been deleted or the link is no longer valid."
      actionLabel="Back to Onboarding"
      onAction={() => navigate('/onboarding')}
    />
  );

  const stageIndex = Math.max(0, stageOrder.indexOf(client.onboarding_stage));
  const overallProgress = Math.round(((stageIndex + 1) / stageOrder.length) * 100);
  const uploadedFiles = client.uploaded_files || [];
  const requiredDocs = client.documents_required || 5;
  const docProgress = Math.min(100, Math.round((uploadedFiles.length / requiredDocs) * 100));
  const checklist = client.kyc_checklist || {};
  const checklistDoneCount = KYC_CHECKLIST_ITEMS.filter((item) => Boolean(checklist[item.key])).length;
  const checklistProgress = Math.round((checklistDoneCount / KYC_CHECKLIST_ITEMS.length) * 100);
  const hasFinancialProfile = client.investment_amount != null || Boolean(client.source_of_funds) || Boolean(client.risk_profile);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link to="/onboarding" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back to Onboarding
        </Link>
        <div className="flex flex-wrap gap-2">
          {client.onboarding_stage !== 'completed' && (
            <Button type="button" size="sm" variant="outline" onClick={handleAdvanceStage} disabled={updateMutation.isPending}>
              <ChevronRight className="w-4 h-4 mr-1" />Advance Stage
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => setEditOpen(true)}>
            <Pencil className="w-4 h-4 mr-1" />Edit
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={async () => {
              const confirmed = await confirm({
                title: 'Delete onboarding client?',
                description: 'This permanently removes the client and their onboarding progress.',
                confirmLabel: 'Delete client',
                destructive: true,
              });
              if (confirmed) deleteMutation.mutate();
            }}
          >
            <Trash2 className="w-4 h-4 mr-1" />Delete
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* LEFT COL */}
        <div className="space-y-4">
          {/* Profile */}
          <div className="bg-card rounded-xl border border-border p-6">
            <div className="flex items-center gap-4 mb-5">
              <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center text-xl font-bold text-primary flex-shrink-0">
                {client.client_name?.trim()?.[0]?.toUpperCase() || '?'}
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-card-foreground truncate">{client.client_name}</h1>
                <p className="text-sm text-muted-foreground truncate">{client.company || 'Individual'}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mb-5">
              <Badge variant="outline" className="text-[11px] bg-primary/10 text-primary border-primary/25">
                {stageLabels[client.onboarding_stage] || client.onboarding_stage}
              </Badge>
              <Badge variant="outline" className={cn('text-[11px] capitalize', kycColors[client.kyc_status])}>
                KYC: {client.kyc_status?.replace(/_/g, ' ') || 'pending'}
              </Badge>
              <Badge variant="outline" className={cn('text-[11px] capitalize', priorityColors[client.priority])}>
                {client.priority || 'medium'} priority
              </Badge>
            </div>

            <div className="space-y-3 text-sm">
              {client.email && (
                <a href={`mailto:${client.email}`} className="flex items-center gap-3 text-muted-foreground hover:text-foreground transition-colors group">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center group-hover:bg-primary/10 flex-shrink-0">
                    <Mail className="w-3.5 h-3.5" />
                  </div>
                  <span className="truncate">{client.email}</span>
                </a>
              )}
              {client.phone && (
                <a href={`tel:${client.phone}`} className="flex items-center gap-3 text-muted-foreground hover:text-foreground transition-colors group">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center group-hover:bg-primary/10 flex-shrink-0">
                    <Phone className="w-3.5 h-3.5" />
                  </div>
                  <span>{client.phone}</span>
                </a>
              )}
              {client.assigned_to && (
                <div className="flex items-center gap-3 text-muted-foreground">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                    <User className="w-3.5 h-3.5" />
                  </div>
                  <span>Assigned to {client.assigned_to}</span>
                </div>
              )}
              {client.nationality && (
                <div className="flex items-center gap-3 text-muted-foreground">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                    <Globe className="w-3.5 h-3.5" />
                  </div>
                  <span>{client.nationality}</span>
                </div>
              )}
              {client.date_of_birth && (
                <div className="flex items-center gap-3 text-muted-foreground">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                    <Calendar className="w-3.5 h-3.5" />
                  </div>
                  <span>DOB: {safeFormatDate(client.date_of_birth, 'MMM d, yyyy')}</span>
                </div>
              )}
              {client.id_number && (
                <div className="flex items-center gap-3 text-muted-foreground">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                    <Shield className="w-3.5 h-3.5" />
                  </div>
                  <span>ID: {client.id_number}</span>
                </div>
              )}
              {client.target_completion_date && (
                <div className="flex items-center gap-3 text-muted-foreground">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                    <Clock className="w-3.5 h-3.5" />
                  </div>
                  <span>Target: {safeFormatDate(client.target_completion_date, 'MMM d, yyyy')}</span>
                </div>
              )}
            </div>

            {client.notes && (
              <div className="mt-5 pt-4 border-t border-border">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                  <StickyNote className="w-3.5 h-3.5" />Notes
                </p>
                <p className="text-sm text-card-foreground leading-relaxed whitespace-pre-wrap">{client.notes}</p>
              </div>
            )}
          </div>

          {/* Financial Profile */}
          {hasFinancialProfile && (
            <div className="bg-card rounded-xl border border-border p-5">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-4">Financial Profile</h3>
              <div className="space-y-3">
                {client.investment_amount != null && (
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground flex items-center gap-2">
                      <DollarSign className="w-3.5 h-3.5" />Investment Amount
                    </span>
                    <span className="text-sm font-bold text-card-foreground">{formatMoney(client.investment_amount)}</span>
                  </div>
                )}
                {client.risk_profile && (
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">Risk Profile</span>
                    <span className="text-sm font-semibold text-card-foreground capitalize">{client.risk_profile}</span>
                  </div>
                )}
                {client.source_of_funds && (
                  <div>
                    <span className="text-sm text-muted-foreground block mb-1">Source of Funds</span>
                    <span className="text-sm text-card-foreground">{client.source_of_funds}</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COL */}
        <div className="lg:col-span-2 space-y-4">
          {/* Interactive Stage Progress */}
          <div className="bg-card rounded-xl border border-border p-5">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-sm font-semibold text-card-foreground">Onboarding Progress</h3>
              <span className="text-sm font-bold text-primary">{overallProgress}%</span>
            </div>
            <p className="text-xs text-muted-foreground mb-5">Click any stage below to update the client&apos;s progress.</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-y-4 gap-x-2 mb-1" role="group" aria-label="Onboarding stages">
              {stageOrder.map((stage, i) => {
                const isDone = stageIndex > i;
                const isCurrent = stageIndex === i;
                const prevDone = stageIndex >= i;
                return (
                  <button
                    key={stage}
                    type="button"
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={() => handleSelectStage(stage)}
                    className="relative flex flex-col items-center min-w-0 px-1 py-2 rounded-lg group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:bg-muted/40 transition-colors"
                  >
                    {i > 0 && (
                      <div
                        aria-hidden="true"
                        className={cn(
                          'hidden lg:block absolute top-6 left-0 w-1/2 h-0.5 -translate-y-1/2',
                          prevDone ? 'bg-emerald-600' : 'bg-border'
                        )}
                      />
                    )}
                    {i < stageOrder.length - 1 && (
                      <div
                        aria-hidden="true"
                        className={cn(
                          'hidden lg:block absolute top-6 right-0 w-1/2 h-0.5 -translate-y-1/2',
                          isDone ? 'bg-emerald-600' : 'bg-border'
                        )}
                      />
                    )}
                    <div
                      className={cn(
                        'relative z-10 w-8 h-8 rounded-full flex items-center justify-center border-2 transition-all group-hover:scale-105',
                        isDone
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : isCurrent
                            ? 'bg-primary border-primary text-primary-foreground'
                            : 'bg-background border-border text-muted-foreground group-hover:border-primary/50'
                      )}
                    >
                      {isDone ? <CheckCircle2 className="w-4 h-4" /> : <span className="text-xs font-bold">{i + 1}</span>}
                    </div>
                    <span
                      className={cn(
                        'text-[11px] mt-1.5 font-medium text-center leading-tight break-words w-full',
                        isCurrent
                          ? 'text-primary'
                          : isDone
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-muted-foreground group-hover:text-foreground'
                      )}
                    >
                      {stageLabels[stage]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* KYC Checklist */}
          <div className="bg-card rounded-xl border border-border p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-semibold text-card-foreground">KYC Checklist</h3>
              </div>
              <span className="text-xs font-semibold text-muted-foreground">
                {checklistDoneCount}/{KYC_CHECKLIST_ITEMS.length} completed ({checklistProgress}%)
              </span>
            </div>
            <Progress value={checklistProgress} className="h-1.5 mb-4" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {KYC_CHECKLIST_ITEMS.map((item) => {
                const checked = Boolean(checklist[item.key]);
                const checkboxId = `kyc-${id}-${item.key}`;
                return (
                  <label
                    key={item.key}
                    htmlFor={checkboxId}
                    className={cn(
                      'flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors',
                      checked
                        ? 'bg-emerald-500/5 border-emerald-500/30 text-card-foreground'
                        : 'bg-muted/20 border-border hover:bg-muted/40 text-card-foreground'
                    )}
                  >
                    <Checkbox
                      id={checkboxId}
                      checked={checked}
                      onCheckedChange={(value) => handleToggleChecklist(item.key, value)}
                    />
                    <span className={cn('text-sm', checked && 'line-through text-muted-foreground')}>
                      {item.label}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Document Upload */}
          <div className="bg-card rounded-xl border border-border p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-semibold text-card-foreground">Documents</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {uploadedFiles.length} of {requiredDocs} required documents uploaded
                </p>
              </div>
              <span className="text-sm font-bold text-card-foreground">{docProgress}%</span>
            </div>
            <Progress value={docProgress} className="h-2 mb-5" />

            <div className="mb-4">
              <fieldset className="mb-3">
                <legend className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                  Document Category
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {DOC_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setUploadCategory(cat)}
                      aria-pressed={uploadCategory === cat}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-xs font-medium border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        uploadCategory === cat
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-muted text-muted-foreground border-transparent hover:border-border'
                      )}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </fieldset>

              <div
                className={cn(
                  'border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  dragOver ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50 hover:bg-muted/30'
                )}
                role="button"
                tabIndex={0}
                aria-label={`Upload ${uploadCategory} document`}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onClick={() => !uploading && fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={handleFileInput}
                  accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.ods,.csv"
                />
                {uploading ? (
                  <div className="flex flex-col items-center gap-2">
                    <Loader2 className="w-8 h-8 text-primary animate-spin" />
                    <p className="text-sm text-muted-foreground">Uploading document...</p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                      <Upload className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-card-foreground">Drop file here or click to upload</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        PDF, JPG, PNG, Word, ODS, CSV (max 5 MB) — as{' '}
                        <span className="font-semibold text-primary">{uploadCategory}</span>
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {uploadedFiles.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Uploaded Files</p>
                {uploadedFiles.map((file, i) => {
                  const Icon = getFileIcon(file.type);
                  return (
                    <div
                      key={file.url || i}
                      className="flex items-center gap-3 p-3 rounded-lg bg-muted/30 border border-border hover:bg-muted/50 transition-colors group"
                    >
                      <div className="w-9 h-9 rounded-lg bg-card border border-border flex items-center justify-center flex-shrink-0">
                        <Icon className="w-[18px] h-[18px] text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-card-foreground truncate">{file.name}</p>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full">
                            {file.category || 'Other'}
                          </span>
                          {file.size != null && (
                            <span className="text-[10px] text-muted-foreground">{formatBytes(file.size)}</span>
                          )}
                          {file.uploaded_at && (
                            <span className="text-[10px] text-muted-foreground">
                              {safeFormatDate(file.uploaded_at, 'MMM d, yyyy')}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                        <a
                          href={file.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          download={file.name}
                          aria-label={`Download ${file.name}`}
                          className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }), 'h-7 w-7')}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          aria-label={`Remove ${file.name}`}
                          onClick={() => handleDeleteFile(file)}
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-4 text-sm text-muted-foreground">No documents uploaded yet.</div>
            )}
          </div>
        </div>
      </div>

      <OnboardingFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        client={client}
        isSaving={updateMutation.isPending}
        onSave={(data) =>
          updateMutation.mutate({ ...data, __toastTitle: 'Client updated' })
        }
      />
    </div>
  );
}
