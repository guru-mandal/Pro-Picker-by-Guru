import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  HardDriveDownload,
  HardDriveUpload,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  batchUpsertProducts,
  clearAllProducts,
  deleteProduct,
  exportFullBackup,
  getAllProducts,
  isExcludedSku,
  queryProductsPage,
  restoreBundledDefaultProducts,
  restoreFullBackup,
  subscribeProductsChanged,
  upsertProduct,
} from '../db/localDb';
import type { ProductRecord } from '../types';
import {
  downloadProductsAsCsv,
  downloadProductsAsXlsx,
  downloadSampleTemplate,
  parseProductSpreadsheet,
} from '../utils/excelProducts';
import { PWAInstallButton } from './PWAInstallButton';

interface ManageProductsToolProps {
  onBack: () => void;
}

const TABLE_PAGE_SIZE = 50;

export const ManageProductsTool: React.FC<ManageProductsToolProps> = ({ onBack }) => {
  const [pagedProducts, setPagedProducts] = useState<ProductRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [productSearch, setProductSearch] = useState('');
  const [productPage, setProductPage] = useState(1);
  const [newSkuEan, setNewSkuEan] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [editingSkuEan, setEditingSkuEan] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<string | null>(null);
  const [replaceOnJsonImport, setReplaceOnJsonImport] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const refreshPage = useCallback(async () => {
    const res = await queryProductsPage(productSearch, productPage, TABLE_PAGE_SIZE);
    setPagedProducts(res.items);
    setFilteredTotal(res.filteredTotal);
    setTotalCount(res.totalCount);
  }, [productSearch, productPage]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshPage();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [refreshPage]);

  useEffect(() => {
    return subscribeProductsChanged(() => {
      void refreshPage();
    });
  }, [refreshPage]);

  const totalProductPages = Math.max(1, Math.ceil(filteredTotal / TABLE_PAGE_SIZE));

  const handleSaveSingleProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const skuEan = newSkuEan.trim();
    const description = newDescription;
    if (!skuEan) {
      setBanner({ kind: 'error', text: 'SKU/EAN Code is required.' });
      return;
    }
    if (isExcludedSku(skuEan)) {
      setBanner({
        kind: 'error',
        text: 'SKU ID "10000" is permanently excluded from the product catalog.',
      });
      return;
    }
    if (editingSkuEan && editingSkuEan !== skuEan) {
      await deleteProduct(editingSkuEan);
    }
    await upsertProduct({ skuEan, description });
    await refreshPage();
    setNewSkuEan('');
    setNewDescription('');
    setEditingSkuEan(null);
    setBanner({
      kind: 'success',
      text: editingSkuEan
        ? `Updated product ${skuEan} offline.`
        : `Saved product ${skuEan} offline.`,
    });
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImporting(true);
    setImportProgress('Parsing file...');
    setBanner(null);
    try {
      if (file.name.toLowerCase().endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const stats = await restoreFullBackup(parsed, {
          replaceProducts: replaceOnJsonImport,
          onProgress: (saved, total) => {
            setImportProgress(
              `Indexing ${saved.toLocaleString()} / ${total.toLocaleString()} SKUs...`
            );
          },
        });
        setProductPage(1);
        await refreshPage();
        const dupText =
          stats.duplicatesMerged > 0
            ? ` (${stats.duplicatesMerged.toLocaleString()} duplicate SKUs merged)`
            : '';
        setBanner({
          kind: 'success',
          text: `${stats.productsCount.toLocaleString()} unique SKU records saved offline${dupText}.`,
        });
        return;
      }

      const result = await parseProductSpreadsheet(file);
      if (result.uniqueCount === 0) {
        setBanner({
          kind: 'error',
          text: 'No valid product rows found. Ensure columns are "SKU/EAN Code" and "Description".',
        });
        return;
      }
      const savedCount = await batchUpsertProducts(result.products, false, (saved, total) => {
        setImportProgress(
          `Indexing ${saved.toLocaleString()} / ${total.toLocaleString()} SKUs...`
        );
      });
      setProductPage(1);
      await refreshPage();
      const dupText =
        result.duplicatesMerged > 0
          ? ` (${result.duplicatesMerged.toLocaleString()} duplicate rows merged)`
          : '';
      setBanner({
        kind: 'success',
        text: `${savedCount.toLocaleString()} unique products saved offline${dupText}.`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to parse uploaded file.',
      });
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleDeleteProduct = async (skuEan: string) => {
    await deleteProduct(skuEan);
    await refreshPage();
  };

  const handleClearProducts = async () => {
    await clearAllProducts();
    await refreshPage();
    setConfirmClear(false);
    setBanner({ kind: 'success', text: 'Product database cleared.' });
  };

  const handleRestoreDefaults = async () => {
    setImporting(true);
    setImportProgress('Loading bundled 23K+ SKU catalog...');
    try {
      const restored = await restoreBundledDefaultProducts(false, (saved, total) => {
        setImportProgress(
          `Syncing ${saved.toLocaleString()} / ${total.toLocaleString()} SKUs...`
        );
      });
      setProductPage(1);
      await refreshPage();
      setBanner({
        kind: 'success',
        text: `Synced ${restored.toLocaleString()} bundled offline SKUs.`,
      });
    } catch {
      setBanner({ kind: 'error', text: 'Failed to sync bundled SKU catalog.' });
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleExportXlsx = async () => {
    const all = await getAllProducts();
    downloadProductsAsXlsx(all);
  };

  const handleExportCsv = async () => {
    const all = await getAllProducts();
    downloadProductsAsCsv(all);
  };

  const handleExportJsonBackup = async () => {
    try {
      const backup = await exportFullBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pro-picker-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({
        kind: 'success',
        text: `Offline JSON backup downloaded (${backup.products.length.toLocaleString()} products).`,
      });
    } catch {
      setBanner({ kind: 'error', text: 'Failed to export JSON backup.' });
    }
  };

  const handleRestoreJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    setImportProgress('Reading SKU JSON file...');
    setBanner(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const stats = await restoreFullBackup(parsed, {
        replaceProducts: replaceOnJsonImport,
        onProgress: (saved, total) => {
          setImportProgress(
            `Indexing ${saved.toLocaleString()} / ${total.toLocaleString()} SKUs...`
          );
        },
      });
      setProductPage(1);
      await refreshPage();
      const dupText =
        stats.duplicatesMerged > 0
          ? ` (${stats.duplicatesMerged.toLocaleString()} duplicate SKUs merged)`
          : '';
      setBanner({
        kind: 'success',
        text: `JSON loaded: ${stats.productsCount.toLocaleString()} offline SKUs indexed${dupText}.`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Invalid JSON backup or SKU file.',
      });
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-3 sm:px-4 py-3 space-y-3">
      {/* Tool Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white/95 hover:bg-sky-50 px-3 py-2 text-xs font-semibold text-slate-700 min-h-[40px] shrink-0 shadow-[0_4px_12px_rgba(14,165,233,0.08)]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-slate-900 truncate flex items-center gap-1.5">
              <Database className="h-4 w-4 text-[#0077FF] shrink-0" />
              Manage Products
            </h1>
            <p className="text-xs text-sky-700/80 tabular-nums">
              {totalCount.toLocaleString()} offline SKU records indexed
            </p>
          </div>
        </div>
      </div>

      {/* Live Chunked Import Progress */}
      {importing && importProgress && (
        <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-sky-900 tabular-nums">
          {importProgress}
        </div>
      )}

      {/* Status Banner */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium ${
            banner.kind === 'success'
              ? 'bg-sky-50 border-sky-200 text-sky-900'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.kind === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0077FF]" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss message"
            className="p-1 hover:opacity-75"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Top Action Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Bulk JSON / Excel / CSV Import & Export */}
        <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 flex flex-col justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Import SKU JSON / Excel / CSV &amp; Export
            </h2>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              Supports 24,000+ SKU records in <span className="font-mono">.json</span>{' '}
              (<span className="font-mono">sku</span> / <span className="font-mono">description</span> or{' '}
              <span className="font-mono">SKU ID</span>), <span className="font-mono">.xlsx</span>,{' '}
              <span className="font-mono">.xls</span>, or <span className="font-mono">.csv</span>.
              Preserves exact string IDs, hyphens, and leading zeros.
            </p>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              disabled={importing}
              onClick={() => excelInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 disabled:opacity-50 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-2.5 min-h-[44px] transition-all"
            >
              <Upload className="h-4 w-4" />
              {importing ? 'Indexing SKUs...' : 'Upload JSON / Excel / CSV File'}
            </button>
            <input
              ref={excelInputRef}
              type="file"
              accept=".json,application/json,.xlsx,.xls,.csv"
              onChange={handleExcelUpload}
              className="hidden"
            />

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={downloadSampleTemplate}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 px-2.5 py-2 text-xs font-semibold text-slate-700 min-h-[40px]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Template</span>
              </button>
              <button
                type="button"
                disabled={totalCount === 0}
                onClick={() => void handleExportXlsx()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 disabled:opacity-45 px-2.5 py-2 text-xs font-semibold text-slate-700 min-h-[40px]"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Export XLSX</span>
              </button>
              <button
                type="button"
                disabled={totalCount === 0}
                onClick={() => void handleExportCsv()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 disabled:opacity-45 px-2.5 py-2 text-xs font-semibold text-slate-700 min-h-[40px]"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Export CSV</span>
              </button>
            </div>
          </div>
        </section>

        {/* Add / Edit Single SKU */}
        <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              {editingSkuEan ? 'Edit Single SKU' : 'Add Single SKU'}
            </h2>
            {editingSkuEan && (
              <button
                type="button"
                onClick={() => {
                  setEditingSkuEan(null);
                  setNewSkuEan('');
                  setNewDescription('');
                }}
                className="text-xs font-semibold text-slate-500 hover:text-[#0077FF]"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <form onSubmit={handleSaveSingleProduct} className="space-y-2.5">
            <div>
              <label htmlFor="mp-sku" className="block text-xs font-semibold text-slate-600 mb-1">
                SKU/EAN Code
              </label>
              <input
                id="mp-sku"
                type="text"
                value={newSkuEan}
                onChange={(e) => setNewSkuEan(e.target.value)}
                placeholder="e.g. 00001234 or SKU-FMCG-1042"
                className="w-full rounded-xl border border-sky-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/20 min-h-[42px]"
              />
            </div>
            <div>
              <label htmlFor="mp-desc" className="block text-xs font-semibold text-slate-600 mb-1">
                Description
              </label>
              <input
                id="mp-desc"
                type="text"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Enter product description"
                className="w-full rounded-xl border border-sky-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/20 min-h-[42px]"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-2.5 min-h-[42px] w-full transition-all"
            >
              <Plus className="h-4 w-4" />
              {editingSkuEan ? 'Update SKU' : 'Save SKU Offline'}
            </button>
          </form>
        </section>
      </div>

      {/* Offline JSON Database, Backup & Bundled 23K+ Catalog Sync */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              SKU JSON Database &amp; Offline Backup
            </h2>
            <p className="text-xs text-slate-500">
              Load 24K+ SKU JSON datasets, export a full offline backup, or reload the bundled 23K+ SKU catalog.
            </p>
          </div>
          <PWAInstallButton />
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={replaceOnJsonImport}
            onChange={(e) => setReplaceOnJsonImport(e.target.checked)}
            className="h-4 w-4 rounded border-sky-300 text-[#0077FF] focus:ring-sky-500"
          />
          <span>Replace existing database when importing a SKU JSON file (unchecked = merge)</span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            disabled={importing}
            onClick={() => backupInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 px-3 py-2.5 text-xs font-semibold text-slate-700 min-h-[42px] disabled:opacity-50"
          >
            <HardDriveUpload className="h-4 w-4 shrink-0" />
            Import SKU JSON / Restore
          </button>
          <input
            ref={backupInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleRestoreJsonBackup}
            className="hidden"
          />

          <button
            type="button"
            disabled={importing || totalCount === 0}
            onClick={() => void handleExportJsonBackup()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 px-3 py-2.5 text-xs font-semibold text-slate-700 min-h-[42px] disabled:opacity-50"
          >
            <HardDriveDownload className="h-4 w-4 shrink-0" />
            Export Backup (JSON)
          </button>

          <button
            type="button"
            disabled={importing}
            onClick={() => void handleRestoreDefaults()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100/80 text-[#0077FF] px-3 py-2.5 text-xs font-semibold min-h-[42px] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            Sync Bundled 23K+ SKUs
          </button>
        </div>
      </section>

      {/* Product Directory Table (Strictly 2 Data Columns, Fast Paged Query) */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] overflow-hidden">
        <div className="p-3.5 border-b border-sky-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Product Directory</h2>
            <p className="text-xs text-sky-700/80 tabular-nums">
              {filteredTotal.toLocaleString()} of {totalCount.toLocaleString()} SKUs stored offline
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-60">
              <Search className="h-4 w-4 text-[#0077FF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => {
                  setProductSearch(e.target.value);
                  setProductPage(1);
                }}
                placeholder="Search SKU/EAN or Description"
                className="w-full rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/20 min-h-[40px]"
              />
            </div>

            {totalCount > 0 &&
              (confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleClearProducts()}
                    className="rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold px-3 py-2 min-h-[40px]"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded-xl border border-sky-200 bg-white text-slate-700 text-xs font-semibold px-3 py-2 min-h-[40px]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 hover:border-red-200 hover:bg-red-50 hover:text-red-700 px-3 py-2 text-xs font-semibold text-slate-600 min-h-[40px]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear All
                </button>
              ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-sky-50/75 border-b border-sky-100 text-xs font-semibold text-sky-900/80">
                <th className="py-2.5 px-3.5 w-44">SKU/EAN Code</th>
                <th className="py-2.5 px-3.5">Description</th>
                <th className="py-2.5 px-3.5 w-20 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sky-100/75 text-xs sm:text-sm">
              {pagedProducts.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-8 px-4 text-center text-slate-500 text-xs sm:text-sm">
                    No products match your search.
                  </td>
                </tr>
              ) : (
                pagedProducts.map((p) => (
                  <tr key={p.skuEan} className="hover:bg-sky-50/45">
                    <td className="py-2 px-3.5 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {p.skuEan}
                    </td>
                    <td className="py-2 px-3.5 text-slate-700">{p.description || '—'}</td>
                    <td className="py-2 px-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSkuEan(p.skuEan);
                          setNewSkuEan(p.skuEan);
                          setNewDescription(p.description);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        aria-label={`Edit ${p.skuEan}`}
                        className="p-1.5 text-slate-500 hover:text-[#0077FF] hover:bg-sky-50 rounded-lg inline-flex"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteProduct(p.skuEan)}
                        aria-label={`Delete ${p.skuEan}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg inline-flex ml-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalProductPages > 1 && (
          <div className="px-3.5 py-2.5 border-t border-sky-100 flex items-center justify-between text-xs text-slate-600">
            <span className="tabular-nums">
              Page {productPage} of {totalProductPages.toLocaleString()}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={productPage <= 1}
                onClick={() => setProductPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-sky-200 bg-white hover:bg-sky-50 px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={productPage >= totalProductPages}
                onClick={() => setProductPage((p) => Math.min(totalProductPages, p + 1))}
                className="rounded-lg border border-sky-200 bg-white hover:bg-sky-50 px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
