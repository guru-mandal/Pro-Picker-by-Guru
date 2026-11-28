import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  Heart,
  QrCode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { FavoriteQRItem } from '../types';
import { downloadQRCodePng } from '../utils/downloadImage';
import { QRCodeDisplay } from './QRCodeDisplay';

interface FavoritesViewProps {
  favorites: FavoriteQRItem[];
  onBack: () => void;
  onOpenSingleQR: (value?: string) => void;
  onRemoveFavorite: (id: string) => void;
  onClearAll: () => void;
}

export const FavoritesView: React.FC<FavoritesViewProps> = ({
  favorites,
  onBack,
  onOpenSingleQR,
  onRemoveFavorite,
  onClearAll,
}) => {
  const [search, setSearch] = useState('');
  const [downloadedId, setDownloadedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return favorites;
    return favorites.filter((item) => item.value.toLowerCase().includes(q));
  }, [favorites, search]);

  const handleDownload = async (item: FavoriteQRItem) => {
    const ok = await downloadQRCodePng(item.value, undefined, 'ProPicker-FavQR');
    if (ok) {
      setDownloadedId(item.id);
      window.setTimeout(() => {
        setDownloadedId((cur) => (cur === item.id ? null : cur));
      }, 1600);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-3 sm:px-5 py-3.5 space-y-4">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Picker"
            className="inline-flex items-center justify-center h-10 w-10 rounded-xl border border-sky-200 bg-white/95 hover:bg-sky-50 text-slate-700 shadow-[0_4px_12px_rgba(14,165,233,0.08)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-2">
            <Heart className="h-5 w-5 text-[#0077FF] shrink-0" />
            <h1 className="text-base sm:text-lg font-bold text-slate-900">Favorites</h1>
            {favorites.length > 0 && (
              <span className="font-mono text-xs font-semibold text-[#0077FF] tabular-nums">
                ({favorites.length})
              </span>
            )}
          </div>
        </div>

        {favorites.length > 0 && (
          <div>
            {confirmClear ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold px-3 py-1.5 min-h-[36px]"
                >
                  Clear All
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-lg border border-sky-200 bg-white hover:bg-sky-50 text-slate-600 text-xs font-semibold px-2.5 py-1.5 min-h-[36px]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-white/95 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 text-slate-600 text-xs font-semibold px-3 py-2 min-h-[38px] transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      {favorites.length > 3 && (
        <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-3">
          <div className="relative">
            <Search className="h-4 w-4 text-sky-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search saved QR codes"
              aria-label="Search favorites"
              className="w-full rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[44px]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-[#0077FF]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {favorites.length === 0 ? (
        <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-sky-50 border border-sky-100 text-[#0077FF]">
            <Heart className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-semibold text-slate-900">No Favorites Yet</h2>
          <p className="mt-1 text-sm text-slate-500 max-w-xs mx-auto">
            Generate any QR code in Single QR and tap Add to Favorites to save it here.
          </p>
          <button
            type="button"
            onClick={() => onOpenSingleQR()}
            className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-2.5 min-h-[44px] transition-all"
          >
            <QrCode className="h-4 w-4" />
            Open Single QR
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-6 text-center text-sm text-slate-500">
          No saved QR codes match &ldquo;{search.trim()}&rdquo;.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 flex flex-col items-center text-center gap-3"
            >
              <button
                type="button"
                onClick={() => onOpenSingleQR(item.value)}
                aria-label={`Open ${item.value} in Single QR`}
                className="relative rounded-xl border border-sky-100 p-2 bg-white shadow-[0_4px_14px_rgba(14,165,233,0.08)] hover:border-sky-300 transition-colors"
              >
                <QRCodeDisplay value={item.value} size={152} />
              </button>

              <p className="font-mono text-xs sm:text-sm font-semibold text-slate-800 break-all select-all line-clamp-2">
                {item.value}
              </p>

              <div className="w-full grid grid-cols-3 gap-2 pt-1 mt-auto">
                <button
                  type="button"
                  onClick={() => onOpenSingleQR(item.value)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-sm shadow-blue-500/20 text-xs font-semibold px-2.5 py-2 min-h-[40px] transition-all"
                >
                  <QrCode className="h-3.5 w-3.5 shrink-0" />
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownload(item)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-[#0077FF] text-xs font-semibold px-2.5 py-2 min-h-[40px] transition-colors"
                >
                  {downloadedId === item.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      Saved
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5 shrink-0" />
                      PNG
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveFavorite(item.id)}
                  aria-label={`Remove ${item.value} from favorites`}
                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 text-xs font-semibold px-2.5 py-2 min-h-[40px] transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  Remove
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
