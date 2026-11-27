import React, { useMemo, useState } from 'react';
import { Clock, QrCode, Search, Trash2, X } from 'lucide-react';
import type { HistoryEntry, HistoryItemType, WarehouseLocation } from '../types';
import { parseManualLocation } from '../utils/warehouseRules';
import { QRCodeDisplay } from './QRCodeDisplay';
import { BarcodeDisplay } from './BarcodeDisplay';

interface HistoryViewProps {
  entries: HistoryEntry[];
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
  onOpenLocation: (loc: WarehouseLocation) => void;
  onOpenEan: (code: string) => void;
}

const TYPE_LABELS: Record<HistoryItemType, string> = {
  location: 'Location QR',
  ean: 'EAN / SKU',
  'camera-location': 'Camera Location',
  'camera-ean': 'Camera EAN',
  'voice-location': 'Voice Location',
  'single-qr': 'Single QR',
  container: 'Container ID',
};

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  entries,
  onDeleteEntry,
  onClearAll,
  onOpenLocation,
  onOpenEan,
}) => {
  const [search, setSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [previewItem, setPreviewItem] = useState<HistoryEntry | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (item) =>
        item.code.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q)) ||
        TYPE_LABELS[item.type].toLowerCase().includes(q)
    );
  }, [entries, search]);

  const handleOpenInHome = (item: HistoryEntry) => {
    if (item.type === 'ean' || item.type === 'camera-ean') {
      onOpenEan(item.code);
      return;
    }
    const parsed = parseManualLocation(item.code);
    if (parsed.valid) {
      onOpenLocation(parsed.location);
      return;
    }
    setPreviewItem(item);
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-3 sm:px-5 py-3.5 space-y-3.5">
      {/* Header & Controls */}
      <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Scan History</h2>
            <p className="text-xs text-sky-700/75 tabular-nums">
              {entries.length} {entries.length === 1 ? 'record' : 'records'} stored offline
            </p>
          </div>

          {entries.length > 0 && (
            <div>
              {confirmClear ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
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
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 hover:border-red-200 hover:bg-red-50 hover:text-red-700 px-3 py-2 text-xs font-semibold text-slate-600 transition-colors min-h-[40px]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear All
                </button>
              )}
            </div>
          )}
        </div>

        {entries.length > 0 && (
          <div className="relative">
            <Search className="h-4 w-4 text-sky-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter history by code or description"
              className="w-full rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white pl-10 pr-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[44px]"
            />
          </div>
        )}
      </div>

      {/* History List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-10 text-center">
          <div className="mx-auto h-12 w-12 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center text-[#0077FF]">
            <Clock className="h-6 w-6" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-800">No history records yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Locations, EAN lookups, camera scans, voice inputs, and generated codes will appear here.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] divide-y divide-sky-100/80 overflow-hidden">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-sky-50/50 transition-colors"
            >
              <button
                type="button"
                onClick={() => handleOpenInHome(item)}
                className="flex-1 min-w-0 text-left py-0.5"
              >
                <div className="font-mono text-sm font-semibold text-slate-900 truncate">
                  {item.code}
                </div>
                {item.description && (
                  <div className="text-xs text-slate-600 truncate mt-0.5">{item.description}</div>
                )}
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                  <span>{TYPE_LABELS[item.type]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatTime(item.timestamp)}</span>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewItem(item)}
                  aria-label={`Preview code ${item.code}`}
                  className="p-2.5 rounded-xl text-slate-500 hover:text-[#0077FF] hover:bg-sky-50 min-h-[44px] min-w-[44px] flex items-center justify-center"
                >
                  <QrCode className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteEntry(item.id)}
                  aria-label={`Delete history item ${item.code}`}
                  className="p-2.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 min-h-[44px] min-w-[44px] flex items-center justify-center"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Preview Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 p-5 shadow-[0_8px_24px_rgba(14,165,233,0.18)] text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-sky-700/80">
                {TYPE_LABELS[previewItem.type]}
              </span>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Close preview"
                className="p-1.5 rounded-lg text-slate-400 hover:text-[#0077FF] hover:bg-sky-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex justify-center py-2">
              {previewItem.type === 'ean' || previewItem.type === 'camera-ean' ? (
                <BarcodeDisplay value={previewItem.code} height={84} />
              ) : (
                <div className="relative rounded-xl border border-sky-100 bg-white p-1.5 shadow-[0_4px_14px_rgba(14,165,233,0.08)]">
                  <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -left-0.5 h-3.5 w-3.5 rounded-tl-lg border-t-2 border-l-2 border-[#00B4DB]" />
                  <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-tr-lg border-t-2 border-r-2 border-[#0066FF]" />
                  <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-bl-lg border-b-2 border-l-2 border-[#00B4DB]" />
                  <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-br-lg border-b-2 border-r-2 border-[#0066FF]" />
                  <QRCodeDisplay value={previewItem.code} size={190} />
                </div>
              )}
            </div>

            <p className="mt-3 font-mono text-base font-bold text-slate-900 break-all">
              {previewItem.code}
            </p>
            {previewItem.description && (
              <p className="mt-1 text-sm text-slate-600">{previewItem.description}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
