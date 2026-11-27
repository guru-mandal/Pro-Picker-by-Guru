import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Download,
  Plus,
  QrCode,
  X,
} from 'lucide-react';
import type { FlaggedContainerItem } from '../utils/containerExtractor';
import { downloadQRCodePng } from '../utils/downloadImage';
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
  transferNonce = 0,
}) => {
  const [textLines, setTextLines] = useState('');
  const [flaggedItems, setFlaggedItems] = useState<FlaggedContainerItem[]>([]);
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  // Receive automatic Container ID transfers from Loading / Unloading
  useEffect(() => {
    if (transferNonce <= 0) return;
    const { unique } = deduplicatePreserveOrder(initialCodes || []);
    setTextLines(unique.join('\n'));
    setFlaggedItems(initialFlagged || []);
    setGeneratedCodes(unique);
    setError(null);
  }, [transferNonce, initialCodes, initialFlagged]);

  const handleGenerate = () => {
    setError(null);
    const { unique } = deduplicatePreserveOrder(textLines.split(/\r?\n/));
    if (unique.length === 0) {
      setError('Enter at least one line of text.');
      return;
    }
    setTextLines(unique.join('\n'));
    setGeneratedCodes(unique);
  };

  const handleDownload = async () => {
    const targets =
      generatedCodes.length > 0
        ? generatedCodes
        : deduplicatePreserveOrder(textLines.split(/\r?\n/)).unique;

    if (targets.length === 0) return;

    if (targets.length === 1) {
      const ok = await downloadQRCodePng(targets[0], undefined, 'ProPicker-BulkQR');
      if (ok) {
        setDownloaded(true);
        window.setTimeout(() => setDownloaded(false), 1600);
      }
      return;
    }

    // Download a crisp PNG sheet of up to 12 QR codes (current batch) for quick saving/printing
    try {
      const QRCode = (await import('qrcode')).default;
      const batch = targets.slice(0, 12);
      const cols = Math.min(3, batch.length);
      const rows = Math.ceil(batch.length / cols);
      const cellW = 300;
      const cellH = 340;
      const pad = 24;

      const canvas = document.createElement('canvas');
      canvas.width = cols * cellW + pad * 2;
      canvas.height = rows * cellH + pad * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      for (let i = 0; i < batch.length; i++) {
        const code = batch[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = pad + col * cellW;
        const y = pad + row * cellH;

        const qrCanvas = document.createElement('canvas');
        await QRCode.toCanvas(qrCanvas, code, {
          width: 240,
          margin: 1,
          errorCorrectionLevel: 'M',
        });

        ctx.drawImage(qrCanvas, x + (cellW - 240) / 2, y + 12, 240, 240);
        ctx.fillStyle = '#0F172A';
        ctx.font = 'bold 16px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const displayLabel = code.length > 26 ? `${code.slice(0, 25)}…` : code;
        ctx.fillText(displayLabel, x + cellW / 2, y + 264, cellW - 20);
      }

      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `ProPicker-BulkQR-${new Date().toISOString().slice(0, 10)}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setDownloaded(true);
      window.setTimeout(() => setDownloaded(false), 1600);
    } catch {
      // ignore download errors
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

  const hasContent = textLines.trim().length > 0 || generatedCodes.length > 0;

  return (
    <div className="mx-auto w-full max-w-5xl px-3 sm:px-5 py-3.5 space-y-4">
      <div className="flex items-center gap-2.5 no-print">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Picker"
          className="inline-flex items-center justify-center h-10 w-10 rounded-xl border border-sky-200 bg-white/95 hover:bg-sky-50 text-slate-700 shadow-[0_4px_12px_rgba(14,165,233,0.08)]"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="text-base sm:text-lg font-bold text-slate-900">Bulk QR</h1>
      </div>

      {/* Flagged OCR Fragments (Compact review chips only when present) */}
      {flaggedItems.length > 0 && (
        <section
          aria-label="Flagged IDs"
          className="rounded-2xl bg-amber-50/90 border border-amber-200 p-3 space-y-1.5 no-print"
        >
          {flaggedItems.map((item) => (
            <div
              key={item.raw}
              className="flex items-center justify-between gap-2 rounded-xl bg-white border border-amber-200/80 px-3 py-2"
            >
              <span className="font-mono text-xs font-semibold text-slate-900 break-all">
                {item.raw}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleAddFlaggedToReview(item.raw)}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold px-2.5 py-1.5 min-h-[34px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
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
        </section>
      )}

      {/* Clean Enter Text Card + Generate & Download Actions */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 space-y-3 no-print">
        <label htmlFor="bulk-text-lines" className="block text-sm font-semibold text-slate-900">
          Enter Text
        </label>

        <textarea
          id="bulk-text-lines"
          rows={6}
          value={textLines}
          onChange={(e) => setTextLines(e.target.value)}
          placeholder="Enter text (one per line)"
          className="w-full rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white p-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15"
        />

        {error && (
          <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={!textLines.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 disabled:opacity-45 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-3 min-h-[48px] transition-all"
          >
            <QrCode className="h-4 w-4 shrink-0" />
            Generate
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={!hasContent}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 disabled:opacity-45 text-[#0077FF] text-sm font-semibold px-4 py-3 min-h-[48px] transition-colors"
          >
            {downloaded ? (
              <Check className="h-4 w-4 shrink-0" />
            ) : (
              <Download className="h-4 w-4 shrink-0" />
            )}
            <span>{downloaded ? 'Downloaded' : 'Download'}</span>
          </button>
        </div>
      </section>

      {/* Paginated 12-per-page QR Grid */}
      <PaginatedQRGrid items={generatedCodes} showLabel={true} pageSize={12} />
    </div>
  );
};
