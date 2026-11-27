import React, { useState } from 'react';
import { ArrowLeft, QrCode, Trash2 } from 'lucide-react';
import { QRCodeDisplay } from './QRCodeDisplay';

interface SingleQRToolProps {
  onBack: () => void;
  onLogHistory: (code: string) => void;
}

const MAX_LENGTH = 1000;

export const SingleQRTool: React.FC<SingleQRToolProps> = ({ onBack, onLogHistory }) => {
  const [text, setText] = useState('');
  const [generatedValue, setGeneratedValue] = useState('');

  const activeQR = generatedValue || text.trim();

  const handleGenerate = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setGeneratedValue(trimmed);
    onLogHistory(trimmed);
  };

  const handleRemoveAll = () => {
    setText('');
    setGeneratedValue('');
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

      {/* Live QR Preview Card */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-5 flex flex-col items-center justify-center text-center min-h-[248px]">
        {activeQR ? (
          <>
            <div className="relative rounded-xl border border-sky-100 p-2 bg-white shadow-[0_4px_14px_rgba(14,165,233,0.08)]">
              <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -left-0.5 h-3.5 w-3.5 rounded-tl-lg border-t-2 border-l-2 border-[#00B4DB]" />
              <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-tr-lg border-t-2 border-r-2 border-[#0066FF]" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-bl-lg border-b-2 border-l-2 border-[#00B4DB]" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-br-lg border-b-2 border-r-2 border-[#0066FF]" />
              <QRCodeDisplay value={activeQR} size={192} />
            </div>
            <p className="mt-3 font-mono text-sm font-semibold text-slate-800 break-all max-w-md">
              {activeQR}
            </p>
          </>
        ) : (
          <div className="flex flex-col items-center text-slate-400">
            <div className="h-14 w-14 rounded-2xl bg-sky-50 border border-sky-100 flex items-center justify-center mb-2.5">
              <QrCode className="h-7 w-7 text-[#0077FF]" />
            </div>
            <p className="text-sm font-medium text-slate-600">Live QR Preview</p>
            <p className="text-xs text-slate-400 mt-0.5">Type text below to preview and generate.</p>
          </div>
        )}
      </section>

      {/* Enter Text Card */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <label htmlFor="single-qr-input" className="text-sm font-semibold text-slate-900">
            Enter Text
          </label>
          <span className="text-xs font-mono text-sky-700/75 tabular-nums">
            {text.length}/{MAX_LENGTH}
          </span>
        </div>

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
          placeholder="Enter text, SKU, bin code, or container ID..."
          className="w-full rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white p-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 resize-y"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={!text.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 disabled:opacity-45 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-3 min-h-[48px] transition-all"
          >
            <QrCode className="h-4 w-4" />
            Generate QR Code
          </button>
          <button
            type="button"
            onClick={handleRemoveAll}
            disabled={!text && !generatedValue}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 disabled:opacity-45 text-slate-700 text-sm font-semibold px-4 py-3 min-h-[48px] transition-colors"
          >
            <Trash2 className="h-4 w-4" />
            Remove All
          </button>
        </div>
      </section>
    </div>
  );
};
