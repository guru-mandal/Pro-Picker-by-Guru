import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { createWorker, type Worker as TesseractWorker } from 'tesseract.js';
import {
  AlertCircle,
  ArrowUpRight,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Download,
  Flashlight,
  RefreshCw,
  RotateCcw,
  SwitchCamera,
  Upload,
} from 'lucide-react';
import { getProductBySkuEan } from '../db/localDb';
import type { ProductRecord, WarehouseLocation } from '../types';
import {
  extractValidLocationFromText,
  padBay,
  parseManualLocation,
} from '../utils/warehouseRules';
import { downloadBarcodePng, downloadQRCodePng } from '../utils/downloadImage';
import { QRCodeDisplay } from './QRCodeDisplay';
import { BarcodeDisplay } from './BarcodeDisplay';

interface CameraOCRScannerProps {
  onSyncLocation?: (loc: WarehouseLocation) => void;
  onOpenLocation: (loc: WarehouseLocation) => void;
  onOpenEan: (code: string) => void;
  onLogHistory: (type: 'camera-location' | 'camera-ean', code: string, description?: string) => void;
}

const SCAN_FPS = 15;
const SCAN_INTERVAL_MS = Math.round(1000 / SCAN_FPS); // ~67ms (15 FPS)
const DUPLICATE_COOLDOWN_MS = 1500; // 1.5s duplicate cooldown
const STRICT_BIN_LOCATION_REGEX = /^[A-Za-z]-\d{1,2}-[A-Za-z]-\d{1,2}$/;

interface BinLocationParts {
  zone: string;
  bay: string;
  rack: string;
  bin: string;
}

type DetectedResult =
  | {
      kind: 'location';
      formatted: string;
      parts: BinLocationParts;
      location: WarehouseLocation | null;
      source: 'barcode' | 'ocr';
    }
  | {
      kind: 'ean';
      code: string;
      product: ProductRecord | null;
      source: 'barcode' | 'ocr';
    };

function createConfiguredZxingReader(): BrowserMultiFormatReader {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.QR_CODE,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.CODE_93,
    BarcodeFormat.ITF,
    BarcodeFormat.CODABAR,
  ]);
  return new BrowserMultiFormatReader(hints);
}

/**
 * Matches Bin Locations in `/^[A-Za-z]-\d{1,2}-[A-Za-z]-\d{1,2}$/` (uppercased)
 * or valid warehouse rack locations extracted from OCR text.
 */
export function parseScannedBinLocation(rawText: string): {
  formatted: string;
  parts: BinLocationParts;
  location: WarehouseLocation | null;
} | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1. Direct bin pattern: /^[A-Za-z]-\d{1,2}-[A-Za-z]-\d{1,2}$/
  if (STRICT_BIN_LOCATION_REGEX.test(trimmed)) {
    const upper = trimmed.toUpperCase();
    const warehouseParsed = parseManualLocation(upper);
    if (warehouseParsed.valid) {
      return {
        formatted: warehouseParsed.formatted,
        parts: {
          zone: warehouseParsed.location.zone,
          bay: padBay(warehouseParsed.location.bay),
          rack: warehouseParsed.location.rack,
          bin: warehouseParsed.location.bin,
        },
        location: warehouseParsed.location,
      };
    }

    const [zone, bayRaw, rack, bin] = upper.split('-');
    const bayPadded = bayRaw.padStart(2, '0');
    return {
      formatted: `${zone}-${bayPadded}-${rack}-${bin}`,
      parts: { zone, bay: bayPadded, rack, bin },
      location: null,
    };
  }

  // 2. Strict warehouse location embedded in OCR or QR text
  const locMatch = extractValidLocationFromText(trimmed);
  if (locMatch) {
    return {
      formatted: locMatch.formatted,
      parts: {
        zone: locMatch.location.zone,
        bay: padBay(locMatch.location.bay),
        rack: locMatch.location.rack,
        bin: locMatch.location.bin,
      },
      location: locMatch.location,
    };
  }

  return null;
}

/**
 * Extracts printed SKU/EAN candidates from OCR text while preserving exact characters,
 * hyphens, and leading zeros (never converting to numbers).
 */
async function matchOcrSkuCandidate(
  text: string
): Promise<{ code: string; product: ProductRecord | null } | null> {
  if (!text) return null;

  const rawTokens = text.match(/[A-Za-z0-9][A-Za-z0-9-_]{3,31}/g) || [];
  const seen = new Set<string>();
  const uniqueTokens: string[] = [];
  for (const tok of rawTokens) {
    const clean = tok.replace(/^[-_]+|[-_]+$/g, '');
    if (clean.length >= 4 && !seen.has(clean)) {
      seen.add(clean);
      uniqueTokens.push(clean);
    }
  }

  const sortedByLength = [...uniqueTokens].sort((a, b) => b.length - a.length);
  for (const candidate of sortedByLength) {
    const exactProduct = await getProductBySkuEan(candidate);
    if (exactProduct) {
      return { code: exactProduct.skuEan, product: exactProduct };
    }
  }

  const labeledMatch = text.match(
    /\b(?:SKU|EAN|ITEM|CODE|BARCODE)\s*(?:ID|NO|#|:|-)?\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9-_]{3,24})\b/i
  );
  if (labeledMatch && /\d/.test(labeledMatch[1])) {
    const code = labeledMatch[1].trim();
    const product = (await getProductBySkuEan(code)) || null;
    return { code, product };
  }

  const numericMatches = text.match(/(?:^|[^\d])(\d{8,14})(?=$|[^\d])/g);
  if (numericMatches && numericMatches.length > 0) {
    const digitsOnly = numericMatches.map((m) => m.replace(/[^\d]/g, ''));
    const preferred =
      digitsOnly.find((m) => m.length === 13) ||
      digitsOnly.find((m) => m.length === 12) ||
      digitsOnly.find((m) => m.length === 8) ||
      digitsOnly[0];
    if (preferred) {
      const product = (await getProductBySkuEan(preferred)) || null;
      return { code: preferred, product };
    }
  }

  return null;
}

export const CameraOCRScanner: React.FC<CameraOCRScannerProps> = ({
  onSyncLocation,
  onOpenLocation,
  onOpenEan,
  onLogHistory,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ocrWorkerRef = useRef<TesseractWorker | null>(null);
  const zxingReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const scanningLoopRef = useRef<number | null>(null);
  const frameBusyRef = useRef(false);
  const ocrRunningRef = useRef(false);
  const lastOcrTimestampRef = useRef(0);
  // 2-frame consensus guard for unknown live 1D barcode scans (fast ~134ms at 15 FPS)
  const lastBarcodeCandidateRef = useRef<{ text: string; ts: number } | null>(null);
  // 1.5s duplicate cooldown per accepted scan
  const lastAcceptedScanRef = useRef<{ code: string; ts: number } | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [autoDetect, setAutoDetect] = useState(true);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detected, setDetected] = useState<DetectedResult | null>(null);
  const [downloadedKey, setDownloadedKey] = useState<string | null>(null);

  const getOcrWorker = useCallback(async () => {
    if (!ocrWorkerRef.current) {
      const worker = await createWorker('eng');
      ocrWorkerRef.current = worker;
    }
    return ocrWorkerRef.current;
  }, []);

  const stopCamera = useCallback(() => {
    if (scanningLoopRef.current !== null) {
      window.clearInterval(scanningLoopRef.current);
      scanningLoopRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    frameBusyRef.current = false;
    lastBarcodeCandidateRef.current = null;
    setCameraActive(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const isWithinDuplicateCooldown = (code: string, enforceCooldown: boolean): boolean => {
    if (!enforceCooldown) return false;
    const prev = lastAcceptedScanRef.current;
    if (!prev) return false;
    return prev.code === code && Date.now() - prev.ts < DUPLICATE_COOLDOWN_MS;
  };

  const recordAcceptedScan = (code: string) => {
    lastAcceptedScanRef.current = { code, ts: Date.now() };
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(50);
      } catch {
        // ignore unsupported vibrate errors
      }
    }
  };

  const handleDetectedText = useCallback(
    async (
      rawText: string,
      source: 'barcode' | 'ocr',
      options?: { requireConsensus?: boolean; enforceCooldown?: boolean }
    ): Promise<boolean> => {
      const exactText = rawText.trim();
      if (!exactText) return false;

      const enforceCooldown = options?.enforceCooldown ?? true;

      // 1. Auto-detect Bin Locations (/^[A-Za-z]-\d{1,2}-[A-Za-z]-\d{1,2}$/ or rack label)
      const binMatch = parseScannedBinLocation(exactText);
      if (binMatch) {
        if (isWithinDuplicateCooldown(binMatch.formatted, enforceCooldown)) {
          return false;
        }
        recordAcceptedScan(binMatch.formatted);
        if (binMatch.location) {
          onSyncLocation?.(binMatch.location);
        }
        setDetected({
          kind: 'location',
          formatted: binMatch.formatted,
          parts: binMatch.parts,
          location: binMatch.location,
          source,
        });
        setDownloadedKey(null);
        setErrorMsg(null);
        onLogHistory('camera-location', binMatch.formatted);
        return true;
      }

      // 2. Auto-detect numeric/alphanumeric SKU & 1D/2D EAN barcodes
      if (source === 'barcode') {
        const product = (await getProductBySkuEan(exactText)) || null;
        if (!product && exactText.length < 4) {
          return false;
        }

        const finalCode = product ? product.skuEan : exactText;
        if (isWithinDuplicateCooldown(finalCode, enforceCooldown)) {
          return false;
        }

        // Fast 2-frame consensus (~134ms at 15 FPS) for unknown live 1D barcodes to avoid partial misreads
        if (options?.requireConsensus && !product) {
          const now = Date.now();
          const prev = lastBarcodeCandidateRef.current;
          if (!prev || prev.text !== exactText || now - prev.ts > 700) {
            lastBarcodeCandidateRef.current = { text: exactText, ts: now };
            return false;
          }
        }

        lastBarcodeCandidateRef.current = null;
        recordAcceptedScan(finalCode);
        setDetected({
          kind: 'ean',
          code: finalCode,
          product,
          source,
        });
        setDownloadedKey(null);
        setErrorMsg(null);
        onLogHistory('camera-ean', finalCode, product?.description);
        return true;
      }

      // 3. OCR fallback: look up exact tokens in IndexedDB SKU database first, then printed codes
      const ocrMatch = await matchOcrSkuCandidate(exactText);
      if (ocrMatch) {
        if (isWithinDuplicateCooldown(ocrMatch.code, enforceCooldown)) {
          return false;
        }
        recordAcceptedScan(ocrMatch.code);
        setDetected({
          kind: 'ean',
          code: ocrMatch.code,
          product: ocrMatch.product,
          source: 'ocr',
        });
        setDownloadedKey(null);
        setErrorMsg(null);
        onLogHistory('camera-ean', ocrMatch.code, ocrMatch.product?.description);
        return true;
      }

      return false;
    },
    [onLogHistory, onSyncLocation]
  );

  const captureFrameToCanvas = useCallback((): HTMLCanvasElement | null => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) return null;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    canvas.width = vw;
    canvas.height = vh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, vw, vh);
    return canvas;
  }, []);

  const scanCurrentFrame = useCallback(
    async (runOcr: boolean, manual = false): Promise<boolean> => {
      if (frameBusyRef.current && !manual) return false;
      frameBusyRef.current = true;

      try {
        const canvas = captureFrameToCanvas();
        if (!canvas) return false;

        // Fast 15 FPS 1D/2D barcode & QR decode via ZXing
        if (!zxingReaderRef.current) {
          zxingReaderRef.current = createConfiguredZxingReader();
        }
        try {
          const result = zxingReaderRef.current.decodeFromCanvas(canvas);
          if (result) {
            const matched = await handleDetectedText(result.getText(), 'barcode', {
              requireConsensus: !manual,
              enforceCooldown: !manual,
            });
            if (matched) return true;
          }
        } catch {
          // Normal when no barcode is visible in the current frame
        }

        // Periodic or manual offline OCR for printed rack labels & SKU codes
        if (runOcr && !ocrRunningRef.current) {
          const now = Date.now();
          if (!manual && now - lastOcrTimestampRef.current < 1500) return false;
          lastOcrTimestampRef.current = now;
          ocrRunningRef.current = true;
          try {
            const worker = await getOcrWorker();
            const cropCanvas = document.createElement('canvas');
            const cw = Math.floor(canvas.width * 0.82);
            const ch = Math.floor(canvas.height * 0.58);
            cropCanvas.width = cw;
            cropCanvas.height = ch;
            const cctx = cropCanvas.getContext('2d');
            if (cctx) {
              cctx.drawImage(
                canvas,
                Math.floor((canvas.width - cw) / 2),
                Math.floor((canvas.height - ch) / 2),
                cw,
                ch,
                0,
                0,
                cw,
                ch
              );
              const { data } = await worker.recognize(cropCanvas);
              if (data.text) {
                return await handleDetectedText(data.text, 'ocr', {
                  requireConsensus: false,
                  enforceCooldown: !manual,
                });
              }
            }
          } catch {
            // Ignore transient OCR frame errors
          } finally {
            ocrRunningRef.current = false;
          }
        }

        return false;
      } finally {
        frameBusyRef.current = false;
      }
    },
    [captureFrameToCanvas, getOcrWorker, handleDetectedText]
  );

  const startCamera = useCallback(
    async (mode: 'environment' | 'user' = facingMode) => {
      setErrorMsg(null);
      setDownloadedKey(null);
      lastAcceptedScanRef.current = null;
      stopCamera();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErrorMsg('Camera API is unavailable on this browser. Use Upload Photo instead.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          setTorchSupported(Boolean(caps.torch));
        } else {
          setTorchSupported(false);
        }

        setCameraActive(true);
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg(
            'Camera permission was denied. Allow camera access in your browser/app settings, then tap Retry Camera or use Upload Photo.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMsg('No camera detected on this device. Use Upload Photo instead.');
        } else {
          const msg = err instanceof Error ? err.message : 'Unable to access camera.';
          setErrorMsg(`Camera error: ${msg}`);
        }
      }
    },
    [facingMode, stopCamera]
  );

  // Continuous 15 FPS auto-capture loop with 1.5s duplicate cooldown
  useEffect(() => {
    if (!cameraActive || !autoDetect) {
      if (scanningLoopRef.current !== null) {
        window.clearInterval(scanningLoopRef.current);
        scanningLoopRef.current = null;
      }
      return;
    }

    scanningLoopRef.current = window.setInterval(() => {
      void scanCurrentFrame(true, false);
    }, SCAN_INTERVAL_MS);

    return () => {
      if (scanningLoopRef.current !== null) {
        window.clearInterval(scanningLoopRef.current);
        scanningLoopRef.current = null;
      }
    };
  }, [cameraActive, autoDetect, scanCurrentFrame]);

  useEffect(() => {
    return () => {
      stopCamera();
      if (ocrWorkerRef.current) {
        ocrWorkerRef.current.terminate().catch(() => {});
        ocrWorkerRef.current = null;
      }
    };
  }, [stopCamera]);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) {
      setErrorMsg('Torch / flash is not supported on this camera.');
      return;
    }
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
      setErrorMsg(null);
    } catch {
      setErrorMsg('Unable to toggle torch on this device.');
    }
  };

  const handleSwitchCamera = () => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
    if (cameraActive) {
      void startCamera(nextMode);
    }
  };

  const handleManualCapture = async () => {
    if (!cameraActive) return;
    setBusyMessage('Scanning frame...');
    setErrorMsg(null);
    lastOcrTimestampRef.current = 0;
    const matched = await scanCurrentFrame(true, true);
    setBusyMessage(null);
    if (!matched) {
      setErrorMsg('No valid bin location or SKU/EAN barcode detected. Hold steady and try again.');
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setDetected(null);
    setDownloadedKey(null);
    setBusyMessage('Reading barcode and label text offline...');

    const imgUrl = URL.createObjectURL(file);
    try {
      if (!zxingReaderRef.current) {
        zxingReaderRef.current = createConfiguredZxingReader();
      }
      try {
        const zxingRes = await zxingReaderRef.current.decodeFromImageUrl(imgUrl);
        if (zxingRes) {
          const ok = await handleDetectedText(zxingRes.getText(), 'barcode', {
            requireConsensus: false,
            enforceCooldown: false,
          });
          if (ok) {
            setBusyMessage(null);
            return;
          }
        }
      } catch {
        // Fall back to offline OCR
      }

      const worker = await getOcrWorker();
      const { data } = await worker.recognize(imgUrl);
      const matched = await handleDetectedText(data.text || '', 'ocr', {
        requireConsensus: false,
        enforceCooldown: false,
      });
      if (!matched) {
        setErrorMsg('No valid bin location or SKU/EAN code detected in this photo.');
      }
    } catch {
      setErrorMsg('Failed to process uploaded photo offline.');
    } finally {
      URL.revokeObjectURL(imgUrl);
      setBusyMessage(null);
    }
  };

  const handleDownloadDetectedQR = async (code: string, subtitle?: string) => {
    const ok = await downloadQRCodePng(code, subtitle, 'ProPicker-Scan-QR');
    if (ok) {
      setDownloadedKey('qr');
      window.setTimeout(() => setDownloadedKey(null), 1600);
    }
  };

  const handleDownloadDetectedBarcode = (code: string, subtitle?: string) => {
    const ok = downloadBarcodePng(code, subtitle, 'ProPicker-Scan-Barcode');
    if (ok) {
      setDownloadedKey('barcode');
      window.setTimeout(() => setDownloadedKey(null), 1600);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-3 sm:px-5 py-3.5 space-y-4">
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] overflow-hidden">
        {/* Camera Viewport */}
        <div className="relative bg-slate-950 aspect-[4/3] sm:aspect-[16/10] w-full flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Scanning Reticle Overlay */}
          {cameraActive && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6">
              <div className="w-full max-w-xs aspect-[16/9] border-2 border-[#00B4DB] rounded-xl shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
              <p className="mt-4 text-xs font-medium text-white bg-slate-900/80 px-3 py-1.5 rounded-lg">
                Auto-capturing Bin Locations, SKUs &amp; 1D/2D EAN barcodes
              </p>
            </div>
          )}

          {/* Idle State */}
          {!cameraActive && !detected && (
            <div className="flex flex-col items-center justify-center text-center px-6 py-8">
              <div className="h-14 w-14 rounded-2xl bg-slate-800 flex items-center justify-center text-sky-400 mb-3">
                <Camera className="h-7 w-7" />
              </div>
              <p className="text-sm font-medium text-slate-200">
                Point at Bin Locations, SKU labels, or 1D/2D EAN barcodes.
              </p>
              <button
                type="button"
                onClick={() => void startCamera(facingMode)}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 font-semibold text-sm px-5 py-3 transition-all min-h-[48px]"
              >
                <Camera className="h-4 w-4" />
                Open Camera
              </button>
            </div>
          )}

          {/* Processing Overlay */}
          {busyMessage && (
            <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-3 text-white p-4">
              <RefreshCw className="h-6 w-6 animate-spin text-sky-400" />
              <p className="text-sm font-medium">{busyMessage}</p>
            </div>
          )}
        </div>

        {/* Scanner Controls Bar */}
        <div className="p-3.5 sm:p-4 border-t border-sky-100 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {cameraActive ? (
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold px-3.5 py-2.5 min-h-[44px] whitespace-nowrap"
              >
                <CameraOff className="h-4 w-4" />
                Stop Camera
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startCamera(facingMode)}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-xs sm:text-sm font-semibold px-3.5 py-2.5 min-h-[44px] whitespace-nowrap transition-all"
              >
                <Camera className="h-4 w-4" />
                {errorMsg ? 'Retry Camera' : 'Start Camera'}
              </button>
            )}

            {/* Auto-Detect Toggle */}
            <button
              type="button"
              onClick={() => setAutoDetect((prev) => !prev)}
              aria-pressed={autoDetect}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-semibold min-h-[44px] whitespace-nowrap transition-colors ${
                autoDetect
                  ? 'border-sky-300 bg-sky-50 text-[#0077FF]'
                  : 'border-sky-200 bg-white text-slate-700 hover:bg-sky-50/70'
              }`}
            >
              Auto-Detect: {autoDetect ? 'ON' : 'OFF'}
            </button>

            {cameraActive && (
              <button
                type="button"
                onClick={() => void handleManualCapture()}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-xs sm:text-sm font-semibold px-3.5 py-2.5 min-h-[44px] whitespace-nowrap transition-all"
              >
                Capture Now
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleToggleTorch()}
              disabled={!cameraActive}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs sm:text-sm font-medium min-h-[44px] whitespace-nowrap transition-colors ${
                torchOn
                  ? 'border-amber-500 bg-amber-50 text-amber-800'
                  : 'border-sky-200 bg-white text-slate-700 hover:bg-sky-50/70 disabled:opacity-45'
              }`}
            >
              <Flashlight className="h-4 w-4" />
              Torch
            </button>

            <button
              type="button"
              onClick={handleSwitchCamera}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 px-3 py-2.5 text-xs sm:text-sm font-medium text-slate-700 min-h-[44px] whitespace-nowrap"
            >
              <SwitchCamera className="h-4 w-4" />
              Switch Camera
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 px-3 py-2.5 text-xs sm:text-sm font-medium text-slate-700 min-h-[44px] whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              Upload Photo
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoUpload}
              className="hidden"
            />

            {detected && !cameraActive && (
              <button
                type="button"
                onClick={() => {
                  setDetected(null);
                  setErrorMsg(null);
                  void startCamera(facingMode);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 px-3.5 py-2.5 text-xs sm:text-sm font-semibold min-h-[44px] whitespace-nowrap transition-all"
              >
                <RotateCcw className="h-4 w-4" />
                Scan Again
              </button>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs sm:text-sm text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      </section>

      {/* Auto-Captured Result Card */}
      {detected && (
        <section
          aria-label="Scan Result"
          className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-5 flex flex-col items-center text-center"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0077FF] mb-3">
            <CheckCircle2 className="h-4 w-4" />
            <span>
              {detected.kind === 'location'
                ? `Bin Location Auto-Captured (${detected.source === 'barcode' ? 'QR / Barcode' : 'OCR'})`
                : `SKU / EAN Auto-Captured (${detected.source === 'barcode' ? 'Barcode' : 'OCR'})`}
            </span>
          </div>

          {detected.kind === 'location' ? (
            <>
              <div className="relative rounded-xl border border-sky-100 bg-white p-1.5 shadow-[0_4px_14px_rgba(14,165,233,0.08)]">
                <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -left-0.5 h-3.5 w-3.5 rounded-tl-lg border-t-2 border-l-2 border-[#00B4DB]" />
                <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-tr-lg border-t-2 border-r-2 border-[#0066FF]" />
                <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-bl-lg border-b-2 border-l-2 border-[#00B4DB]" />
                <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-br-lg border-b-2 border-r-2 border-[#0066FF]" />
                <QRCodeDisplay value={detected.formatted} size={172} />
              </div>

              <div className="mt-3 font-mono text-2xl font-bold text-slate-900 tracking-wider select-all">
                {detected.formatted}
              </div>

              {/* Filled ZONE / BAY / RACK / BIN breakdown */}
              <div className="mt-3 grid grid-cols-4 gap-2 w-full max-w-xs">
                {[
                  { label: 'ZONE', val: detected.parts.zone },
                  { label: 'BAY', val: detected.parts.bay },
                  { label: 'RACK', val: detected.parts.rack },
                  { label: 'BIN', val: detected.parts.bin },
                ].map((slot) => (
                  <div
                    key={slot.label}
                    className="rounded-xl bg-sky-50/70 border border-sky-100 py-1.5 px-2"
                  >
                    <div className="text-[10px] font-bold tracking-wider text-sky-700/80">
                      {slot.label}
                    </div>
                    <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {slot.val}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                {detected.location && (
                  <button
                    type="button"
                    onClick={() => onOpenLocation(detected.location!)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-2.5 min-h-[44px] transition-all"
                  >
                    Open in Location QR
                    <ArrowUpRight className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDownloadDetectedQR(detected.formatted)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-[#0077FF] text-sm font-semibold px-4 py-2.5 min-h-[44px]"
                >
                  {downloadedKey === 'qr' ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {downloadedKey === 'qr' ? 'Downloaded' : 'Download PNG'}
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Auto-generated QR Code & Barcode for scanned SKU / EAN */}
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4 w-full">
                <div className="relative rounded-xl border border-sky-100 bg-white p-1.5 shadow-[0_4px_14px_rgba(14,165,233,0.08)] shrink-0">
                  <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -left-0.5 h-3.5 w-3.5 rounded-tl-lg border-t-2 border-l-2 border-[#00B4DB]" />
                  <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-tr-lg border-t-2 border-r-2 border-[#0066FF]" />
                  <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-bl-lg border-b-2 border-l-2 border-[#00B4DB]" />
                  <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-br-lg border-b-2 border-r-2 border-[#0066FF]" />
                  <QRCodeDisplay value={detected.code} size={156} />
                </div>
                <div className="w-full max-w-xs rounded-xl border border-sky-100 p-2 bg-white">
                  <BarcodeDisplay value={detected.code} height={72} />
                </div>
              </div>

              <p className="mt-3 text-base font-semibold text-slate-900">
                {detected.product?.description || detected.code}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                <span className="font-mono font-semibold text-slate-800 select-all">
                  {detected.code}
                </span>
                <span aria-hidden="true"> · </span>
                <span>
                  {detected.product
                    ? 'Matched in offline IndexedDB'
                    : 'Not listed in offline SKU database'}
                </span>
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenEan(detected.code)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-2.5 min-h-[44px] transition-all"
                >
                  Open in EAN CODE
                  <ArrowUpRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadDetectedQR(detected.code, detected.product?.description)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-[#0077FF] text-sm font-semibold px-4 py-2.5 min-h-[44px]"
                >
                  {downloadedKey === 'qr' ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {downloadedKey === 'qr' ? 'Downloaded' : 'Download QR'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadDetectedBarcode(detected.code, detected.product?.description)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-slate-700 text-sm font-semibold px-4 py-2.5 min-h-[44px]"
                >
                  {downloadedKey === 'barcode' ? (
                    <Check className="h-4 w-4 text-[#0077FF]" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {downloadedKey === 'barcode' ? 'Downloaded' : 'Download Barcode'}
                </button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
};
