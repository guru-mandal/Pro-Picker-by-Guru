import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  Copy,
  Hash,
  List,
  Plus,
  QrCode,
  Trash2,
  X,
} from 'lucide-react';
import type { FlaggedContainerItem } from '../utils/containerExtractor';
import { PaginatedQRGrid } from './PaginatedQRGrid';

interface BulkQRToolProps {
  onBack: () => void;
  initialCodes?: string[];
  initialFlagged?: FlaggedContainerItem[];
  sourceLabel?: string;
  transferNonce?: number;
  onScanMoreContainers?: () => void;
}

function deduplicatePreserveOrder(lines: string[]): { unique: string[]; duplicatesRemoved: number } {
  const seen = new Set<string>();
  const unique: string[] = [];
  let duplicatesRemoved = 0;

  for (const raw of lines) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    if (seen.has(cleaned)) {
      duplicatesRemoved++;
      continue;
    }
    seen.add(cleaned);
    unique.push(cleaned);
  }
  return { unique, duplicatesRemoved };
}

export const BulkQRTool: React.FC<BulkQRToolProps> = ({
  onBack,
  initialCodes,
  initialFlagged,
  sourceLabel,
  transferNonce = 0,
  onScanMoreContainers,
}) => {
  const [mode, setMode] = useState<'text' | 'numeric'>('text');

  // Text per line state (editable review list)
  const [textLines, setTextLines] = useState('');
  const [showFilenameBelow, setShowFilenameBelow] = useState(true);
  const [flaggedItems, setFlaggedItems] = useState<FlaggedContainerItem[]>([]);
  const [activeSourceLabel, setActiveSourceLabel] = useState<string | null>(null);
  const [copiedList, setCopiedList] = useState(false);

  // Numeric codes state
  const [startNum, setStartNum] = useState('1');
  const [endNum, setEndNum] = useState('24');
  const [stepNum, setStepNum] = useState('1');
  const [prefix, setPrefix] = useState('BIN-');
  const [suffix, setSuffix] = useState('');
  const [padZeros, setPadZeros] = useState(true);

  const [generatedCodes, setGeneratedCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Receive automatic Container ID transfers from Loading / Unloading
  useEffect(() => {
    if (transferNonce <= 0) return;
    const { unique } = deduplicatePreserveOrder(initialCodes || []);
    setMode('text');
    setTextLines(unique.join('\n'));
    setFlaggedItems(initialFlagged || []);
    setActiveSourceLabel(sourceLabel || 'Loading / Unloading');
    setGeneratedCodes([]);
    setError(null);
  }, [transferNonce, initialCodes, initialFlagged, sourceLabel]);

  const reviewStats = useMemo(() => {
    const rawLines = textLines
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return deduplicatePreserveOrder(rawLines);
  }, [textLines]);

  const handleGenerate = () => {
    setError(null);
    if (mode === 'text') {
      const { unique } = deduplicatePreserveOrder(textLines.split(/\r?\n/));
      if (unique.length === 0) {
        setError('Enter at least one ID or line of text to generate QR codes.');
        return;
      }
      // Keep the editable review list cleanly deduplicated while preserving exact strings & order
      setTextLines(unique.join('\n'));
      setGeneratedCodes(unique);
    } else {
      const start = parseInt(startNum, 10);
      const end = parseInt(endNum, 10);
      const step = parseInt(stepNum, 10);

      if (Number.isNaN(start) || Number.isNaN(end) || Number.isNaN(step)) {
        setError('Start, End, and Step must be valid whole numbers.');
        return;
      }
      if (step <= 0) {
        setError('Step must be greater than 0.');
        return;
      }
      if (end < start) {
        setError('End must be greater than or equal to Start.');
        return;
      }

      const count = Math.floor((end - start) / step) + 1;
      if (count > 2000) {
        setError('Maximum 2,000 QR codes per bulk batch.');
        return;
      }

      const padWidth = Math.max(String(Math.abs(end)).length, String(Math.abs(start)).length, 2);
      const list: string[] = [];
      for (let n = start; n <= end; n += step) {
        const formattedNum = padZeros ? String(n).padStart(padWidth, '0') : String(n);
        list.push(`${prefix}${formattedNum}${suffix}`);
      }
      setGeneratedCodes(list);
    }
  };

  const handleAddFlaggedToReview = (rawId: string) => {
    const existing = textLines
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const { unique } = deduplicatePreserveOrder([...existing, rawId]);
    setTextLines(unique.join('\n'));
    setFlaggedItems((prev) => prev.filter((item) => item.raw !== rawId));
  };

  const handleDismissFlagged = (rawId: string) => {
    setFlaggedItems((prev) => prev.filter((item) => item.raw !== rawId));
  };

  const handleCopyReviewList = async () => {
    if (reviewStats.unique.length === 0) return;
    const payload = reviewStats.unique.join('\n');
    try {
      await navigator.clipboard.writeText(payload);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = payload;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedList(true);
    window.setTimeout(() => setCopiedList(false), 1600);
  };

  const handleClear = () => {
    setError(null);
    setGeneratedCodes([]);
    setFlaggedItems([]);
    setActiveSourceLabel(null);
    if (mode === 'text') setTextLines('');
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-3 sm:px-5 py-3.5 space-y-4">
      <div className="flex items-center justify-between gap-2.5 no-print">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Picker"
            className="inline-flex items-center justify-center h-10 w-10 rounded-xl border border-sky-200 bg-white/95 hover:bg-sky-50 text-slate-700 shadow-[0_4px_12px_rgba(14,165,233,0.08)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900">Bulk QR</h1>
            {activeSourceLabel && (
              <p className="text-xs text-sky-700/80 tabular-nums">
                Transferred from {activeSourceLabel} · {reviewStats.unique.length} unique{' '}
                {reviewStats.unique.length === 1 ? 'ID' : 'IDs'} ready
              </p>
            )}
          </div>
        </div>

        {onScanMoreContainers && activeSourceLabel && (
          <button
            type="button"
            onClick={onScanMoreContainers}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-[#0077FF] text-xs font-semibold px-3 py-2 min-h-[40px] whitespace-nowrap"
          >
            <Camera className="h-3.5 w-3.5 shrink-0" />
            Scan More
          </button>
        )}
      </div>

      {/* Flagged / Uncertain OCR Container Fragments Requiring Review */}
      {flaggedItems.length > 0 && (
        <section
          aria-label="Flagged Container IDs for Correction"
          className="rounded-2xl bg-amber-50/90 border border-amber-200 p-4 space-y-2.5 no-print"
        >
          <div className="flex items-center gap-2 text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <h2 className="text-sm font-semibold">
              {flaggedItems.length} Unclear OCR{' '}
              {flaggedItems.length === 1 ? 'Fragment' : 'Fragments'} Flagged for Review
            </h2>
          </div>
          <p className="text-xs text-amber-800">
            These IDs looked incomplete or cut off and were not silently added. Review and add only if valid, then edit in the list below.
          </p>
          <div className="space-y-1.5">
            {flaggedItems.map((item) => (
              <div
                key={item.raw}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-amber-200/80 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-slate-900 break-all">
                    {item.raw}
                  </div>
                  <div className="text-[11px] text-amber-800">{item.reason}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleAddFlaggedToReview(item.raw)}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold px-2.5 py-1.5 min-h-[34px]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add to Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDismissFlagged(item.raw)}
                    aria-label={`Dismiss ${item.raw}`}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-amber-100/70 min-h-[34px] min-w-[34px] flex items-center justify-center"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Mode Switcher & Configuration */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 space-y-4 no-print">
        <div className="grid grid-cols-2 p-1 rounded-xl bg-sky-50/90 border border-sky-100">
          <button
            type="button"
            onClick={() => {
              setMode('text');
              setError(null);
            }}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all min-h-[42px] whitespace-nowrap ${
              mode === 'text'
                ? 'bg-gradient-to-r from-[#00B4DB] to-[#0066FF] text-white shadow-md shadow-blue-500/20'
                : 'text-slate-600 hover:text-[#0077FF]'
            }`}
          >
            <List className="h-4 w-4" />
            Text per line
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('numeric');
              setError(null);
            }}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all min-h-[42px] whitespace-nowrap ${
              mode === 'numeric'
                ? 'bg-gradient-to-r from-[#00B4DB] to-[#0066FF] text-white shadow-md shadow-blue-500/20'
                : 'text-slate-600 hover:text-[#0077FF]'
            }`}
          >
            <Hash className="h-4 w-4" />
            Numeric codes
          </button>
        </div>

        {mode === 'text' ? (
          <div className="space-y-3">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label htmlFor="bulk-text-lines" className="text-sm font-medium text-slate-700">
                  Editable ID Review List (1 per line)
                </label>
                <div className="flex items-center gap-2.5 text-xs text-sky-700/80 tabular-nums">
                  <span>
                    {reviewStats.unique.length} unique{' '}
                    {reviewStats.unique.length === 1 ? 'ID' : 'IDs'}
                    {reviewStats.duplicatesRemoved > 0 &&
                      ` · ${reviewStats.duplicatesRemoved} dupes will be removed`}
                  </span>
                  {reviewStats.unique.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleCopyReviewList()}
                      className="inline-flex items-center gap-1 font-semibold text-[#0077FF] hover:text-[#0055CC]"
                    >
                      {copiedList ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedList ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </div>
              </div>
              <textarea
                id="bulk-text-lines"
                rows={6}
                value={textLines}
                onChange={(e) => setTextLines(e.target.value)}
                placeholder={'M-01-A-1\nGM26-BL-BC-D1231\nTMP-2167279552-CF-CV-220109-1'}
                className="w-full rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white p-3.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15"
              />
            </div>

            <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none min-h-[40px]">
              <input
                type="checkbox"
                checked={showFilenameBelow}
                onChange={(e) => setShowFilenameBelow(e.target.checked)}
                className="h-4 w-4 rounded border-sky-300 text-[#0077FF] focus:ring-[#0077FF]"
              />
              <span>Show ID label below each QR code</span>
            </label>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="num-start" className="block text-xs font-semibold text-slate-600 mb-1">
                  Start
                </label>
                <input
                  id="num-start"
                  type="number"
                  value={startNum}
                  onChange={(e) => setStartNum(e.target.value)}
                  className="w-full rounded-xl border border-sky-200 px-3 py-2.5 font-mono text-sm text-slate-900 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="num-end" className="block text-xs font-semibold text-slate-600 mb-1">
                  End
                </label>
                <input
                  id="num-end"
                  type="number"
                  value={endNum}
                  onChange={(e) => setEndNum(e.target.value)}
                  className="w-full rounded-xl border border-sky-200 px-3 py-2.5 font-mono text-sm text-slate-900 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="num-step" className="block text-xs font-semibold text-slate-600 mb-1">
                  Step
                </label>
                <input
                  id="num-step"
                  type="number"
                  min={1}
                  value={stepNum}
                  onChange={(e) => setStepNum(e.target.value)}
                  className="w-full rounded-xl border border-sky-200 px-3 py-2.5 font-mono text-sm text-slate-900 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[44px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="num-prefix" className="block text-xs font-semibold text-slate-600 mb-1">
                  Prefix
                </label>
                <input
                  id="num-prefix"
                  type="text"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  placeholder="BIN-"
                  className="w-full rounded-xl border border-sky-200 px-3 py-2.5 font-mono text-sm text-slate-900 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[44px]"
                />
              </div>
              <div>
                <label htmlFor="num-suffix" className="block text-xs font-semibold text-slate-600 mb-1">
                  Suffix
                </label>
                <input
                  id="num-suffix"
                  type="text"
                  value={suffix}
                  onChange={(e) => setSuffix(e.target.value)}
                  placeholder="-A"
                  className="w-full rounded-xl border border-sky-200 px-3 py-2.5 font-mono text-sm text-slate-900 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[44px]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5">
              <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none min-h-[40px]">
                <input
                  type="checkbox"
                  checked={padZeros}
                  onChange={(e) => setPadZeros(e.target.checked)}
                  className="h-4 w-4 rounded border-sky-300 text-[#0077FF] focus:ring-[#0077FF]"
                />
                <span>Pad with zeros</span>
              </label>

              <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none min-h-[40px]">
                <input
                  type="checkbox"
                  checked={showFilenameBelow}
                  onChange={(e) => setShowFilenameBelow(e.target.checked)}
                  className="h-4 w-4 rounded border-sky-300 text-[#0077FF] focus:ring-[#0077FF]"
                />
                <span>Show ID label below each QR code</span>
              </label>
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleGenerate}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-5 py-3 min-h-[46px] transition-all"
          >
            <QrCode className="h-4 w-4" />
            Generate Bulk QR
            {mode === 'text' && reviewStats.unique.length > 0 && ` (${reviewStats.unique.length})`}
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 text-slate-700 text-sm font-semibold px-4 py-3 min-h-[46px]"
          >
            <Trash2 className="h-4 w-4" />
            Clear
          </button>
        </div>
      </section>

      {/* Paginated 12-per-page QR Grid */}
      <PaginatedQRGrid items={generatedCodes} showLabel={showFilenameBelow} pageSize={12} />
    </div>
  );
};
