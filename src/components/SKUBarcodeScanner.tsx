import React, { useEffect, useState } from 'react';
import { Barcode, Check, Database, Download, Search, X } from 'lucide-react';
import {
  getProductCount,
  searchProductsLocal,
  subscribeProductsChanged,
} from '../db/localDb';
import type { ProductRecord } from '../types';
import { downloadBarcodePng } from '../utils/downloadImage';
import { BarcodeDisplay } from './BarcodeDisplay';

interface SKUBarcodeScannerProps {
  initialQuery?: string;
  onLogHistory: (code: string, description?: string) => void;
  onDownloadCode?: (code: string) => void;
}

export const SKUBarcodeScanner: React.FC<SKUBarcodeScannerProps> = ({
  initialQuery = '',
  onLogHistory,
  onDownloadCode,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [exactMatch, setExactMatch] = useState<ProductRecord | null>(null);
  const [matches, setMatches] = useState<ProductRecord[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<ProductRecord | null>(null);
  const [totalProducts, setTotalProducts] = useState<number>(0);
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    const refreshCount = () => {
      getProductCount().then(setTotalProducts).catch(() => {});
    };
    refreshCount();
    return subscribeProductsChanged(refreshCount);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const trimmed = query.trim();

    if (!trimmed) {
      setExactMatch(null);
      setMatches([]);
      setSelectedProduct(null);
      return;
    }

    const timer = window.setTimeout(() => {
      searchProductsLocal(trimmed, 25)
        .then((res) => {
          if (cancelled) return;
          setExactMatch(res.exact);
          setMatches(res.matches);
          if (res.exact) {
            setSelectedProduct(res.exact);
          } else {
            setSelectedProduct((prev) => (prev && prev.skuEan === trimmed ? prev : null));
          }
        })
        .catch(() => {});
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const trimmedQuery = query.trim();
  const activeProduct = exactMatch || selectedProduct;
  const activeBarcodeCode = activeProduct ? activeProduct.skuEan : trimmedQuery;

  const handleSelectMatch = (product: ProductRecord) => {
    setQuery(product.skuEan);
    setExactMatch(product);
    setSelectedProduct(product);
    onLogHistory(product.skuEan, product.description);
  };

  const handleDownloadBarcode = () => {
    if (!activeBarcodeCode) return;
    const ok = downloadBarcodePng(activeBarcodeCode, activeProduct?.description, 'ProPicker-SKU');
    if (ok) {
      setDownloaded(true);
      onDownloadCode?.(activeBarcodeCode);
      window.setTimeout(() => setDownloaded(false), 1600);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-3 sm:px-5 py-3.5 space-y-4">
      {/* Search Input */}
      <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-3.5 sm:p-4">
        <div className="relative">
          <Search className="h-5 w-5 text-sky-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search SKU / EAN or product name"
            aria-label="Search SKU / EAN"
            autoComplete="off"
            spellCheck={false}
            className="w-full rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white pl-11 pr-11 py-3 font-mono text-base text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[48px]"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setExactMatch(null);
                setSelectedProduct(null);
                setMatches([]);
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-[#0077FF] min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Instant Auto-Generated Barcode Card */}
      {activeBarcodeCode ? (
        <section
          aria-label="Generated Barcode"
          className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-5 sm:p-6 flex flex-col items-center text-center"
        >
          <div className="w-full max-w-md rounded-xl border border-sky-100 bg-white p-3">
            <BarcodeDisplay value={activeBarcodeCode} height={92} displayValue={true} />
          </div>

          {activeProduct ? (
            <div className="mt-4 max-w-lg">
              <p className="text-base sm:text-lg font-semibold text-slate-900 leading-snug">
                {activeProduct.description || activeProduct.skuEan}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                SKU/EAN Code ·{' '}
                <span className="font-mono text-slate-800 font-semibold select-all">
                  {activeProduct.skuEan}
                </span>
              </p>
            </div>
          ) : (
            <div className="mt-3">
              <p className="font-mono text-base font-semibold text-slate-900 tracking-wide select-all">
                {activeBarcodeCode}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Direct barcode · Not listed in local product database
              </p>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => onLogHistory(activeBarcodeCode, activeProduct?.description)}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 px-4 py-2 text-xs font-semibold transition-all min-h-[40px]"
            >
              Log to History
            </button>
            <button
              type="button"
              onClick={handleDownloadBarcode}
              aria-label={`Download barcode for ${activeBarcodeCode} as PNG`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-[#0077FF] px-3.5 py-2 text-xs font-semibold transition-colors min-h-[40px]"
            >
              {downloaded ? (
                <Check className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Download className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{downloaded ? 'Downloaded' : 'Download'}</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-sky-50 border border-sky-100 text-[#0077FF]">
            <Barcode className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-semibold text-slate-900">Instant Barcode Generator</h2>
          <p className="mt-1 text-sm text-slate-500 max-w-sm mx-auto">
            Type any SKU ID, EAN code, or product name above to look up its description offline and generate a scannable barcode immediately.
          </p>
          <div className="mt-4 inline-flex items-center gap-1.5 text-xs text-sky-700/80">
            <Database className="h-3.5 w-3.5" />
            <span className="tabular-nums">{totalProducts.toLocaleString()} offline products indexed</span>
          </div>
        </div>
      )}

      {/* Matching Products List from High-Speed In-Memory Index */}
      {trimmedQuery && matches.length > 0 && (
        <section
          aria-label="Matching Products"
          className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] overflow-hidden"
        >
          <div className="px-4 py-2.5 border-b border-sky-100 flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-700">Matching Products</span>
            <span className="tabular-nums">{matches.length} shown</span>
          </div>
          <div className="divide-y divide-sky-100/80">
            {matches.map((item) => {
              const isSelected = activeProduct?.skuEan === item.skuEan;
              return (
                <button
                  key={item.skuEan}
                  type="button"
                  onClick={() => handleSelectMatch(item)}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors min-h-[56px] ${
                    isSelected ? 'bg-sky-50/80' : 'hover:bg-sky-50/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-semibold text-slate-900 truncate">
                      {item.skuEan}
                    </div>
                    <div className="text-xs text-slate-600 truncate mt-0.5">
                      {item.description || '—'}
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[#0077FF] shrink-0">
                    {isSelected ? 'Selected' : 'Show Barcode'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
