import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Download,
  Mic,
  MicOff,
  Send,
} from 'lucide-react';
import { getProductBySkuEan, searchProductsLocal } from '../db/localDb';
import type { ProductRecord, WarehouseLocation } from '../types';
import {
  formatLocation,
  parseVoiceLocation,
  parseVoiceSkuOrEan,
} from '../utils/warehouseRules';
import { downloadBarcodePng, downloadQRCodePng } from '../utils/downloadImage';
import { BarcodeDisplay } from './BarcodeDisplay';
import { QRCodeDisplay } from './QRCodeDisplay';

interface VoiceQRScannerProps {
  currentLocation: WarehouseLocation;
  onDetectedLocation: (loc: WarehouseLocation) => void;
  onOpenLocation: (loc: WarehouseLocation) => void;
  onDetectedSkuEan?: (code: string, description?: string) => void;
  onOpenEan?: (code: string) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type VoiceResultState =
  | { kind: 'location'; location: WarehouseLocation }
  | {
      kind: 'sku-ean';
      code: string;
      product: ProductRecord | null;
      suggestions: ProductRecord[];
    };

export const VoiceQRScanner: React.FC<VoiceQRScannerProps> = ({
  currentLocation,
  onDetectedLocation,
  onOpenLocation,
  onDetectedSkuEan,
  onOpenEan,
}) => {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [manualPhrase, setManualPhrase] = useState('');
  const [result, setResult] = useState<VoiceResultState>({
    kind: 'location',
    location: currentLocation,
  });
  const [error, setError] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const micPermissionGrantedRef = useRef(false);
  const requestingPermissionRef = useRef(false);
  const latestHeardRef = useRef<string[]>([]);
  const evaluatedFinalRef = useRef(false);

  const isRepeatPhrase = (text: string) =>
    /(?:\d+\s*(?:times?|baar|bar|बार|टाइम्स?|x|\*|×)|\b(?:times?|baar|bar|बार|टाइम्स?|into|double|doble|dubble|dabal|dubal|dabble|डबल|triple|tripple|tripal|trible|ट्रिपल|quadruple)\b|\*|×)/i.test(
      text
    );

  const pickBestTranscriptCandidate = (candidates: string[]): string => {
    const unique = Array.from(new Set(candidates.map((c) => c.trim()).filter(Boolean)));
    if (unique.length <= 1) return unique[0] || '';
    // Prefer an alternative that cleanly parses as a location or SKU/EAN (especially with repeat words)
    for (const c of unique) {
      if (isRepeatPhrase(c) && parseVoiceSkuOrEan(c)) return c;
    }
    for (const c of unique) {
      if (!/^(sku|ean|barcode|bar\s+code)\b/i.test(c) && parseVoiceLocation(c).valid) return c;
    }
    for (const c of unique) {
      if (parseVoiceSkuOrEan(c)) return c;
    }
    return unique[0];
  };

  const handleEvaluatePhrase = async (phrase: string) => {
    const cleaned = phrase.trim();
    setTranscript(cleaned);
    setError(null);
    if (!cleaned) return;

    const startsWithSkuKeyword = /^(sku|ean|barcode|bar\s+code)\b/i.test(cleaned);
    const hasRepeatMultiplier = isRepeatPhrase(cleaned);

    // 1. Existing warehouse location recognition (skip if explicitly SKU/EAN or repeat-digit spoken)
    if (!startsWithSkuKeyword && !hasRepeatMultiplier) {
      const parsedLoc = parseVoiceLocation(cleaned);
      if (parsedLoc.valid) {
        setResult({ kind: 'location', location: parsedLoc.location });
        onDetectedLocation(parsedLoc.location);
        return;
      }
    }

    // 2. SKU / EAN voice code extraction (preserves leading zeros & exact characters)
    const parsedSku = parseVoiceSkuOrEan(cleaned);
    if (parsedSku) {
      const exactCode = parsedSku.code;
      const exactProduct = await getProductBySkuEan(exactCode);
      const searchRes = await searchProductsLocal(exactCode, 6);
      const matchedProduct = exactProduct || searchRes.exact || null;
      const finalCode = matchedProduct ? matchedProduct.skuEan : exactCode;
      const suggestions = searchRes.matches.filter((m) => m.skuEan !== finalCode);

      setResult({
        kind: 'sku-ean',
        code: finalCode,
        product: matchedProduct,
        suggestions,
      });
      onDetectedSkuEan?.(finalCode, matchedProduct?.description);
      return;
    }

    // 3. Fallback: match spoken product name or partial SKU directly in IndexedDB
    const dbFallback = await searchProductsLocal(cleaned, 6);
    if (dbFallback.exact || dbFallback.matches.length > 0) {
      const top = dbFallback.exact || dbFallback.matches[0];
      const suggestions = dbFallback.matches.filter((m) => m.skuEan !== top.skuEan);
      setResult({
        kind: 'sku-ean',
        code: top.skuEan,
        product: top,
        suggestions,
      });
      onDetectedSkuEan?.(top.skuEan, top.description);
      return;
    }

    setError(
      `Could not match a location, SKU, or EAN code from "${cleaned}". Say a location (e.g. "A 02 G 2") or SKU/EAN digits (e.g. "SKU 00123").`
    );
  };

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const ensureMicrophonePermission = async (): Promise<boolean> => {
    if (micPermissionGrantedRef.current) {
      return true;
    }

    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      try {
        const status = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (status.state === 'granted') {
          micPermissionGrantedRef.current = true;
          return true;
        }
      } catch {
        // Android WebView may not support querying 'microphone'; fall through to getUserMedia
      }
    }

    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        micPermissionGrantedRef.current = true;
        return true;
      } catch {
        micPermissionGrantedRef.current = false;
        setError('Microphone permission denied. Allow microphone access or type a phrase below.');
        return false;
      }
    }

    return true;
  };

  const toggleListening = async () => {
    if (requestingPermissionRef.current) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Speech recognition is unavailable on this browser. Enter a voice phrase below.');
      return;
    }

    setError(null);
    requestingPermissionRef.current = true;
    const hasPermission = await ensureMicrophonePermission();
    requestingPermissionRef.current = false;
    if (!hasPermission) {
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-IN';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 3;

      latestHeardRef.current = [];
      evaluatedFinalRef.current = false;

      rec.onresult = (event) => {
        const primaryParts: string[] = [];
        const altCandidates: string[] = [];
        let isFinal = false;

        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          if (res[0]?.transcript) {
            primaryParts.push(res[0].transcript);
          }
          if (res.isFinal) {
            isFinal = true;
          }
        }

        const primaryFull = primaryParts.join(' ').trim();
        if (primaryFull) {
          altCandidates.push(primaryFull);
        }

        // Collect alternative transcriptions from the latest result segment (helps when Android STT mishears "4 time zero")
        const lastRes = event.results[event.results.length - 1];
        if (lastRes && lastRes.length > 1) {
          const prefix = primaryParts.slice(0, -1).join(' ').trim();
          for (let a = 1; a < lastRes.length; a++) {
            const altText = lastRes[a]?.transcript?.trim();
            if (altText) {
              altCandidates.push(prefix ? `${prefix} ${altText}` : altText);
            }
          }
        }

        if (altCandidates.length > 0) {
          latestHeardRef.current = altCandidates;
          setTranscript(primaryFull || altCandidates[0]);
        }

        if (isFinal && altCandidates.length > 0) {
          evaluatedFinalRef.current = true;
          const best = pickBestTranscriptCandidate(altCandidates);
          if (best) {
            void handleEvaluatePhrase(best);
          }
        }
      };

      rec.onerror = (e) => {
        setListening(false);
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          micPermissionGrantedRef.current = false;
          setError('Microphone permission denied. Allow microphone access or type a phrase below.');
        } else if (e.error !== 'no-speech') {
          setError(`Voice recognition error: ${e.error}`);
        }
      };

      rec.onend = () => {
        setListening(false);
        // Android WebView SpeechRecognition sometimes ends with interim results only — evaluate them cleanly!
        if (!evaluatedFinalRef.current && latestHeardRef.current.length > 0) {
          evaluatedFinalRef.current = true;
          const best = pickBestTranscriptCandidate(latestHeardRef.current);
          if (best) {
            void handleEvaluatePhrase(best);
          }
        }
      };

      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      setError('Unable to start microphone.');
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualPhrase.trim()) return;
    void handleEvaluatePhrase(manualPhrase.trim());
  };

  const handleDownloadResult = async () => {
    let ok = false;
    if (result.kind === 'location') {
      ok = await downloadQRCodePng(formatLocation(result.location), undefined, 'ProPicker-Voice');
    } else {
      ok = downloadBarcodePng(result.code, result.product?.description, 'ProPicker-SKU');
    }
    if (ok) {
      setDownloaded(true);
      window.setTimeout(() => setDownloaded(false), 1600);
    }
  };

  const handleSelectSuggestion = (prod: ProductRecord) => {
    setResult((prev) =>
      prev.kind === 'sku-ean'
        ? {
            kind: 'sku-ean',
            code: prod.skuEan,
            product: prod,
            suggestions: prev.suggestions.filter((s) => s.skuEan !== prod.skuEan),
          }
        : prev
    );
    onDetectedSkuEan?.(prod.skuEan, prod.description);
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-3 sm:px-5 py-3 flex flex-col gap-3">
      {/* Top: Generated Location QR OR Matched SKU/EAN Barcode & Product Info */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 sm:p-5 flex flex-col items-center text-center">
        {result.kind === 'location' ? (
          <>
            <div className="relative rounded-xl border border-sky-100 bg-white p-1.5 shadow-[0_4px_14px_rgba(14,165,233,0.08)]">
              <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -left-0.5 h-3.5 w-3.5 rounded-tl-lg border-t-2 border-l-2 border-[#00B4DB]" />
              <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-tr-lg border-t-2 border-r-2 border-[#0066FF]" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-bl-lg border-b-2 border-l-2 border-[#00B4DB]" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-br-lg border-b-2 border-r-2 border-[#0066FF]" />
              <QRCodeDisplay value={formatLocation(result.location)} size={156} />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tracking-wider text-slate-900 select-all">
              {formatLocation(result.location)}
            </div>
            {transcript && (
              <p className="mt-1 text-xs text-slate-500">
                Heard: <span className="font-medium text-slate-800">&ldquo;{transcript}&rdquo;</span>
              </p>
            )}
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onOpenLocation(result.location)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0077FF] hover:text-[#0055CC] min-h-[36px] px-2.5"
              >
                Open in Location QR
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadResult()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-[#0077FF] text-xs font-semibold px-3 py-1.5 min-h-[36px]"
              >
                {downloaded ? <Check className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                <span>{downloaded ? 'Downloaded' : 'Download'}</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="w-full max-w-sm rounded-xl border border-sky-100 bg-white p-2.5 shadow-[0_4px_14px_rgba(14,165,233,0.08)]">
              <BarcodeDisplay value={result.code} height={74} displayValue={true} />
            </div>

            {result.product ? (
              <div className="mt-3 max-w-md space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0077FF]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>SKU / EAN Match</span>
                </div>
                <p className="text-base font-semibold text-slate-900 leading-snug">
                  {result.product.description || result.product.skuEan}
                </p>
                <p className="font-mono text-sm font-bold text-slate-800 select-all">
                  {result.product.skuEan}
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-0.5">
                <p className="font-mono text-lg font-bold text-slate-900 select-all">
                  {result.code}
                </p>
                <p className="text-xs text-slate-500">
                  SKU / EAN Code · Not listed in local database
                </p>
              </div>
            )}

            {transcript && (
              <p className="mt-1 text-xs text-slate-500">
                Heard: <span className="font-medium text-slate-800">&ldquo;{transcript}&rdquo;</span>
              </p>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              {onOpenEan && (
                <button
                  type="button"
                  onClick={() => onOpenEan(result.code)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-xs font-semibold px-3.5 py-2 min-h-[38px]"
                >
                  Open in EAN CODE
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleDownloadResult()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-[#0077FF] text-xs font-semibold px-3.5 py-2 min-h-[38px]"
              >
                {downloaded ? <Check className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                <span>{downloaded ? 'Downloaded' : 'Download'}</span>
              </button>
            </div>

            {result.suggestions.length > 0 && (
              <div className="mt-3 w-full border-t border-sky-100 pt-2.5 text-left space-y-1">
                <p className="text-[11px] font-semibold text-sky-700/80 px-1">Related Matches</p>
                <div className="divide-y divide-sky-100/70 rounded-xl border border-sky-100 overflow-hidden bg-sky-50/30">
                  {result.suggestions.slice(0, 4).map((item) => (
                    <button
                      key={item.skuEan}
                      type="button"
                      onClick={() => handleSelectSuggestion(item)}
                      className="w-full px-3 py-2 text-left hover:bg-sky-50 flex items-center justify-between gap-2 min-h-[42px]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                          {item.skuEan}
                        </div>
                        <div className="text-[11px] text-slate-600 truncate">
                          {item.description || '—'}
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-[#0077FF] shrink-0">
                        Select
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Microphone Card directly below result preview */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={toggleListening}
            aria-label={listening ? 'Stop voice recognition' : 'Start voice recognition'}
            className={`h-20 w-20 rounded-full flex items-center justify-center transition-all active:scale-95 ${
              listening
                ? 'bg-red-600 hover:bg-red-700 text-white ring-8 ring-red-100 shadow-md shadow-red-500/20'
                : 'bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white ring-8 ring-sky-100/90 shadow-md shadow-blue-500/20'
            }`}
          >
            {listening ? <MicOff className="h-8 w-8" /> : <Mic className="h-8 w-8" />}
          </button>
          <span className="mt-3 text-sm font-semibold text-slate-800">
            {listening ? 'Listening... Tap to stop' : 'Tap to Speak Location, SKU, or EAN'}
          </span>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Manual Phrase Input */}
        <form onSubmit={handleManualSubmit} className="flex gap-2">
          <input
            type="text"
            value={manualPhrase}
            onChange={(e) => setManualPhrase(e.target.value)}
            placeholder="Location, SKU, or EAN (e.g. A 2 G 2 or 00123)"
            aria-label="Manual voice phrase input"
            className="flex-1 rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[44px]"
          />
          <button
            type="submit"
            aria-label="Parse voice input"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 min-h-[44px] shrink-0 transition-all"
          >
            <Send className="h-4 w-4" />
            Go
          </button>
        </form>
      </section>
    </div>
  );
};
