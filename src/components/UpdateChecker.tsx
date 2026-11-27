import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';

// Maintainable GitHub Release & Version Configuration
export const APP_VERSION = '1.1.1';
export const APP_VERSION_CODE = 10101;
export const APP_PACKAGE_ID = 'com.mandal.smartpicker';

export const GITHUB_REPO_SLUG =
  ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GITHUB_REPO)?.trim() ||
  'guru-mandal/smart-picker-apk';
export const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_REPO_SLUG}/releases/latest`;

const DISMISSED_RELEASE_KEY = 'pro_picker_dismissed_release_tag';

export interface InstalledAppInfo {
  packageName: string;
  versionName: string;
  versionCode: number;
  isNativeAndroid: boolean;
}

export interface NativeUpdaterBridge {
  getInstalledAppInfo?: () => string;
  canRequestPackageInstalls?: () => boolean;
  openInstallPermissionSettings?: () => void;
  downloadAndInstallApk?: (apkUrl: string, assetName: string, expectedSize: number) => void;
}

declare global {
  interface Window {
    ProPickerUpdater?: NativeUpdaterBridge;
    __onProPickerUpdateEvent?: (payload: {
      stage: 'downloading' | 'verifying' | 'installing' | 'permission_required' | 'error';
      progress?: number;
      message?: string;
    }) => void;
  }
}

export interface ReleaseUpdateInfo {
  version: string;
  versionCode: number;
  tagName: string;
  title: string;
  notes: string;
  apkUrl: string;
  assetName: string;
  assetSize: number;
  publishedAt?: string;
}

interface GitHubReleaseAsset {
  name?: string;
  size?: number;
  content_type?: string;
  browser_download_url?: string;
}

interface GitHubLatestReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubReleaseAsset[];
}

export function parseSemverParts(version: string): number[] {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0];
  return cleaned
    .split('.')
    .map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) ? n : 0;
    });
}

export function semverToVersionCode(version: string): number {
  const [maj = 0, min = 0, pat = 0] = parseSemverParts(version);
  return maj * 10000 + min * 100 + pat;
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

export function getInstalledAppInfo(): InstalledAppInfo {
  try {
    const bridge = typeof window !== 'undefined' ? window.ProPickerUpdater : undefined;
    if (bridge && typeof bridge.getInstalledAppInfo === 'function') {
      const raw = bridge.getInstalledAppInfo();
      const parsed = JSON.parse(raw) as Partial<InstalledAppInfo>;
      if (parsed.packageName && parsed.versionName && typeof parsed.versionCode === 'number') {
        return {
          packageName: parsed.packageName,
          versionName: parsed.versionName,
          versionCode: parsed.versionCode,
          isNativeAndroid: true,
        };
      }
    }
  } catch {
    // Fallback to web bundle version constants
  }
  return {
    packageName: APP_PACKAGE_ID,
    versionName: APP_VERSION,
    versionCode: APP_VERSION_CODE,
    isNativeAndroid: false,
  };
}

/**
 * Selects ONLY a compatible Android APK release asset (never source ZIP/tarball).
 */
export function selectCompatibleApkAsset(assets: GitHubReleaseAsset[]): GitHubReleaseAsset | null {
  const apkAssets = assets.filter((asset) => {
    const name = (asset.name || '').toLowerCase();
    const url = (asset.browser_download_url || '').toLowerCase();
    if (!url || !url.startsWith('https://')) return false;
    if (name.endsWith('.zip') || url.endsWith('.zip') || url.includes('/zipball/')) return false;
    return name.endsWith('.apk') || url.endsWith('.apk');
  });

  if (apkAssets.length === 0) return null;

  // Prefer signed release / pro-picker APK over unsigned/debug variants if multiple exist
  const preferred =
    apkAssets.find((a) => /release.*\.apk$/i.test(a.name || '')) ||
    apkAssets.find((a) => /pro[-_]?picker.*\.apk$/i.test(a.name || '')) ||
    apkAssets[0];

  return preferred || null;
}

function getDismissedReleaseTag(): string | null {
  try {
    return localStorage.getItem(DISMISSED_RELEASE_KEY);
  } catch {
    return null;
  }
}

function setDismissedReleaseTag(tag: string): void {
  try {
    localStorage.setItem(DISMISSED_RELEASE_KEY, tag);
  } catch {
    // ignore storage write failures
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

export type UpdateCheckResult =
  | { status: 'update-available'; release: ReleaseUpdateInfo; installed: InstalledAppInfo }
  | { status: 'up-to-date'; latestVersion: string; installed: InstalledAppInfo }
  | { status: 'no-apk-asset'; latestVersion: string; installed: InstalledAppInfo }
  | { status: 'unavailable'; reason: string; installed: InstalledAppInfo };

export async function checkForLatestRelease(): Promise<UpdateCheckResult> {
  const installed = getInstalledAppInfo();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'unavailable', reason: 'Device is offline', installed };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(GITHUB_RELEASES_API, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (response.status === 404) {
      return {
        status: 'unavailable',
        reason: 'No published GitHub Release found yet',
        installed,
      };
    }

    if (!response.ok) {
      return {
        status: 'unavailable',
        reason: `GitHub Releases returned HTTP ${response.status}`,
        installed,
      };
    }

    const data = (await response.json()) as GitHubLatestReleaseResponse;
    if (data.draft) {
      return { status: 'up-to-date', latestVersion: installed.versionName, installed };
    }

    const tagName = (data.tag_name || '').trim();
    if (!tagName) {
      return { status: 'unavailable', reason: 'Release tag missing', installed };
    }

    const normalizedVersion = tagName.replace(/^v/i, '');
    const remoteVersionCode = semverToVersionCode(normalizedVersion);
    const hasNewerVersion =
      remoteVersionCode > installed.versionCode ||
      isNewerVersion(normalizedVersion, installed.versionName);

    if (!hasNewerVersion) {
      return { status: 'up-to-date', latestVersion: normalizedVersion, installed };
    }

    const assets = Array.isArray(data.assets) ? data.assets : [];
    const apkAsset = selectCompatibleApkAsset(assets);
    if (!apkAsset || !apkAsset.browser_download_url || !apkAsset.name) {
      return {
        status: 'no-apk-asset',
        latestVersion: normalizedVersion,
        installed,
      };
    }

    return {
      status: 'update-available',
      installed,
      release: {
        version: normalizedVersion,
        versionCode: remoteVersionCode,
        tagName,
        title: (data.name || `Pro Picker ${tagName}`).trim(),
        notes: (data.body || '').trim(),
        apkUrl: apkAsset.browser_download_url,
        assetName: apkAsset.name,
        assetSize: typeof apkAsset.size === 'number' ? apkAsset.size : 0,
        publishedAt: data.published_at,
      },
    };
  } catch {
    return {
      status: 'unavailable',
      reason: 'Offline or unable to reach GitHub Releases',
      installed,
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

interface UpdateCheckerProps {
  manualCheckTrigger: number;
  onManualStatus?: (message: string) => void;
}

type InstallUiState =
  | { phase: 'idle' }
  | { phase: 'downloading'; progress: number; message: string }
  | { phase: 'verifying'; message: string }
  | { phase: 'installing'; message: string }
  | { phase: 'permission_required'; message: string }
  | { phase: 'error'; message: string };

export const UpdateChecker: React.FC<UpdateCheckerProps> = ({
  manualCheckTrigger,
  onManualStatus,
}) => {
  const [availableRelease, setAvailableRelease] = useState<ReleaseUpdateInfo | null>(null);
  const [installedInfo, setInstalledInfo] = useState<InstalledAppInfo>(() => getInstalledAppInfo());
  const [modalOpen, setModalOpen] = useState(false);
  const [installState, setInstallState] = useState<InstallUiState>({ phase: 'idle' });
  const lastManualTriggerRef = useRef(0);

  // Listen for progress/status callbacks from the native Android APK updater bridge
  useEffect(() => {
    window.__onProPickerUpdateEvent = (payload) => {
      if (payload.stage === 'downloading') {
        setInstallState({
          phase: 'downloading',
          progress: payload.progress ?? 0,
          message: payload.message || 'Downloading APK...',
        });
      } else if (payload.stage === 'verifying') {
        setInstallState({
          phase: 'verifying',
          message: payload.message || 'Verifying APK package and signature...',
        });
      } else if (payload.stage === 'installing') {
        setInstallState({
          phase: 'installing',
          message: payload.message || 'Opening Android installer...',
        });
      } else if (payload.stage === 'permission_required') {
        setInstallState({
          phase: 'permission_required',
          message:
            payload.message ||
            'Allow "Install unknown apps" for Pro Picker, then tap Update Now again.',
        });
      } else if (payload.stage === 'error') {
        setInstallState({
          phase: 'error',
          message: payload.message || 'Update download or verification failed.',
        });
      }
    };
    return () => {
      delete window.__onProPickerUpdateEvent;
    };
  }, []);

  // Silent background check on app startup (respects dismissed version tag)
  useEffect(() => {
    let active = true;
    void checkForLatestRelease().then((result) => {
      if (!active) return;
      setInstalledInfo(result.installed);
      if (result.status === 'update-available') {
        const dismissedTag = getDismissedReleaseTag();
        if (dismissedTag === result.release.tagName) {
          return;
        }
        setAvailableRelease(result.release);
        setInstallState({ phase: 'idle' });
        setModalOpen(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Manual "Check for Updates" triggered from the 3-dot menu (always shows update even if previously dismissed)
  useEffect(() => {
    if (manualCheckTrigger <= 0 || manualCheckTrigger === lastManualTriggerRef.current) {
      return;
    }
    lastManualTriggerRef.current = manualCheckTrigger;

    let active = true;
    onManualStatus?.('Checking for updates...');

    void checkForLatestRelease().then((result) => {
      if (!active) return;
      setInstalledInfo(result.installed);
      if (result.status === 'update-available') {
        setAvailableRelease(result.release);
        setInstallState({ phase: 'idle' });
        setModalOpen(true);
      } else if (result.status === 'up-to-date') {
        onManualStatus?.(`Up to date (v${result.installed.versionName})`);
      } else if (result.status === 'no-apk-asset') {
        onManualStatus?.(`Release v${result.latestVersion} has no APK asset yet`);
      } else {
        onManualStatus?.(`${result.reason} (v${result.installed.versionName})`);
      }
    });

    return () => {
      active = false;
    };
  }, [manualCheckTrigger, onManualStatus]);

  const handleDismiss = () => {
    if (availableRelease) {
      setDismissedReleaseTag(availableRelease.tagName);
    }
    setModalOpen(false);
    setInstallState({ phase: 'idle' });
  };

  const handleUpdateNow = () => {
    if (!availableRelease) return;
    setInstallState({ phase: 'downloading', progress: 0, message: 'Starting APK download...' });

    const bridge = window.ProPickerUpdater;
    if (bridge && typeof bridge.downloadAndInstallApk === 'function') {
      try {
        if (
          typeof bridge.canRequestPackageInstalls === 'function' &&
          !bridge.canRequestPackageInstalls()
        ) {
          bridge.openInstallPermissionSettings?.();
          setInstallState({
            phase: 'permission_required',
            message:
              'Enable "Allow from this source" for Pro Picker in Android Settings, then return and tap Update Now.',
          });
          return;
        }
        bridge.downloadAndInstallApk(
          availableRelease.apkUrl,
          availableRelease.assetName,
          availableRelease.assetSize
        );
        return;
      } catch (err) {
        setInstallState({
          phase: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Unable to start Android APK installer. Please retry.',
        });
        return;
      }
    }

    // Standard browser / WebView APK download fallback (always direct .apk release asset, never ZIP)
    try {
      const a = document.createElement('a');
      a.href = availableRelease.apkUrl;
      a.download = availableRelease.assetName;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setInstallState({
        phase: 'installing',
        message: `Downloading ${availableRelease.assetName}. Tap the downloaded APK notification to install over your existing Pro Picker app.`,
      });
    } catch {
      setInstallState({
        phase: 'error',
        message: 'Failed to start APK download. Check your network connection and retry.',
      });
    }
  };

  if (!modalOpen || !availableRelease) {
    return null;
  }

  const isBusy =
    installState.phase === 'downloading' || installState.phase === 'verifying';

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
                Update Available
              </h2>
              <p className="text-xs text-sky-700/80 font-mono mt-0.5">
                v{installedInfo.versionName} &rarr; {availableRelease.tagName}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={handleDismiss}
            aria-label="Close update dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-[#0077FF] hover:bg-sky-50 disabled:opacity-40 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Release Details */}
        <div className="px-5 py-4 space-y-2.5">
          <p className="text-xs font-semibold text-slate-700">{availableRelease.title}</p>

          <div className="rounded-xl bg-sky-50/60 border border-sky-100 p-3 max-h-40 overflow-y-auto picker-scroll">
            <p className="text-xs sm:text-sm text-slate-600 whitespace-pre-wrap leading-relaxed">
              {availableRelease.notes ||
                'Includes the latest Pro Picker improvements and offline reliability updates.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono">
            <span className="truncate">{availableRelease.assetName}</span>
            {availableRelease.assetSize > 0 && (
              <span className="shrink-0">{formatBytes(availableRelease.assetSize)}</span>
            )}
          </div>

          {/* Live Download / Verification / Error Status */}
          {installState.phase === 'downloading' && (
            <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-sky-900">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0077FF]" />
                  {installState.message}
                </span>
                {installState.progress > 0 && (
                  <span className="font-mono tabular-nums">{installState.progress}%</span>
                )}
              </div>
              <div className="h-1.5 w-full rounded-full bg-sky-100 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#00B4DB] to-[#0066FF] transition-all"
                  style={{ width: `${Math.max(8, installState.progress)}%` }}
                />
              </div>
            </div>
          )}

          {installState.phase === 'verifying' && (
            <div className="flex items-center gap-2 rounded-xl bg-sky-50 border border-sky-200 px-3 py-2.5 text-xs font-medium text-sky-900">
              <ShieldCheck className="h-4 w-4 text-[#0077FF] shrink-0" />
              <span>{installState.message}</span>
            </div>
          )}

          {installState.phase === 'installing' && (
            <div className="flex items-start gap-2 rounded-xl bg-sky-50 border border-sky-200 px-3 py-2.5 text-xs font-medium text-sky-900">
              <CheckCircle2 className="h-4 w-4 text-[#0077FF] shrink-0 mt-0.5" />
              <span>{installState.message}</span>
            </div>
          )}

          {installState.phase === 'permission_required' && (
            <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs font-medium text-amber-900">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{installState.message}</span>
            </div>
          )}

          {installState.phase === 'error' && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2.5 text-xs font-medium text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{installState.message}</span>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-5 pb-5 pt-1 flex flex-col sm:flex-row-reverse gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={handleUpdateNow}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 disabled:opacity-50 text-white shadow-md shadow-blue-500/20 text-sm font-semibold px-4 py-2.5 min-h-[44px] transition-all"
          >
            <ArrowDownToLine className="h-4 w-4 shrink-0" />
            {installState.phase === 'error' ? 'Retry Update' : 'Update Now'}
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={handleDismiss}
            className="sm:w-28 inline-flex items-center justify-center rounded-xl border border-sky-200 bg-white hover:bg-sky-50/70 disabled:opacity-40 text-slate-700 text-sm font-semibold px-4 py-2.5 min-h-[44px] transition-colors"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
};
