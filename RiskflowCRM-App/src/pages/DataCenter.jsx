import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  BrainCircuit,
  Copy,
  DatabaseZap,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  SendToBack,
  TableProperties,
  Upload,
} from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import Pagination, { paginate } from '@/components/shared/Pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { crmClient } from '@/api/crmClient';
import {
  DATASETS,
  IMPORT_TARGETS,
  collectColumns,
  exportRowsToCsv,
  exportRowsToOds,
  exportRowsToPdf,
  generateCsvTemplate,
  getDatasetByKey,
  importRowsToDataset,
  parseSpreadsheetFile,
} from '@/lib/dataPortability';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/use-toast';

const TEMPLATES_SUPPORTED = new Set([
  'contacts',
  'deals',
  'risks',
  'products',
  'sales',
  'suppliers',
  'purchaseOrders',
  'expenses',
  'quotes',
  'salesOrders',
  'payments',
  'users',
  'approvals',
  'audit',
]);

function StatBlock({ label, value, note }) {
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">{label}</p>
      <div className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-card-foreground break-words">{value}</div>
      <p className="mt-1 text-sm text-muted-foreground truncate">{note}</p>
    </div>
  );
}

function PreviewSkeleton() {
  return (
    <div className="space-y-2 p-3" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading dataset</span>
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} className="h-8 w-full rounded-lg" />
      ))}
    </div>
  );
}

const findFieldValue = (row, aliases) => {
  const entries = Object.entries(row || {});
  const wanted = aliases.map((k) => k.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const hit = entries.find(([key]) => wanted.includes(String(key).toLowerCase().replace(/[^a-z0-9]/g, '')));
  return hit ? String(hit[1] ?? '').trim() : '';
};

export default function DataCenter() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef(null);

  const [datasetKey, setDatasetKey] = useState('contacts');
  const [datasetPage, setDatasetPage] = useState(1);

  const [importTargetKey, setImportTargetKey] = useState('contacts');
  const [importPreview, setImportPreview] = useState(null);
  const [importPage, setImportPage] = useState(1);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);

  const activeDataset = getDatasetByKey(datasetKey);
  const datasetQuery = useQuery({
    queryKey: ['data-center', datasetKey],
    queryFn: () => activeDataset.fetcher(),
  });
  const rows = useMemo(() => datasetQuery.data ?? [], [datasetQuery.data]);
  const rowsLoading = datasetQuery.isPending;
  const isFetching = datasetQuery.isFetching;

  // Existing datasets for duplicate detection when previewing imports
  const existingContactsQuery = useQuery({
    queryKey: ['contacts'],
    queryFn: () => crmClient.entities.Contact.list(),
    enabled: Boolean(importPreview?.rows?.length) && importTargetKey === 'contacts',
  });
  const existingProductsQuery = useQuery({
    queryKey: ['products'],
    queryFn: () => crmClient.products.list(),
    enabled: Boolean(importPreview?.rows?.length) && importTargetKey === 'products',
  });
  const existingSuppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => crmClient.suppliers.list(),
    enabled: Boolean(importPreview?.rows?.length) && importTargetKey === 'suppliers',
  });

  useEffect(() => { setDatasetPage(1); }, [datasetKey]);
  useEffect(() => { setImportPage(1); }, [importPreview]);

  const previewColumns = useMemo(() => collectColumns(rows).slice(0, 8), [rows]);
  const pagedDatasetRows = useMemo(() => paginate(rows, datasetPage, 15), [rows, datasetPage]);

  const importRows = useMemo(() => importPreview?.rows ?? [], [importPreview]);
  const importColumns = useMemo(() => collectColumns(importRows), [importRows]);
  const pagedImportRows = useMemo(() => paginate(importRows, importPage, 15), [importRows, importPage]);

  // Duplicate detection notice
  const duplicateSummary = useMemo(() => {
    if (!importRows.length) return null;

    if (importTargetKey === 'contacts') {
      const existingEmails = new Set(
        (existingContactsQuery.data ?? [])
          .map((c) => String(c.email || '').trim().toLowerCase())
          .filter(Boolean)
      );
      const seenInFile = new Set();
      let existingMatches = 0;
      let inFileDupes = 0;

      importRows.forEach((row) => {
        const email = findFieldValue(row, ['email', 'email address']).toLowerCase();
        if (!email) return;
        if (existingEmails.has(email)) existingMatches += 1;
        if (seenInFile.has(email)) inFileDupes += 1;
        seenInFile.add(email);
      });

      if (existingMatches || inFileDupes) {
        return { field: 'email', existingMatches, inFileDupes };
      }
    }

    if (importTargetKey === 'products') {
      const existingSkus = new Set(
        (existingProductsQuery.data ?? [])
          .map((p) => String(p.sku || '').trim().toLowerCase())
          .filter(Boolean)
      );
      const seenInFile = new Set();
      let existingMatches = 0;
      let inFileDupes = 0;

      importRows.forEach((row) => {
        const sku = findFieldValue(row, ['sku', 'code', 'item code']).toLowerCase();
        if (!sku) return;
        if (existingSkus.has(sku)) existingMatches += 1;
        if (seenInFile.has(sku)) inFileDupes += 1;
        seenInFile.add(sku);
      });

      if (existingMatches || inFileDupes) {
        return { field: 'SKU', existingMatches, inFileDupes };
      }
    }

    if (importTargetKey === 'suppliers') {
      const existingEmails = new Set(
        (existingSuppliersQuery.data ?? [])
          .map((s) => String(s.email || '').trim().toLowerCase())
          .filter(Boolean)
      );
      const seenInFile = new Set();
      let existingMatches = 0;
      let inFileDupes = 0;

      importRows.forEach((row) => {
        const email = findFieldValue(row, ['email', 'email address']).toLowerCase();
        if (!email) return;
        if (existingEmails.has(email)) existingMatches += 1;
        if (seenInFile.has(email)) inFileDupes += 1;
        seenInFile.add(email);
      });

      if (existingMatches || inFileDupes) {
        return { field: 'email', existingMatches, inFileDupes };
      }
    }

    return null;
  }, [importRows, importTargetKey, existingContactsQuery.data, existingProductsQuery.data, existingSuppliersQuery.data]);

  const processFile = async (file) => {
    if (!file) return;
    try {
      const preview = await parseSpreadsheetFile(file);
      setImportPreview({
        ...preview,
        fileName: file.name,
      });
      setImportResult(null);
      toast({
        title: 'Spreadsheet loaded',
        description: `Parsed ${preview.rows.length} rows from ${file.name}.`,
      });
    } catch (error) {
      toast({
        title: 'Import preview failed',
        description: error.message || 'Could not read the spreadsheet file.',
        variant: 'destructive',
      });
    }
  };

  const handleFileInput = async (event) => {
    const file = event.target.files?.[0];
    await processFile(file);
    event.target.value = '';
  };

  const handleDrop = async (event) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer?.files?.[0];
    await processFile(file);
  };

  const handleDownloadTemplate = (key) => {
    try {
      const csv = generateCsvTemplate(key);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${key}-template.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast({ title: 'Template downloaded', description: `Blank CSV template saved as ${key}-template.csv.` });
    } catch (error) {
      toast({ title: 'Template unavailable', description: error.message, variant: 'destructive' });
    }
  };

  const handleImportRows = async () => {
    if (!importRows.length) {
      toast({ title: 'No rows to import', description: 'Upload a CSV or ODS file first.' });
      return;
    }

    setIsImporting(true);
    try {
      const result = await importRowsToDataset(importTargetKey, importRows);
      setImportResult(result);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['data-center'] }),
        ...(result.analysisOnly ? [] : [queryClient.invalidateQueries({ queryKey: [importTargetKey] })]),
      ]);
      const skippedNote = result.skipped ? ` ${result.skipped} blank rows skipped.` : '';
      toast({
        title: result.analysisOnly ? 'Ready for analysis' : `${result.imported} rows imported`,
        description: result.analysisOnly
          ? 'No workspace records were changed.'
          : result.failed
            ? `${result.failed} rows need review.${skippedNote}`
            : `Imported into ${result.target.label}.${skippedNote}`,
        variant: result.analysisOnly || result.imported ? 'default' : 'destructive',
      });
    } catch (error) {
      toast({ title: 'Import failed', description: error.message || 'Could not import rows.', variant: 'destructive' });
    } finally {
      setIsImporting(false);
    }
  };

  const copyAiAnalysisPrompt = async () => {
    const columns = importColumns.join(', ') || 'No columns detected';
    const sample = JSON.stringify(importRows.slice(0, 5), null, 2);
    const prompt = [
      'Analyse this uploaded business spreadsheet for RiskFlow CRM.',
      'Find data quality issues, missing fields, duplicate records, inventory risks, sales trends, report insights, customer follow-up ideas, and useful import mapping suggestions.',
      `Columns: ${columns}`,
      `Sample rows: ${sample}`,
    ].join('\n\n');
    try {
      await navigator.clipboard.writeText(prompt);
      toast({ title: 'AI prompt copied', description: 'Open the AI Assistant and paste it for spreadsheet analysis.' });
    } catch (error) {
      toast({ title: 'Copy failed', description: error?.message || 'Clipboard access was blocked. Try again from a secure page.', variant: 'destructive' });
    }
  };

  const handleAskAiAboutDataset = () => {
    window.dispatchEvent(new CustomEvent('riskflow:open-ai'));
    toast({
      title: 'AI Assistant opened',
      description: `Ask about your "${activeDataset.label}" dataset (${rows.length} rows) or paste your copied import prompt.`,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Center"
        subtitle="One hub for importing, exporting, and analysing contacts, reports, inventory, sales, finance, and external CSV/ODS files."
        actions={
          <Button variant="outline" onClick={handleAskAiAboutDataset}>
            <BrainCircuit className="mr-2 h-4 w-4" />
            Ask AI about this dataset
          </Button>
        }
      />

      {datasetQuery.isError && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3" role="alert">
          <div className="flex items-start gap-2.5 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <div>
              <p className="font-semibold">Failed to load {activeDataset.label}</p>
              <p className="text-xs opacity-90">{datasetQuery.error?.message || 'Please try again.'}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => datasetQuery.refetch()} className="shrink-0">
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />Retry
          </Button>
        </div>
      )}

      <section className="grid gap-4 lg:grid-cols-3">
        <StatBlock label="Active Dataset" value={activeDataset.label} note="Choose any workspace table to export." />
        <StatBlock
          label="Live Rows"
          value={rowsLoading ? <Skeleton className="h-8 w-20" /> : rows.length.toLocaleString()}
          note={isFetching ? 'Refreshing now' : 'Current records available'}
        />
        <StatBlock
          label="Import Preview"
          value={importRows.length.toLocaleString()}
          note={importPreview ? importPreview.fileName : 'No spreadsheet loaded'}
        />
      </section>

      <section className="grid grid-cols-1 2xl:grid-cols-2 gap-5">
        {/* Export Hub */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <DatabaseZap className="h-4 w-4 text-primary shrink-0" />
              <h3 className="text-sm font-semibold text-card-foreground">Import / Export Hub</h3>
            </div>
            {TEMPLATES_SUPPORTED.has(datasetKey) && (
              <Button variant="ghost" size="sm" className="h-8 text-xs shrink-0" onClick={() => handleDownloadTemplate(datasetKey)}>
                <FileDown className="mr-1.5 h-3.5 w-3.5" />
                Blank CSV Template
              </Button>
            )}
          </div>

          <div className="mt-4 grid gap-4">
            <div>
              <label htmlFor="dc-export-dataset" className="text-sm font-medium text-foreground">Export Dataset</label>
              <select
                id="dc-export-dataset"
                value={datasetKey}
                onChange={(event) => setDatasetKey(event.target.value)}
                className="mt-2 flex h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {DATASETS.map((dataset) => (
                  <option key={dataset.key} value={dataset.key}>{dataset.label}</option>
                ))}
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Button
                variant="outline"
                className="rounded-xl"
                disabled={rowsLoading}
                onClick={() => exportRowsToCsv(rows, activeDataset.label.toLowerCase().replace(/\s+/g, '-'))}
              >
                <Download className="mr-2 h-4 w-4" />
                CSV
              </Button>
              <Button
                variant="outline"
                className="rounded-xl"
                disabled={rowsLoading}
                onClick={() => exportRowsToOds(rows, activeDataset.label.toLowerCase().replace(/\s+/g, '-'))}
              >
                <FileSpreadsheet className="mr-2 h-4 w-4" />
                ODS
              </Button>
              <Button
                variant="outline"
                className="rounded-xl"
                disabled={rowsLoading}
                onClick={() => exportRowsToPdf({
                  rows,
                  label: activeDataset.label.toLowerCase().replace(/\s+/g, '-'),
                  title: activeDataset.label,
                  subtitle: 'Exported from RiskFlow Data Center',
                })}
              >
                <FileText className="mr-2 h-4 w-4" />
                PDF
              </Button>
            </div>

            <div className="min-w-0 rounded-2xl border border-border bg-muted/30 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <TableProperties className="h-4 w-4 text-muted-foreground shrink-0" />
                  <p className="text-sm font-semibold text-card-foreground">Dataset Preview</p>
                </div>
                <span className="text-xs text-muted-foreground shrink-0">{rows.length.toLocaleString()} rows</span>
              </div>
              <div className="h-[340px] overflow-auto px-2 pb-2">
                <div className="min-w-[680px]">
                  {rowsLoading ? <PreviewSkeleton /> : rows.length ? (
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 bg-muted/90 backdrop-blur-sm">
                        <tr className="border-b border-border">
                          {previewColumns.map((column) => (
                            <th key={column} className="px-3 py-2 font-semibold text-muted-foreground text-xs uppercase tracking-wider">
                              {column}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {pagedDatasetRows.map((row, rowIndex) => (
                          <tr key={row.id || rowIndex} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                            {previewColumns.map((column) => (
                              <td key={column} className="px-3 py-2 text-card-foreground max-w-[220px] truncate">
                                {String(row[column] ?? '')}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="py-16 text-center text-sm text-muted-foreground">No records available for this dataset.</div>
                  )}
                </div>
              </div>
              {rows.length > 0 && (
                <Pagination page={datasetPage} total={rows.length} pageSize={15} onPageChange={setDatasetPage} label="rows" />
              )}
            </div>
          </div>
        </motion.div>

        {/* Spreadsheet Import Studio */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Upload className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h3 className="text-sm font-semibold text-card-foreground">Spreadsheet Import Studio</h3>
            </div>
            {TEMPLATES_SUPPORTED.has(importTargetKey) && (
              <Button variant="ghost" size="sm" className="h-8 text-xs shrink-0" onClick={() => handleDownloadTemplate(importTargetKey)}>
                <FileDown className="mr-1.5 h-3.5 w-3.5" />
                {IMPORT_TARGETS.find((t) => t.key === importTargetKey)?.label || importTargetKey} Template
              </Button>
            )}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Upload <strong>CSV</strong> or <strong>ODS</strong> files, preview detected rows, check for duplicates, and import into supported workspace tables. Excel users can export their sheet as CSV or ODS first.
          </p>

          <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_220px]">
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={cn(
                'flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border-2 border-dashed px-4 py-5 transition-colors',
                isDragging
                  ? 'border-primary bg-primary/10'
                  : 'border-border bg-muted/30 hover:bg-muted/50'
              )}
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-card-foreground">
                  {isDragging ? 'Drop your CSV or ODS file here' : 'Drag & drop CSV / ODS file'}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Supports contacts, products, deals, sales, suppliers, expenses, quotes, or analysis-only reports.
                </p>
              </div>
              <Input
                ref={fileInputRef}
                type="file"
                accept=".csv,.ods"
                className="hidden"
                onChange={handleFileInput}
                aria-label="Upload CSV or ODS file"
              />
              <Button
                type="button"
                className="rounded-xl shrink-0"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="mr-2 h-4 w-4" />
                Choose File
              </Button>
            </div>
            <div>
              <label htmlFor="dc-import-target" className="text-sm font-medium text-foreground">Import Into</label>
              <select
                id="dc-import-target"
                value={importTargetKey}
                onChange={(event) => setImportTargetKey(event.target.value)}
                className="mt-2 flex h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {IMPORT_TARGETS.map((target) => (
                  <option key={target.key} value={target.key}>{target.label}</option>
                ))}
              </select>
            </div>
          </div>

          {duplicateSummary && (
            <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2" role="status">
              <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <div>
                <p className="font-semibold">Potential duplicates detected (matching {duplicateSummary.field})</p>
                <p className="mt-0.5">
                  {duplicateSummary.existingMatches > 0 && `${duplicateSummary.existingMatches} row(s) match existing records. `}
                  {duplicateSummary.inFileDupes > 0 && `${duplicateSummary.inFileDupes} duplicate ${duplicateSummary.field}(s) appear inside this file. `}
                  Review carefully before importing.
                </p>
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button onClick={handleImportRows} disabled={!importRows.length || isImporting} className="rounded-xl">
              <SendToBack className="mr-2 h-4 w-4" />
              {isImporting ? 'Processing...' : importTargetKey === 'analysis' ? 'Mark For Analysis' : 'Import Rows'}
            </Button>
            {importResult && (
              <p className="text-sm text-muted-foreground">
                {importResult.analysisOnly
                  ? 'Analysis only; no records changed.'
                  : `Imported ${importResult.imported}; needs review ${importResult.failed}${importResult.skipped ? `; blank skipped ${importResult.skipped}` : ''}.`}
              </p>
            )}
          </div>

          {importRows.length > 0 && (
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <Button variant="outline" className="rounded-xl" onClick={() => exportRowsToCsv(importRows, `${importPreview.fileName || 'uploaded-data'}-cleaned`)}>
                <Download className="mr-2 h-4 w-4" />Export Upload CSV
              </Button>
              <Button variant="outline" className="rounded-xl" onClick={() => exportRowsToOds(importRows, `${importPreview.fileName || 'uploaded-data'}-cleaned`)}>
                <FileSpreadsheet className="mr-2 h-4 w-4" />Export Upload ODS
              </Button>
              <Button variant="outline" className="rounded-xl" onClick={() => exportRowsToPdf({ rows: importRows, label: `${importPreview.fileName || 'uploaded-data'}-report`, title: 'Uploaded Data Analysis', subtitle: 'Generated from RiskFlow Data Center' })}>
                <FileText className="mr-2 h-4 w-4" />Export Upload PDF
              </Button>
            </div>
          )}

          {importResult?.errors?.length > 0 && (
            <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              <p className="font-semibold">Rows needing review</p>
              <p className="mt-1">
                {importResult.errors.slice(0, 5).map((error) => `Row ${error.row}: ${error.message}`).join(' | ')}
                {importResult.errors.length > 5 ? ` | ${importResult.errors.length - 5} more` : ''}
              </p>
            </div>
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <StatBlock label="Rows" value={importRows.length.toLocaleString()} note="Parsed from sheet" />
            <StatBlock label="Columns" value={importColumns.length.toLocaleString()} note="Detected headers" />
            <StatBlock label="Sheet" value={importPreview?.sheetName || '-'} note={importPreview?.fileName || 'No file loaded'} />
          </div>

          <div className="mt-4 min-w-0 rounded-2xl border border-border bg-muted/30 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-2">
              <div className="flex items-center gap-2 min-w-0">
                <BarChart3 className="h-4 w-4 text-muted-foreground shrink-0" />
                <p className="text-sm font-semibold text-card-foreground">Preview Table</p>
              </div>
              <span className="text-xs text-muted-foreground shrink-0">{importRows.length.toLocaleString()} rows</span>
            </div>
            <div className="h-[300px] overflow-auto px-2 pb-2">
              <div className="min-w-[680px]">
                {importRows.length ? (
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-muted/90 backdrop-blur-sm">
                      <tr className="border-b border-border">
                        {importColumns.map((column) => (
                          <th key={column} className="px-3 py-2 font-semibold text-muted-foreground text-xs uppercase tracking-wider">
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pagedImportRows.map((row, rowIndex) => (
                        <tr key={rowIndex} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                          {importColumns.map((column) => (
                            <td key={column} className="px-3 py-2 text-card-foreground max-w-[220px] truncate">
                              {String(row[column] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="py-16 text-center text-sm text-muted-foreground">Upload a CSV or ODS file to preview its rows here.</div>
                )}
              </div>
            </div>
            {importRows.length > 0 && (
              <Pagination page={importPage} total={importRows.length} pageSize={15} onPageChange={setImportPage} label="rows" />
            )}
          </div>

          <div className="mt-4 rounded-2xl border border-primary/20 bg-primary/5 p-4">
            <div className="flex items-start gap-3">
              <BrainCircuit className="mt-0.5 h-4 w-4 text-primary flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-card-foreground">AI / Data Analysis</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Open the AI Assistant to analyze workspace datasets, or copy a structured prompt for OpenAI, Gemini, or Anthropic to detect risks, clean columns, and summarize uploaded rows.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="outline" className="rounded-xl" onClick={handleAskAiAboutDataset}>
                    <BrainCircuit className="mr-2 h-4 w-4" />
                    Ask AI Assistant
                  </Button>
                  <Button variant="outline" className="rounded-xl" onClick={copyAiAnalysisPrompt} disabled={!importRows.length}>
                    <Copy className="mr-2 h-4 w-4" />
                    Copy AI Analysis Prompt
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </section>
    </div>
  );
}
