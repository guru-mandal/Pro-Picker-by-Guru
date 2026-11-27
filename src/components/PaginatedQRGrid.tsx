import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { ChevronLeft, ChevronRight, Download, Printer } from 'lucide-react';
import { QRCodeDisplay } from './QRCodeDisplay';

interface PaginatedQRGridProps {
  items: string[];
  showLabel: boolean;
  pageSize?: number;
}

export const PaginatedQRGrid: React.FC<PaginatedQRGridProps> = ({
  items,
  showLabel,
  pageSize = 12,
}) => {
  const [currentPage, setCurrentPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(1);
    }
  }, [currentPage, totalPages]);

  const pageItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, currentPage, pageSize]);

  if (items.length === 0) {
    return null;
  }

  const handleDownloadSingleQR = async (code: string) => {
    try {
      const dataUrl = await QRCode.toDataURL(code, {
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'M',
      });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${code.replace(/[^A-Za-z0-9-_]+/g, '_')}.png`;
      a.click();
    } catch {
      // ignore download error
    }
  };

  const handleExportTxtList = () => {
    const blob = new Blob([items.join('\n')], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pro-picker-bulk-qr-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Build visible page number window (e.g. 1, 2, 3, 4 ... N)
  const getPageNumbers = (): (number | 'ellipsis')[] => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | 'ellipsis')[] = [1];
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    if (start > 2) pages.push('ellipsis');
    for (let p = start; p <= end; p++) pages.push(p);
    if (end < totalPages - 1) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="text-xs sm:text-sm text-slate-600 tabular-nums">
          <span className="font-semibold text-slate-900">{items.length.toLocaleString()}</span> QR{' '}
          {items.length === 1 ? 'code' : 'codes'} · Page{' '}
          <span className="font-semibold text-slate-900">{currentPage}</span> of {totalPages}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportTxtList}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white/95 hover:bg-sky-50 px-3 py-2 text-xs font-semibold text-slate-700 min-h-[40px]"
          >
            <Download className="h-3.5 w-3.5" />
            Export IDs
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white/95 hover:bg-sky-50 px-3.5 py-2 text-xs font-semibold text-slate-700 min-h-[40px]"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Page
          </button>
        </div>
      </div>

      {/* 12 QR Codes per Page Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 print-grid">
        {pageItems.map((code, idx) => (
          <div
            key={`${currentPage}-${idx}-${code}`}
            className="relative group rounded-xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-3 flex flex-col items-center justify-center text-center print-card"
          >
            <QRCodeDisplay value={code} size={136} margin={1} />
            {showLabel && (
              <p className="mt-2 w-full font-mono text-[11px] font-semibold text-slate-800 break-all leading-tight">
                {code}
              </p>
            )}
            <button
              type="button"
              onClick={() => void handleDownloadSingleQR(code)}
              aria-label={`Download QR PNG for ${code}`}
              className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0077FF] hover:text-[#0055CC] no-print"
            >
              <Download className="h-3 w-3" />
              PNG
            </button>
          </div>
        ))}
      </div>

      {/* Pagination Bar (Page 1, 2, 3, 4...) */}
      {totalPages > 1 && (
        <nav
          aria-label="QR code pagination"
          className="flex flex-wrap items-center justify-center gap-1.5 pt-1 no-print"
        >
          <button
            type="button"
            disabled={currentPage === 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-white/95 hover:bg-sky-50 disabled:opacity-40 px-3 py-2 text-xs font-semibold text-slate-700 min-h-[40px]"
          >
            <ChevronLeft className="h-4 w-4" />
            Prev
          </button>

          {getPageNumbers().map((entry, idx) =>
            entry === 'ellipsis' ? (
              <span key={`el-${idx}`} className="px-2 text-xs text-slate-400">
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                onClick={() => setCurrentPage(entry)}
                aria-current={entry === currentPage ? 'page' : undefined}
                className={`min-w-[40px] min-h-[40px] rounded-xl px-3 text-xs font-semibold tabular-nums transition-all ${
                  entry === currentPage
                    ? 'bg-gradient-to-r from-[#00B4DB] to-[#0066FF] text-white shadow-md shadow-blue-500/20'
                    : 'border border-sky-100 bg-white/95 text-slate-700 hover:bg-sky-50'
                }`}
              >
                {entry}
              </button>
            )
          )}

          <button
            type="button"
            disabled={currentPage === totalPages}
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-white/95 hover:bg-sky-50 disabled:opacity-40 px-3 py-2 text-xs font-semibold text-slate-700 min-h-[40px]"
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </button>
        </nav>
      )}
    </div>
  );
};
