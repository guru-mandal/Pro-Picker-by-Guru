import React, { useEffect, useRef, useState } from 'react';
import { createWorker } from 'tesseract.js';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  FileText,
  Flashlight,
  Images,
  RefreshCw,
  SwitchCamera,
  Trash2,
  X,
} from 'lucide-react';
import {
  extractContainerIdsDetailed,
  type FlaggedContainerItem,
} from '../utils/containerExtractor';
import { preprocessImageForOcr } from '../utils/ocrPreprocess';

interface CapturedPhotoItem {
  id: string;
  blob: Blob;
  previewUrl: string;
  capturedAt: number;
}

interface LoadingUnloadingToolProps {
  onBack: () => void;
  onLogContainers: (ids: string[]) => void;
  onTransferToBulkQR: (
    ids: string[],
    flagged: FlaggedContainerItem[],
    sourceSummary: string
  ) => void;
}

export const LoadingUnloadingTool: React.FC<LoadingUnloadingToolProps> = ({
  onBack,
  onLogContainers,
  onTransferToBulkQR,
}) => {
  const multiUploadRef = useRef<HTMLInputElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);

  // Full-screen multi-photo camera session state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedPhotos, setCapturedPhotos] = useState<CapturedPhotoItem[]>([]);
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);

  // OCR extraction state
  const [processing, setProcessing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<{
    photoCount: number;
    ids: string[];
    flagged: FlaggedContainerItem[];
    sourceLabel: string;
  } | null>(null);
  const [copiedCodeBlock, setCopiedCodeBlock] = useState(false);

  // Optional raw OCR paste box for quick manual extraction/testing
  const [showRawPaste, setShowRawPaste] = useState(false);
  const [rawPasteText, setRawPasteText] = useState('');

  const revokePhotos = (photos: CapturedPhotoItem[]) => {
    photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
  };

  const stopCameraTracks = () => {
    if (liveStreamRef.current) {
      liveStreamRef.current.getTracks().forEach((t) => t.stop());
      liveStreamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  };

  useEffect(() => {
    return () => {
      stopCameraTracks();
    };
  }, []);

  const startFullScreenCamera = async (mode: 'environment' | 'user' = facingMode) => {
    setErrorMsg(null);
    setCameraError(null);
    stopCameraTracks();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg(
        'Camera API is unavailable on this browser. Use Direct Multi-Photo Upload below.'
      );
      return;
    }

    setCameraOpen(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });

      liveStreamRef.current = stream;

      const track = stream.getVideoTracks()[0];
      if (track && typeof track.getCapabilities === 'function') {
        const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
        setTorchSupported(Boolean(caps.torch));
      } else {
        setTorchSupported(false);
      }

      window.setTimeout(() => {
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          liveVideoRef.current.play().catch(() => {});
        }
      }, 40);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(
          'Camera permission denied. Allow camera access in your device settings and tap Retry.'
        );
      } else {
        setCameraError(
          err instanceof Error ? err.message : 'Unable to start camera on this device.'
        );
      }
    }
  };

  const handleCancelCameraSession = () => {
    stopCameraTracks();
    revokePhotos(capturedPhotos);
    setCapturedPhotos([]);
    setPreviewPhotoId(null);
    setCameraError(null);
    setCameraOpen(false);
  };

  const handleToggleTorch = async () => {
    const track = liveStreamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // ignore unsupported torch toggle errors
    }
  };

  const handleSwitchCamera = () => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
    void startFullScreenCamera(nextMode);
  };

  /**
   * Captures a high-resolution frame from the live full-screen video stream
   * and KEEPS THE CAMERA OPEN for continuous multi-photo capture.
   */
  const handleCapturePhoto = () => {
    const video = liveVideoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Visual shutter confirmation without interrupting the camera stream
    setShutterFlash(true);
    window.setTimeout(() => setShutterFlash(false), 140);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const previewUrl = URL.createObjectURL(blob);
        const item: CapturedPhotoItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          blob,
          previewUrl,
          capturedAt: Date.now(),
        };
        setCapturedPhotos((prev) => [...prev, item]);
      },
      'image/jpeg',
      0.92
    );
  };

  const handleRemoveCapturedPhoto = (id: string) => {
    setCapturedPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
    if (previewPhotoId === id) {
      setPreviewPhotoId(null);
    }
  };

  const copyTextToClipboard = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fall back to execCommand below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const runExtractionAndTransfer = async (
    sources: (File | Blob)[],
    sourceTypeLabel: string
  ) => {
    if (sources.length === 0) return;
    setProcessing(true);
    setErrorMsg(null);
    setCopiedCodeBlock(false);
    setProgressText(
      `Initializing offline OCR (${sources.length} ${sources.length === 1 ? 'photo' : 'photos'})...`
    );

    const rawTexts: string[] = [];
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

    try {
      worker = await createWorker('eng');
      for (let i = 0; i < sources.length; i++) {
        setProgressText(
          `Enhancing & reading photo ${i + 1} of ${sources.length}...`
        );
        let processed: Awaited<ReturnType<typeof preprocessImageForOcr>> | null = null;
        try {
          processed = await preprocessImageForOcr(sources[i]);
          // Pass 1: Local-contrast bezel/glare-free grayscale (best LSTM accuracy on phone screens)
          const primary = await worker.recognize(processed.enhanced);
          const primaryText = primary.data.text || '';
          if (primaryText) {
            rawTexts.push(primaryText);
          }

          // Pass 2: Adaptive binarized fallback if Pass 1 missed IDs or flagged any partial fragment
          const pass1Eval = extractContainerIdsDetailed([primaryText]);
          if (pass1Eval.ids.length === 0 || pass1Eval.flagged.length > 0) {
            const fallback = await worker.recognize(processed.thresholded);
            if (fallback.data.text) {
              rawTexts.push(fallback.data.text);
            }
          }
        } finally {
          if (processed) {
            processed.thresholded.width = 0;
            processed.thresholded.height = 0;
            processed.enhanced.width = 0;
            processed.enhanced.height = 0;
          }
        }
      }

      const { ids, flagged } = extractContainerIdsDetailed(rawTexts);
      const summaryLabel = `${sourceTypeLabel} (${sources.length} ${sources.length === 1 ? 'photo' : 'photos'})`;

      if (ids.length === 0) {
        setLastSummary(null);
        setErrorMsg('Container ID not found');
        return;
      }

      onLogContainers(ids);
      setLastSummary({ photoCount: sources.length, ids, flagged, sourceLabel: summaryLabel });

      // Automatically copy clean container IDs to clipboard so user can paste immediately
      const autoCopied = await copyTextToClipboard(ids.join('\n'));
      if (autoCopied) {
        setCopiedCodeBlock(true);
        window.setTimeout(() => setCopiedCodeBlock(false), 2500);
      }
    } catch {
      setErrorMsg('Offline OCR failed to read one or more images. Please retry.');
    } finally {
      if (worker) {
        await worker.terminate().catch(() => {});
      }
      setProcessing(false);
      setProgressText('');
    }
  };

  /**
   * User pressed Done in the full-screen camera session ->
   * stops camera, pre-processes & extracts text from ALL captured photos,
   * cleans, deduplicates, auto-copies IDs into the single code block (ready for Bulk QR).
   */
  const handleDoneCameraSession = async () => {
    if (capturedPhotos.length === 0) return;
    const blobs = capturedPhotos.map((p) => p.blob);
    stopCameraTracks();
    revokePhotos(capturedPhotos);
    setCapturedPhotos([]);
    setPreviewPhotoId(null);
    setCameraOpen(false);

    await runExtractionAndTransfer(blobs, 'Loading / Unloading Camera');
  };

  const handleMultiFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length > 0) {
      void runExtractionAndTransfer(files, 'Uploaded Photos');
    }
  };

  const handleExtractFromRawText = () => {
    setErrorMsg(null);
    setCopiedCodeBlock(false);
    const { ids, flagged } = extractContainerIdsDetailed([rawPasteText]);
    if (ids.length === 0) {
      setLastSummary(null);
      setErrorMsg('Container ID not found');
      return;
    }
    onLogContainers(ids);
    setLastSummary({
      photoCount: 1,
      ids,
      flagged,
      sourceLabel: 'Loading / Unloading OCR Text',
    });
    void copyTextToClipboard(ids.join('\n')).then((ok) => {
      if (ok) {
        setCopiedCodeBlock(true);
        window.setTimeout(() => setCopiedCodeBlock(false), 2500);
      }
    });
  };

  const handleCopyCodeBlock = async () => {
    if (!lastSummary || lastSummary.ids.length === 0) return;
    const ok = await copyTextToClipboard(lastSummary.ids.join('\n'));
    if (ok) {
      setCopiedCodeBlock(true);
      window.setTimeout(() => setCopiedCodeBlock(false), 1800);
    }
  };

  const previewPhoto = previewPhotoId
    ? capturedPhotos.find((p) => p.id === previewPhotoId) || null
    : null;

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
          <h1 className="text-base sm:text-lg font-bold text-slate-900">Loading / Unloading</h1>
        </div>
      </div>

      {/* Primary Capture & Upload Card */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 sm:p-5 space-y-4 no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={processing}
            onClick={() => void startFullScreenCamera(facingMode)}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 disabled:opacity-50 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-4 min-h-[54px] transition-all"
          >
            <Camera className="h-5 w-5 shrink-0" />
            Open Full-Screen Camera
          </button>

          <button
            type="button"
            disabled={processing}
            onClick={() => multiUploadRef.current?.click()}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 disabled:opacity-50 text-slate-800 text-sm font-semibold px-4 py-4 min-h-[54px] transition-colors"
          >
            <Images className="h-5 w-5 shrink-0" />
            Upload Multiple Photos
          </button>

          <input
            ref={multiUploadRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleMultiFileChange}
            className="hidden"
          />
        </div>

        <div className="flex items-center justify-end pt-0.5 text-xs">
          <button
            type="button"
            onClick={() => setShowRawPaste((s) => !s)}
            className="inline-flex items-center gap-1 font-semibold text-[#0077FF] hover:text-[#0066FF] min-h-[36px]"
          >
            <FileText className="h-3.5 w-3.5" />
            {showRawPaste ? 'Hide Raw Text Extractor' : 'Paste Raw OCR Text'}
          </button>
        </div>

        {showRawPaste && (
          <div className="pt-2.5 border-t border-sky-100 space-y-2.5">
            <textarea
              rows={5}
              value={rawPasteText}
              onChange={(e) => setRawPasteText(e.target.value)}
              placeholder="Paste OCR text here..."
              className="w-full rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white p-3 font-mono text-xs text-slate-800 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
            <button
              type="button"
              onClick={handleExtractFromRawText}
              disabled={!rawPasteText.trim() || processing}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 disabled:opacity-45 text-white shadow-md shadow-blue-500/20 text-xs font-semibold px-4 py-2.5 min-h-[42px] transition-all"
            >
              Extract &amp; Send to Bulk QR
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {processing && (
          <div className="flex items-center gap-2.5 rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-3 text-xs sm:text-sm text-sky-900 font-medium">
            <RefreshCw className="h-4 w-4 animate-spin shrink-0 text-[#0077FF]" />
            <span>{progressText}</span>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs sm:text-sm text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {lastSummary && lastSummary.ids.length > 0 && !processing && (
          <div className="rounded-xl border border-sky-200 bg-white overflow-hidden shadow-[0_4px_14px_rgba(14,165,233,0.08)]">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-sky-100 bg-sky-50/80">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-950">
                <CheckCircle2 className="h-4 w-4 text-[#0077FF] shrink-0" />
                {lastSummary.ids.length}{' '}
                {lastSummary.ids.length === 1 ? 'Container ID' : 'Container IDs'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyCodeBlock()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white hover:bg-sky-50 text-slate-700 text-xs font-semibold px-3 py-1.5 min-h-[34px] transition-colors"
                >
                  {copiedCodeBlock ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onTransferToBulkQR(
                      lastSummary.ids,
                      lastSummary.flagged,
                      lastSummary.sourceLabel
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-sm shadow-blue-500/20 text-xs font-semibold px-3 py-1.5 min-h-[34px] transition-all"
                >
                  Send to Bulk QR
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <pre className="p-3.5 bg-white text-slate-900 font-mono text-xs sm:text-sm font-medium leading-relaxed overflow-x-auto select-all whitespace-pre">
              <code>{lastSummary.ids.join('\n')}</code>
            </pre>
          </div>
        )}
      </section>

      {/* TRUE FULL-SCREEN MULTI-PHOTO CAMERA SESSION */}
      {cameraOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-Screen Container Camera"
          className="fixed inset-0 z-50 bg-black flex flex-col select-none"
        >
          {/* Full-Viewport Live Video Canvas */}
          <div className="relative flex-1 overflow-hidden bg-black">
            <video
              ref={liveVideoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />

            {/* Shutter Flash Feedback */}
            {shutterFlash && (
              <div className="pointer-events-none absolute inset-0 bg-white/70 transition-opacity" />
            )}

            {/* Subtle Container Label Framing Guide */}
            {!cameraError && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                <div className="w-full max-w-md aspect-[4/3] relative">
                  <span className="absolute top-0 left-0 h-7 w-7 border-t-3 border-l-3 border-sky-400 rounded-tl-xl" />
                  <span className="absolute top-0 right-0 h-7 w-7 border-t-3 border-r-3 border-sky-400 rounded-tr-xl" />
                  <span className="absolute bottom-0 left-0 h-7 w-7 border-b-3 border-l-3 border-sky-400 rounded-bl-xl" />
                  <span className="absolute bottom-0 right-0 h-7 w-7 border-b-3 border-r-3 border-sky-400 rounded-br-xl" />
                </div>
              </div>
            )}

            {/* Top Floating Bar: Cancel, Photo Count, Torch, Switch Camera */}
            <div className="absolute top-0 left-0 right-0 bg-gradient-to-b from-black/80 via-black/45 to-transparent px-3 pt-3 pb-6 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleCancelCameraSession}
                className="inline-flex items-center gap-1.5 rounded-xl bg-black/55 hover:bg-black/75 border border-white/15 text-white text-xs sm:text-sm font-semibold px-3.5 py-2 min-h-[44px] backdrop-blur-sm"
              >
                <X className="h-4 w-4" />
                Cancel
              </button>

              <div className="text-center text-white">
                <div className="text-xs sm:text-sm font-semibold tabular-nums">
                  {capturedPhotos.length === 0
                    ? 'Ready to capture'
                    : `${capturedPhotos.length} ${capturedPhotos.length === 1 ? 'photo' : 'photos'} captured`}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {torchSupported && (
                  <button
                    type="button"
                    onClick={() => void handleToggleTorch()}
                    aria-label={torchOn ? 'Turn flash off' : 'Turn flash on'}
                    className={`inline-flex items-center justify-center h-11 w-11 rounded-xl border backdrop-blur-sm transition-colors ${
                      torchOn
                        ? 'bg-amber-500/90 border-amber-300 text-slate-950'
                        : 'bg-black/55 border-white/15 text-white hover:bg-black/75'
                    }`}
                  >
                    <Flashlight className="h-5 w-5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  aria-label="Switch camera"
                  className="inline-flex items-center justify-center h-11 w-11 rounded-xl bg-black/55 hover:bg-black/75 border border-white/15 text-white backdrop-blur-sm"
                >
                  <SwitchCamera className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Camera Error Overlay inside Full-Screen Session */}
            {cameraError && (
              <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center text-center p-6 gap-4">
                <AlertCircle className="h-10 w-10 text-amber-400" />
                <p className="text-sm text-white max-w-sm leading-relaxed">{cameraError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void startFullScreenCamera(facingMode)}
                    className="rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-110 text-white text-sm font-semibold px-4 py-2.5 min-h-[44px]"
                  >
                    Retry Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleCancelCameraSession();
                      multiUploadRef.current?.click();
                    }}
                    className="rounded-xl border border-white/25 bg-white/10 hover:bg-white/20 text-white text-sm font-semibold px-4 py-2.5 min-h-[44px]"
                  >
                    Upload Photos Instead
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Dock: Captured Thumbnails Strip + Shutter & Done Bar */}
          <div className="bg-slate-950/95 border-t border-white/10 pb-safe">
            {/* Scrollable Thumbnail Preview Strip */}
            {capturedPhotos.length > 0 && (
              <div className="px-3 pt-2.5 pb-1.5 flex items-center gap-2 overflow-x-auto picker-scroll">
                {capturedPhotos.map((photo, index) => (
                  <div
                    key={photo.id}
                    className="relative shrink-0 h-16 w-16 rounded-xl overflow-hidden border border-white/25 bg-slate-900"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewPhotoId(photo.id)}
                      aria-label={`Preview photo ${index + 1}`}
                      className="w-full h-full block"
                    >
                      <img
                        src={photo.previewUrl}
                        alt={`Captured label ${index + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[10px] font-mono font-semibold text-white tabular-nums">
                        {index + 1}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveCapturedPhoto(photo.id)}
                      aria-label={`Remove photo ${index + 1}`}
                      className="absolute top-0.5 right-0.5 h-5 w-5 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Primary Thumb-Zone Shutter & Done Controls */}
            <div className="px-4 py-3.5 grid grid-cols-3 items-center gap-3">
              {/* Left: Preview Latest Captured Photo */}
              <div className="flex justify-start">
                {capturedPhotos.length > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewPhotoId(capturedPhotos[capturedPhotos.length - 1].id)
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold px-3 py-2.5 min-h-[44px] whitespace-nowrap"
                  >
                    <Eye className="h-4 w-4 shrink-0" />
                    <span>Preview ({capturedPhotos.length})</span>
                  </button>
                ) : (
                  <span className="text-xs text-slate-400">Multi-shot on</span>
                )}
              </div>

              {/* Center: Capture Photo Button (keeps camera open!) */}
              <div className="flex flex-col items-center justify-center">
                <button
                  type="button"
                  disabled={Boolean(cameraError)}
                  onClick={handleCapturePhoto}
                  aria-label="Capture Photo"
                  className="h-16 w-16 rounded-full bg-white hover:bg-sky-50 active:scale-95 disabled:opacity-40 p-1.5 shadow-lg transition-transform flex items-center justify-center"
                >
                  <span className="h-full w-full rounded-full border-2 border-slate-900 bg-white flex items-center justify-center">
                    <Camera className="h-6 w-6 text-slate-900" />
                  </span>
                </button>
                <span className="mt-1 text-[11px] font-medium text-slate-300">Capture</span>
              </div>

              {/* Right: Done / Extract Text Button */}
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={capturedPhotos.length === 0}
                  onClick={() => void handleDoneCameraSession()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-110 disabled:opacity-35 text-white text-xs sm:text-sm font-semibold px-3.5 py-2.5 min-h-[46px] shadow-md shadow-blue-500/25 whitespace-nowrap transition-all"
                >
                  <Check className="h-4 w-4 shrink-0" />
                  <span>Done ({capturedPhotos.length})</span>
                </button>
              </div>
            </div>
          </div>

          {/* Full-Size Captured Photo Preview Overlay (Remove or Return to Camera) */}
          {previewPhoto && (
            <div className="fixed inset-0 z-60 bg-black/95 flex flex-col">
              <div className="px-4 py-3 flex items-center justify-between border-b border-white/10 text-white">
                <span className="text-sm font-semibold tabular-nums">
                  Photo {capturedPhotos.findIndex((p) => p.id === previewPhoto.id) + 1} of{' '}
                  {capturedPhotos.length}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewPhotoId(null)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 px-3 py-2 text-xs font-semibold min-h-[40px]"
                >
                  <X className="h-4 w-4" />
                  Close Preview
                </button>
              </div>
              <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
                <img
                  src={previewPhoto.previewUrl}
                  alt="Captured container preview"
                  className="max-w-full max-h-full object-contain rounded-xl"
                />
              </div>
              <div className="p-4 border-t border-white/10 flex items-center justify-center gap-3 pb-safe">
                <button
                  type="button"
                  onClick={() => handleRemoveCapturedPhoto(previewPhoto.id)}
                  className="inline-flex items-center gap-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold px-5 py-3 min-h-[46px]"
                >
                  <Trash2 className="h-4 w-4" />
                  Remove Photo
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewPhotoId(null)}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 text-white text-sm font-semibold px-5 py-3 min-h-[46px]"
                >
                  Keep &amp; Continue
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
