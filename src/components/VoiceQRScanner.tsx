import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowUpRight, Mic, MicOff, Send } from 'lucide-react';
import type { WarehouseLocation } from '../types';
import { formatLocation, parseVoiceLocation } from '../utils/warehouseRules';
import { QRCodeDisplay } from './QRCodeDisplay';

interface VoiceQRScannerProps {
  currentLocation: WarehouseLocation;
  onDetectedLocation: (loc: WarehouseLocation) => void;
  onOpenLocation: (loc: WarehouseLocation) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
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

const SAMPLE_COMMANDS = ['A 02 G 2', 'B 14 C 3', 'E 20 H 1', 'X 10 D 2'];

export const VoiceQRScanner: React.FC<VoiceQRScannerProps> = ({
  currentLocation,
  onDetectedLocation,
  onOpenLocation,
}) => {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [manualPhrase, setManualPhrase] = useState('');
  const [matchedLocation, setMatchedLocation] = useState<WarehouseLocation>(currentLocation);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const micPermissionGrantedRef = useRef(false);
  const requestingPermissionRef = useRef(false);

  const handleEvaluatePhrase = (phrase: string) => {
    setTranscript(phrase);
    setError(null);
    const parsed = parseVoiceLocation(phrase);
    if (!parsed.valid) {
      setError(parsed.error);
      return;
    }
    setMatchedLocation(parsed.location);
    onDetectedLocation(parsed.location);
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

    // Check Permissions API if supported to skip redundant stream open when already granted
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
        // Immediately stop audio tracks so SpeechRecognition can acquire the mic cleanly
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
      // en-IN recognizes English, Hinglish, and Hindi phonetic location words under the hood
      rec.lang = 'en-IN';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 3;

      rec.onresult = (event) => {
        let latest = '';
        let isFinal = false;
        for (let i = 0; i < event.results.length; i++) {
          latest += event.results[i][0].transcript + ' ';
          if (event.results[i].isFinal) isFinal = true;
        }
        const cleaned = latest.trim();
        setTranscript(cleaned);
        if (isFinal && cleaned) {
          handleEvaluatePhrase(cleaned);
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
    handleEvaluatePhrase(manualPhrase.trim());
  };

  const formatted = formatLocation(matchedLocation);

  return (
    <div className="mx-auto w-full max-w-3xl px-3 sm:px-5 py-3 flex flex-col gap-3">
      {/* Top: Generated Location QR Result */}
      <section className="rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-4 sm:p-5 flex flex-col items-center text-center">
        <div className="relative rounded-xl border border-sky-100 bg-white p-1.5 shadow-[0_4px_14px_rgba(14,165,233,0.08)]">
          <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -left-0.5 h-3.5 w-3.5 rounded-tl-lg border-t-2 border-l-2 border-[#00B4DB]" />
          <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-tr-lg border-t-2 border-r-2 border-[#0066FF]" />
          <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-bl-lg border-b-2 border-l-2 border-[#00B4DB]" />
          <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-br-lg border-b-2 border-r-2 border-[#0066FF]" />
          <QRCodeDisplay value={formatted} size={156} />
        </div>
        <div className="mt-2 font-mono text-2xl font-bold tracking-wider text-slate-900">
          {formatted}
        </div>
        {transcript && (
          <p className="mt-1 text-xs text-slate-500">
            Heard: <span className="font-medium text-slate-800">&ldquo;{transcript}&rdquo;</span>
          </p>
        )}
        <button
          type="button"
          onClick={() => onOpenLocation(matchedLocation)}
          className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0077FF] hover:text-[#0055CC] min-h-[36px] px-2"
        >
          Open in Location QR
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </section>

      {/* Microphone Card directly below QR preview */}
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
            {listening ? 'Listening... Tap to stop' : 'Tap to Speak Location'}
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
            placeholder="Type phrase (e.g. A 2 G 2 or B 14 C 3)"
            aria-label="Manual voice phrase input"
            className="flex-1 rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[44px]"
          />
          <button
            type="submit"
            aria-label="Parse location phrase"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 min-h-[44px] shrink-0 transition-all"
          >
            <Send className="h-4 w-4" />
            Go
          </button>
        </form>

        {/* Sample Command Chips */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {SAMPLE_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => {
                setManualPhrase(cmd);
                handleEvaluatePhrase(cmd);
              }}
              className="rounded-lg border border-sky-100 bg-sky-50/70 hover:bg-sky-100/70 hover:border-sky-200 px-3 py-1.5 font-mono text-xs font-medium text-sky-900 transition-colors min-h-[36px]"
            >
              {cmd}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
