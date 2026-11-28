import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
} from 'lucide-react';
import type { BinCode, RackCode, WarehouseLocation, ZoneCode } from '../types';
import {
  ZONE_MAX_BAYS,
  VALID_ZONES,
  VALID_BINS,
  formatLocation,
  getBaysForZone,
  getRacksForZone,
  padBay,
  parseManualLocation,
} from '../utils/warehouseRules';
import { downloadQRCodePng } from '../utils/downloadImage';
import { QRCodeDisplay } from './QRCodeDisplay';

interface LocationQRGeneratorProps {
  location: WarehouseLocation;
  onChangeLocation: (loc: WarehouseLocation, logToHistory?: boolean) => void;
  onDownloadCode?: (code: string) => void;
}

export const LocationQRGenerator: React.FC<LocationQRGeneratorProps> = ({
  location,
  onChangeLocation,
  onDownloadCode,
}) => {
  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSuccess, setManualSuccess] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  const zoneColRef = useRef<HTMLDivElement | null>(null);
  const bayColRef = useRef<HTMLDivElement | null>(null);
  const rackColRef = useRef<HTMLDivElement | null>(null);
  const binColRef = useRef<HTMLDivElement | null>(null);

  const formattedLocation = formatLocation(location);
  const bays = getBaysForZone(location.zone);
  const racks = getRacksForZone(location.zone);

  // Smoothly scroll selected buttons into view when location updates programmatically (e.g. Reset, Scanner, or Manual)
  useEffect(() => {
    const scrollActive = (container: HTMLDivElement | null) => {
      if (!container) return;
      const activeEl = container.querySelector('[data-active="true"]') as HTMLElement | null;
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };
    scrollActive(zoneColRef.current);
    scrollActive(bayColRef.current);
    scrollActive(rackColRef.current);
    scrollActive(binColRef.current);
  }, [location.zone, location.bay, location.rack, location.bin]);

  const handleSelectZone = (zone: ZoneCode) => {
    const maxBay = ZONE_MAX_BAYS[zone];
    const nextBay = Math.min(location.bay, maxBay);
    const allowedRacks = getRacksForZone(zone);
    const nextRack = allowedRacks.includes(location.rack)
      ? location.rack
      : allowedRacks[allowedRacks.length - 1];
    onChangeLocation({ ...location, zone, bay: nextBay, rack: nextRack }, true);
  };

  const handleSelectBay = (bay: number) => {
    onChangeLocation({ ...location, bay }, true);
  };

  const handleSelectRack = (rack: RackCode) => {
    onChangeLocation({ ...location, rack }, true);
  };

  const handleSelectBin = (bin: BinCode) => {
    onChangeLocation({ ...location, bin }, true);
  };

  const handleDownloadLocationQR = async () => {
    try {
      const ok = await downloadQRCodePng(formattedLocation, undefined, 'ProPicker-Location');
      if (ok) {
        setDownloaded(true);
        onDownloadCode?.(formattedLocation);
        window.setTimeout(() => setDownloaded(false), 1600);
      }
    } catch {
      // ignore download errors
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    setManualSuccess(null);

    const parsed = parseManualLocation(manualInput);
    if (!parsed.valid) {
      setManualError(parsed.error);
      return;
    }

    onChangeLocation(parsed.location, true);
    setManualInput(parsed.formatted);
    setManualSuccess(`Updated to ${parsed.formatted}`);
    window.setTimeout(() => setManualSuccess(null), 2200);
  };

  const livePreview = manualInput.trim() ? parseManualLocation(manualInput) : null;

  return (
    <div className="mx-auto w-full max-w-5xl px-3 sm:px-5 pt-2.5 pb-4">
      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-12 lg:gap-4 lg:items-start">
        {/* Live Location QR Card */}
        <section
          aria-label="Live Location QR"
          className="lg:col-span-5 rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] px-4 py-3 sm:py-4 flex flex-col items-center justify-center shrink-0"
        >
          <span className="text-xs font-semibold text-sky-700/80 tracking-wide mb-1.5">
            Live Location QR
          </span>

          <div className="relative rounded-xl bg-white p-1.5 border border-sky-100 shadow-[0_4px_14px_rgba(14,165,233,0.08)]">
            <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -left-0.5 h-3.5 w-3.5 rounded-tl-lg border-t-2 border-l-2 border-[#00B4DB]" />
            <span aria-hidden="true" className="pointer-events-none absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-tr-lg border-t-2 border-r-2 border-[#0066FF]" />
            <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-bl-lg border-b-2 border-l-2 border-[#00B4DB]" />
            <span aria-hidden="true" className="pointer-events-none absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-br-lg border-b-2 border-r-2 border-[#0066FF]" />
            <QRCodeDisplay
              value={formattedLocation}
              size={144}
              margin={1}
              className="sm:w-[168px] sm:h-[168px] lg:w-[208px] lg:h-[208px]"
            />
          </div>

          <div
            className="mt-2 font-mono text-2xl sm:text-3xl font-bold tracking-wider text-slate-900 tabular-nums select-all"
            data-testid="live-location-code"
          >
            {formattedLocation}
          </div>

          {/* Single Download PNG Action */}
          <div className="mt-3 w-full max-w-[220px]">
            <button
              type="button"
              onClick={() => void handleDownloadLocationQR()}
              aria-label={`Download QR code for ${formattedLocation} as PNG`}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-xs sm:text-sm font-semibold px-4 py-2.5 min-h-[42px] transition-all whitespace-nowrap"
            >
              {downloaded ? (
                <Check className="h-4 w-4 shrink-0" />
              ) : (
                <Download className="h-4 w-4 shrink-0" />
              )}
              <span>{downloaded ? 'Downloaded PNG' : 'Download'}</span>
            </button>
          </div>
        </section>

        {/* Location Selector Card */}
        <section
          aria-label="Location Selector"
          className="lg:col-span-7 rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-2.5 sm:p-3.5"
        >
          <div className="flex items-center justify-between mb-2 px-0.5">
            <h2 className="text-sm font-semibold text-slate-900">Location Selector</h2>
            <span className="text-xs text-slate-500 tabular-nums">
              Zone {location.zone} · {ZONE_MAX_BAYS[location.zone]} {ZONE_MAX_BAYS[location.zone] === 1 ? 'bay' : 'bays'}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {/* ZONE Column */}
            <div className="rounded-xl bg-sky-50/60 border border-sky-100 overflow-hidden">
              <div className="py-1.5 text-center text-[11px] font-bold tracking-wider text-sky-700 border-b border-sky-100 bg-sky-100/50">
                ZONE
              </div>
              <div
                ref={zoneColRef}
                className="overflow-y-auto picker-scroll p-1 space-y-1 h-[210px] max-h-[210px]"
              >
                {VALID_ZONES.map((z) => {
                  const active = location.zone === z;
                  return (
                    <button
                      key={z}
                      type="button"
                      data-active={active}
                      onClick={() => handleSelectZone(z)}
                      className={`w-full h-[37px] rounded-lg font-mono text-sm font-semibold transition-all ${
                        active
                          ? 'bg-gradient-to-r from-[#00B4DB] to-[#0066FF] text-white shadow-md shadow-blue-500/20'
                          : 'bg-white text-slate-800 hover:bg-sky-50 hover:border-sky-200 border border-sky-100'
                      }`}
                    >
                      {z}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* BAY Column */}
            <div className="rounded-xl bg-sky-50/60 border border-sky-100 overflow-hidden">
              <div className="py-1.5 text-center text-[11px] font-bold tracking-wider text-sky-700 border-b border-sky-100 bg-sky-100/50">
                BAY
              </div>
              <div
                ref={bayColRef}
                className="overflow-y-auto picker-scroll p-1 space-y-1 h-[210px] max-h-[210px]"
              >
                {bays.map((b) => {
                  const active = location.bay === b;
                  return (
                    <button
                      key={b}
                      type="button"
                      data-active={active}
                      onClick={() => handleSelectBay(b)}
                      className={`w-full h-[37px] rounded-lg font-mono text-sm font-semibold tabular-nums transition-all ${
                        active
                          ? 'bg-gradient-to-r from-[#00B4DB] to-[#0066FF] text-white shadow-md shadow-blue-500/20'
                          : 'bg-white text-slate-800 hover:bg-sky-50 hover:border-sky-200 border border-sky-100'
                      }`}
                    >
                      {padBay(b)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* RACK Column */}
            <div className="rounded-xl bg-sky-50/60 border border-sky-100 overflow-hidden">
              <div className="py-1.5 text-center text-[11px] font-bold tracking-wider text-sky-700 border-b border-sky-100 bg-sky-100/50">
                RACK
              </div>
              <div
                ref={rackColRef}
                className="overflow-y-auto picker-scroll p-1 space-y-1 h-[210px] max-h-[210px]"
              >
                {racks.map((r) => {
                  const active = location.rack === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      data-active={active}
                      onClick={() => handleSelectRack(r)}
                      className={`w-full h-[37px] rounded-lg font-mono text-sm font-semibold transition-all ${
                        active
                          ? 'bg-gradient-to-r from-[#00B4DB] to-[#0066FF] text-white shadow-md shadow-blue-500/20'
                          : 'bg-white text-slate-800 hover:bg-sky-50 hover:border-sky-200 border border-sky-100'
                      }`}
                    >
                      {r}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* BIN Column */}
            <div className="rounded-xl bg-sky-50/60 border border-sky-100 overflow-hidden">
              <div className="py-1.5 text-center text-[11px] font-bold tracking-wider text-sky-700 border-b border-sky-100 bg-sky-100/50">
                BIN
              </div>
              <div
                ref={binColRef}
                className="overflow-y-auto picker-scroll p-1 space-y-1 h-[210px] max-h-[210px]"
              >
                {VALID_BINS.map((bin) => {
                  const active = location.bin === bin;
                  return (
                    <button
                      key={bin}
                      type="button"
                      data-active={active}
                      onClick={() => handleSelectBin(bin)}
                      className={`w-full h-[37px] rounded-lg font-mono text-sm font-semibold tabular-nums transition-all ${
                        active
                          ? 'bg-gradient-to-r from-[#00B4DB] to-[#0066FF] text-white shadow-md shadow-blue-500/20'
                          : 'bg-white text-slate-800 hover:bg-sky-50 hover:border-sky-200 border border-sky-100'
                      }`}
                    >
                      {bin}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Quick Manual Location Entry directly below Location Selector */}
      <section
        aria-label="Quick Manual Location Entry"
        className="mt-3 rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.08)] p-3 sm:p-3.5"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-sm font-semibold text-slate-900">Quick Manual Location Entry</h3>
          <span className="text-xs text-sky-700/75">Auto-pads single digits</span>
        </div>

        <form onSubmit={handleManualSubmit} className="flex gap-2">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => {
              setManualInput(e.target.value);
              setManualError(null);
            }}
            placeholder="a-2-g-2"
            aria-label="Quick Manual Location Entry"
            className="flex-1 min-w-0 rounded-xl border border-sky-200 bg-sky-50/40 focus:bg-white px-3.5 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0077FF] focus:outline-none focus:ring-2 focus:ring-sky-500/15 min-h-[44px]"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-xs sm:text-sm font-semibold px-3.5 sm:px-5 py-2 transition-all whitespace-nowrap shrink-0 min-h-[44px]"
          >
            Apply Location
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {livePreview && livePreview.valid && !manualSuccess && (
          <p className="mt-1.5 text-xs text-slate-600">
            Formatted:{' '}
            <span className="font-mono font-semibold text-[#0077FF]">{livePreview.formatted}</span>
          </p>
        )}

        {manualError && (
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-red-600">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{manualError}</span>
          </div>
        )}

        {manualSuccess && (
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#0077FF] font-medium">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{manualSuccess}</span>
          </div>
        )}
      </section>
    </div>
  );
};
