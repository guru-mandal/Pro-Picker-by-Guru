import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, RefreshCw, X } from 'lucide-react';

export const APP_VERSION = '1.0.0';
export const GITHUB_RELEASES_API =
  'https://api.github.com/repos/guru-mandal/smart-picker-apk/releases/latest';

export interface ReleaseUpdateInfo {
  version: string;
  tagName: string;
  title: string;
  notes: string;
  downloadUrl: string;
  assetName?: string;
}

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubLatestReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

function parseSemverParts(version: string): number[] {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0];
  return cleaned
    .split('.')
    .map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) ? n : 0;
    });
}

export function isNewerVersion(remoteVersion: string, currentVersion: string): boolean {
  const remote = parseSemverParts(remoteVersion);
  const current = parseSemverParts(currentVersion);
  const maxLen = Math.max(remote.length, current.length);

  for (let i = 0; i < maxLen; i += 1) {
    const r = remote[i] ?? 0;
    const c = current[i] ?? 0;
    if (r > c) return true;
    if (r < c) return false;
  }
  return false;
}

export type UpdateCheckResult =
  | { status: 'update-available'; release: ReleaseUpdateInfo }
  | { status: 'up-to-date'; latestVersion: string }
  | { status: 'unavailable' };

export async function checkForLatestRelease(): Promise<UpdateCheckResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'unavailable' };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 6000);

  try {
    const response = await fetch(GITHUB_RELEASES_API, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!response.ok) {
      return { status: 'unavailable' };
    }

    const data = (await response.json()) as GitHubLatestReleaseResponse;
    const tagName = (data.tag_name || '').trim();
    if (!tagName) {
      return { status: 'unavailable' };
    }

    const normalizedVersion = tagName.replace(/^v/i, '');
    if (!isNewerVersion(normalizedVersion, APP_VERSION)) {
      return { status: 'up-to-date', latestVersion: normalizedVersion };
    }

    const assets = Array.isArray(data.assets) ? data.assets : [];
    const apkAsset = assets.find(
      (asset) =>
        typeof asset.browser_download_url === 'string' &&
        (asset.name?.toLowerCase().endsWith('.apk') ||
          asset.browser_download_url.toLowerCase().endsWith('.apk'))
    );

    const downloadUrl = apkAsset?.browser_download_url || data.html_url || '';
    if (!downloadUrl) {
      return { status: 'unavailable' };
    }

    return {
      status: 'update-available',
      release: {
        version: normalizedVersion,
        tagName,
        title: (data.name || `Pro Picker ${tagName}`).trim(),
        notes: (data.body || '').trim(),
        downloadUrl,
        assetName: apkAsset?.name,
      },
    };
  } catch {
    // Offline or unreachable — fail silently without interrupting offline warehouse workflows
    return { status: 'unavailable' };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

interface UpdateCheckerProps {
  manualCheckTrigger: number;
  onManualStatus?: (message: string) => void;
}

export const UpdateChecker: React.FC<UpdateCheckerProps> = ({
  manualCheckTrigger,
  onManualStatus,
}) => {
  const [availableRelease, setAvailableRelease] = useState<ReleaseUpdateInfo | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const lastManualTriggerRef = useRef(0);

  // Silent background check on app startup (zero banners or errors if offline)
  useEffect(() => {
    let active = true;
    void checkForLatestRelease().then((result) => {
      if (!active) return;
      if (result.status === 'update-available') {
        setAvailableRelease(result.release);
        setModalOpen(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Manual "Check for Updates" triggered from the 3-dot menu
  useEffect(() => {
    if (manualCheckTrigger <= 0 || manualCheckTrigger === lastManualTriggerRef.current) {
      return;
    }
    lastManualTriggerRef.current = manualCheckTrigger;

    let active = true;
    onManualStatus?.('Checking for updates...');

    void checkForLatestRelease().then((result) => {
      if (!active) return;
      if (result.status === 'update-available') {
        setAvailableRelease(result.release);
        setModalOpen(true);
      } else if (result.status === 'up-to-date') {
        onManualStatus?.(`You're up to date (v${APP_VERSION})`);
      } else {
        onManualStatus?.(`Offline or unreachable (Current: v${APP_VERSION})`);
      }
    });

    return () => {
      active = false;
    };
  }, [manualCheckTrigger, onManualStatus]);

  if (!modalOpen || !availableRelease) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 no-print"
    >
      <div className="w-full max-w-md rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_12px_32px_rgba(14,165,233,0.18)] overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 pt-5 pb-3.5 flex items-start justify-between gap-3 border-b border-sky-100">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-sky-50 border border-sky-100 text-[#0077FF] flex items-center justify-center shrink-0">
              <RefreshCw className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 id="update-modal-title" className="text-base font-bold text-slate-900">
                New Update Available
              </h2>
              <p className="text-xs text-sky-700/80 font-mono mt-0.5">
                v{APP_VERSION} &rarr; {availableRelease.tagName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setModalOpen(false)}
            aria-label="Close update dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-[#0077FF] hover:bg-sky-50 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Release Notes */}
        <div className="px-5 py-4 space-y-2.5">
          <p className="text-xs font-semibold text-slate-700">
            {availableRelease.title}
          </p>

          <div className="rounded-xl bg-sky-50/60 border border-sky-100 p-3 max-h-44 overflow-y-auto picker-scroll">
            <p className="text-xs sm:text-sm text-slate-600 whitespace-pre-wrap leading-relaxed">
              {availableRelease.notes ||
                'Includes the latest Pro Picker improvements, performance updates, and bug fixes.'}
            </p>
          </div>

          {availableRelease.assetName && (
            <p className="text-[11px] text-slate-500 font-mono truncate">
              Package: {availableRelease.assetName}
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="px-5 pb-5 pt-1 flex flex-col sm:flex-row-reverse gap-2">
          <a
            href={availableRelease.downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            download={availableRelease.assetName || undefined}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-2.5 min-h-[44px] transition-all"
          >
            <ArrowDownToLine className="h-4 w-4 shrink-0" />
            Download &amp; Update
          </a>

          <button
            type="button"
            onClick={() => setModalOpen(false)}
            className="sm:w-28 inline-flex items-center justify-center rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 text-slate-700 text-sm font-semibold px-4 py-2.5 min-h-[44px] transition-colors"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
};
