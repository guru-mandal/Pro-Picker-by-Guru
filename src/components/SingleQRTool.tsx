import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Download, Heart, QrCode } from 'lucide-react';
import { downloadQRCodePng } from '../utils/downloadImage';
import { QRCodeDisplay } from './QRCodeDisplay';

interface SingleQRToolProps {
  initialValue?: string;
  onBack: () => void;
  onLogHistory: (code: string) => void;
  isFavorite: (value: string) => boolean;
  onToggleFavorite: (value: string) => void;
}

const MAX_LENGTH = 1000;

export const SingleQRTool: React.FC<SingleQRToolProps> = ({
  initialValue = '',
  onBack,
  onLogHistory,
  isFavorite,
  onToggleFavorite,
}) => {
  const [text, setText] = useState(initialValue);
  const [generatedValue, setGeneratedValue] = useState(initialValue.trim());
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    if (initialValue) {
      const clipped = initialValue.slice(0, MAX_LENGTH);
      setText(clipped);
      setGeneratedValue(clipped.trim());
    }
  }, [initialValue]);

  const activeQR = generatedValue || text.trim();
  const savedAsFavorite = activeQR ? isFavorite(activeQR) : false;

  const handleGenerate = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setGeneratedValue(trimmed);
    onLogHistory(trimmed);
  };

  const handleDownload = async () => {
    if (!activeQR) return;
    const ok = await downloadQRCodePng(activeQR, undefined, 'ProPicker-QR');
    if (ok) {
      setDownloaded(true);
      window.setTimeout(() => setDownloaded(false), 1600);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-3 sm:px-5 py-3.5 space-y-4">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Picker"
          className="inline-flex items-center justify-center h-10 w-10 rounded-xl border border-sky-200 bg-white/95 hover:bg-sky-50 text-slate-700 shadow-[0_4px_12px_rgba(14,165,233,0.08)]"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="text-base sm:text-lg font-bold text-slate-900">Single QR</h1>
      </div>

      {/* Live QR Preview */}
      {activeQR && (
        <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-5 flex flex-col items-center justify-center text-center">
          <div className="relative rounded-xl border border-sky-100 p-2 bg-white shadow-[0_4px_14px_rgba(14,165,233,0.08)]">
            <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -left-0.5 h-3.5 w-3.5 rounded-tl-lg border-t-2 border-l-2 border-[#00B4DB]" />
            <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-tr-lg border-t-2 border-r-2 border-[#0066FF]" />
            <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-bl-lg border-b-2 border-l-2 border-[#00B4DB]" />
            <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-br-lg border-b-2 border-r-2 border-[#0066FF]" />
            <QRCodeDisplay value={activeQR} size={192} />
          </div>
          <p className="mt-3 font-mono text-sm font-semibold text-slate-800 break-all max-w-md select-all">
            {activeQR}
          </p>
          <button
            type="button"
            onClick={() => onToggleFavorite(activeQR)}
            aria-pressed={savedAsFavorite}
            className={`mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold min-h-[40px] transition-colors ${
              savedAsFavorite
                ? 'border-sky-200 bg-sky-50 text-[#0077FF] hover:bg-sky-100'
                : 'border-sky-200 bg-white text-slate-700 hover:bg-sky-50 hover:text-[#0077FF]'
            }`}
          >
            <Heart
              className={`h-4 w-4 shrink-0 ${
                savedAsFavorite ? 'fill-[#0077FF] text-[#0077FF]' : ''
              }`}
            />
            <span>{savedAsFavorite ? 'Saved in Favorites' : 'Add to Favorites'}</span>
          </button>
        </section>
      )}

      {/* Clean Enter Text Input + Generate & Download Actions */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 space-y-3">
        <label htmlFor="single-qr-input" className="block text-sm font-semibold text-slate-900">
          Enter Text
        </label>

        <textarea
          id="single-qr-input"
          rows={4}
          maxLength={MAX_LENGTH}
          value={text}
          onChange={(e) => {
            setText(e.target.value.slice(0, MAX_LENGTH));
            if (generatedValue && !e.target.value.trim()) {
              setGeneratedValue('');
            }
          }}
          placeholder="Enter text"
          className="w-full rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white p-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 resize-y"
        />

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={!text.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 disabled:opacity-45 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-3 min-h-[48px] transition-all"
          >
            <QrCode className="h-4 w-4 shrink-0" />
            Generate
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={!activeQR}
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
    </div>
  );
};
