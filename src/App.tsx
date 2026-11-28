import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Barcode,
  Database,
  Grid2x2,
  Heart,
  History,
  Home,
  Mic,
  MoreVertical,
  PackageOpen,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanLine,
  WifiOff,
} from 'lucide-react';
import {
  addHistoryEntry,
  clearAllHistory,
  clearFavoriteQRs,
  deleteHistoryEntry,
  getAllHistory,
  getFavoriteQRs,
  getLastLocation,
  getStoreSettings,
  initializeOfflineStorage,
  removeFavoriteQR,
  saveLastLocation,
  toggleFavoriteQR,
} from './db/localDb';
import type {
  EmployeeBottomTab,
  FavoriteQRItem,
  HistoryEntry,
  HistoryItemType,
  HomeSubMode,
  ToolView,
  WarehouseLocation,
} from './types';
import { DEFAULT_LOCATION, formatLocation } from './utils/warehouseRules';
import type { FlaggedContainerItem } from './utils/containerExtractor';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { BrandLogo } from './components/BrandLogo';
import { LocationQRGenerator } from './components/LocationQRGenerator';
import { SKUBarcodeScanner } from './components/SKUBarcodeScanner';
import { CameraOCRScanner } from './components/CameraOCRScanner';
import { VoiceQRScanner } from './components/VoiceQRScanner';
import { HistoryView } from './components/HistoryView';
import { SingleQRTool } from './components/SingleQRTool';
import { BulkQRTool } from './components/BulkQRTool';
import { FavoritesView } from './components/FavoritesView';
import { LoadingUnloadingTool } from './components/LoadingUnloadingTool';
import { ManageProductsTool } from './components/ManageProductsTool';
import { PWAInstallButton } from './components/PWAInstallButton';
import { APP_VERSION, UpdateChecker } from './components/UpdateChecker';

export default function App() {
  const [ready, setReady] = useState(false);
  const [updateCheckTrigger, setUpdateCheckTrigger] = useState(0);
  const isOnline = useOnlineStatus();

  // Navigation state
  const [bottomTab, setBottomTab] = useState<EmployeeBottomTab>('home');
  const [homeSubMode, setHomeSubMode] = useState<HomeSubMode>('location');
  const [activeTool, setActiveTool] = useState<ToolView>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  // Shared workspace state
  const [location, setLocation] = useState<WarehouseLocation>(() => getLastLocation());
  const [eanInitialQuery, setEanInitialQuery] = useState('');
  const [singleQrInitialValue, setSingleQrInitialValue] = useState('');
  const [favorites, setFavorites] = useState<FavoriteQRItem[]>(() => getFavoriteQRs());
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [bulkQrTransfer, setBulkQrTransfer] = useState<{
    ids: string[];
    flagged: FlaggedContainerItem[];
    sourceLabel: string;
    nonce: number;
  } | null>(null);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2200);
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const list = await getAllHistory();
      setHistoryEntries(list);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    initializeOfflineStorage()
      .then(() => refreshHistory())
      .finally(() => setReady(true));
  }, [refreshHistory]);

  // Close 3-dot dropdown when clicking outside or pressing Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const logHistory = useCallback(
    async (type: HistoryItemType, code: string, description?: string) => {
      const trimmed = code.trim();
      if (!trimmed) return;
      try {
        await addHistoryEntry({ type, code: trimmed, description });
        await refreshHistory();
      } catch {
        // ignore storage errors
      }
    },
    [refreshHistory]
  );

  const handleLocationChange = useCallback(
    (nextLoc: WarehouseLocation, shouldLog = false) => {
      setLocation(nextLoc);
      saveLastLocation(nextLoc);
      if (shouldLog) {
        void logHistory('location', formatLocation(nextLoc));
      }
    },
    [logHistory]
  );

  const handleResetLocation = () => {
    const settings = getStoreSettings();
    const resetLoc: WarehouseLocation = {
      ...DEFAULT_LOCATION,
      zone: settings.defaultZone || 'A',
    };
    setLocation(resetLoc);
    saveLastLocation(resetLoc);
    setActiveTool(null);
    setBottomTab('home');
    setHomeSubMode('location');
    setMenuOpen(false);
    showToast(`Location reset to ${formatLocation(resetLoc)}`);
  };

  const handleOpenLocationFromFeature = (loc: WarehouseLocation) => {
    setLocation(loc);
    saveLastLocation(loc);
    setActiveTool(null);
    setBottomTab('home');
    setHomeSubMode('location');
  };

  const handleOpenEanFromFeature = (code: string) => {
    setEanInitialQuery(code);
    setActiveTool(null);
    setBottomTab('home');
    setHomeSubMode('ean');
  };

  const isFavoriteQR = useCallback(
    (value: string) => {
      const trimmed = value.trim();
      return trimmed.length > 0 && favorites.some((item) => item.value === trimmed);
    },
    [favorites]
  );

  const handleToggleFavoriteQR = useCallback(
    (value: string) => {
      const { favorites: next, added } = toggleFavoriteQR(value);
      setFavorites(next);
      showToast(added ? 'Added to Favorites' : 'Removed from Favorites');
    },
    [showToast]
  );

  if (!ready) {
    return (
      <div className="min-h-dvh bg-gradient-to-b from-[#EBF5FF] via-[#F4F9FF] to-[#E6F2FF] flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-600 text-sm font-medium">
          <BrandLogo size={28} />
          <span>Loading Pro Picker...</span>
        </div>
      </div>
    );
  }

  const isLocationActive = !activeTool && bottomTab === 'home' && homeSubMode === 'location';
  const isEanActive = !activeTool && bottomTab === 'home' && homeSubMode === 'ean';

  return (
    <div className="min-h-dvh bg-gradient-to-b from-[#EBF5FF] via-[#F4F9FF] to-[#E6F2FF] flex flex-col">
      {/* Compact Single-Row Top Header */}
      <header className="sticky top-0 z-30 h-[52px] bg-white/95 backdrop-blur-md border-b border-sky-100 shadow-[0_4px_16px_rgba(14,165,233,0.08)] px-2 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-2 no-print">
        {/* Left: Compact Brand Logo & Title */}
        <button
          type="button"
          onClick={() => {
            setActiveTool(null);
            setBottomTab('home');
          }}
          className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0 text-left"
        >
          <BrandLogo size={24} />
          <span className="text-[13px] sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Pro Picker
          </span>
        </button>

        {/* Center/Alongside: Segmented Mode Switcher (Location QR | EAN CODE) */}
        <div
          role="tablist"
          aria-label="Home Picker Mode"
          className="inline-flex items-center rounded-xl bg-sky-50/90 p-0.5 border border-sky-100 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isLocationActive}
            onClick={() => {
              setActiveTool(null);
              setBottomTab('home');
              setHomeSubMode('location');
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-semibold transition-all whitespace-nowrap min-h-[34px] ${
              isLocationActive
                ? 'bg-gradient-to-r from-[#00B4DB] to-[#0066FF] text-white shadow-md shadow-blue-500/20'
                : 'text-slate-600 hover:text-[#0077FF]'
            }`}
          >
            <QrCode className="h-3.5 w-3.5 shrink-0" />
            <span>Location QR</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={isEanActive}
            onClick={() => {
              setActiveTool(null);
              setBottomTab('home');
              setHomeSubMode('ean');
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-semibold transition-all whitespace-nowrap min-h-[34px] ${
              isEanActive
                ? 'bg-gradient-to-r from-[#00B4DB] to-[#0066FF] text-white shadow-md shadow-blue-500/20'
                : 'text-slate-600 hover:text-[#0077FF]'
            }`}
          >
            <Barcode className="h-3.5 w-3.5 shrink-0" />
            <span>EAN CODE</span>
          </button>
        </div>

        {/* Right: 3-Dot Menu (⋮) */}
        <div ref={menuContainerRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Open menu"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="inline-flex items-center justify-center h-10 w-10 rounded-xl text-slate-700 hover:bg-sky-50 hover:text-[#0077FF] active:bg-sky-100/70 transition-colors"
          >
            <MoreVertical className="h-5 w-5" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-1.5 w-60 rounded-2xl bg-white/95 backdrop-blur-md border border-sky-100 shadow-[0_8px_24px_rgba(14,165,233,0.14)] py-1.5 z-50"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setSingleQrInitialValue('');
                  setActiveTool('single-qr');
                  setMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2.5 text-left text-sm font-medium flex items-center gap-2.5 transition-colors min-h-[44px] ${
                  activeTool === 'single-qr'
                    ? 'bg-sky-50 text-[#0077FF]'
                    : 'text-slate-700 hover:bg-sky-50/70'
                }`}
              >
                <QrCode className="h-4 w-4 shrink-0" />
                <span>Single QR</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setActiveTool('bulk-qr');
                  setMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2.5 text-left text-sm font-medium flex items-center gap-2.5 transition-colors min-h-[44px] ${
                  activeTool === 'bulk-qr'
                    ? 'bg-sky-50 text-[#0077FF]'
                    : 'text-slate-700 hover:bg-sky-50/70'
                }`}
              >
                <Grid2x2 className="h-4 w-4 shrink-0" />
                <span>Bulk QR</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setActiveTool('favorites');
                  setMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2.5 text-left text-sm font-medium flex items-center justify-between gap-2 transition-colors min-h-[44px] ${
                  activeTool === 'favorites'
                    ? 'bg-sky-50 text-[#0077FF]'
                    : 'text-slate-700 hover:bg-sky-50/70'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Heart className="h-4 w-4 shrink-0" />
                  <span>Favorites</span>
                </span>
                {favorites.length > 0 && (
                  <span className="font-mono text-[11px] text-[#0077FF]/80 tabular-nums">
                    {favorites.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setActiveTool('loading-unloading');
                  setMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2.5 text-left text-sm font-medium flex items-center gap-2.5 transition-colors min-h-[44px] ${
                  activeTool === 'loading-unloading'
                    ? 'bg-sky-50 text-[#0077FF]'
                    : 'text-slate-700 hover:bg-sky-50/70'
                }`}
              >
                <PackageOpen className="h-4 w-4 shrink-0" />
                <span>Loading/Unloading</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setActiveTool('manage-products');
                  setMenuOpen(false);
                }}
                className={`w-full px-3.5 py-2.5 text-left text-sm font-medium flex items-center gap-2.5 transition-colors min-h-[44px] ${
                  activeTool === 'manage-products'
                    ? 'bg-sky-50 text-[#0077FF]'
                    : 'text-slate-700 hover:bg-sky-50/70'
                }`}
              >
                <Database className="h-4 w-4 shrink-0" />
                <span>Manage Products</span>
              </button>

              <div className="my-1 border-t border-sky-100" />

              <button
                type="button"
                role="menuitem"
                onClick={handleResetLocation}
                className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-sky-50/70 flex items-center gap-2.5 transition-colors min-h-[44px]"
              >
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span>Reset Location</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setUpdateCheckTrigger((count) => count + 1);
                }}
                className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-sky-50/70 flex items-center justify-between gap-2 transition-colors min-h-[44px]"
              >
                <span className="flex items-center gap-2.5">
                  <RefreshCw className="h-4 w-4 shrink-0" />
                  <span>Check for Updates</span>
                </span>
                <span className="font-mono text-[11px] text-[#0077FF]/80">v{APP_VERSION}</span>
              </button>

              <PWAInstallButton variant="menu" onAction={() => setMenuOpen(false)} />

              <div className="mt-1 border-t border-sky-100 px-3.5 pt-2 pb-1.5 text-center text-[11px] font-medium text-[#22c55e] leading-relaxed">
                <p>Made with ❤️ by Guru</p>
                <p>© 2026 Pro Picker. All Rights Reserved.</p>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Main Content Area (centered Home inputs + bottom By Guru footer above fixed 56px bottom nav) */}
      <main className="flex-1 flex flex-col pb-[68px]">
        <div
          className={`flex-1 flex flex-col ${
            !activeTool && bottomTab === 'home' ? 'justify-center py-2' : ''
          }`}
        >
          {activeTool === 'single-qr' ? (
            <SingleQRTool
              initialValue={singleQrInitialValue}
              onBack={() => setActiveTool(null)}
              onLogHistory={(code) => {
                void logHistory('single-qr', code);
                showToast('QR code generated & logged');
              }}
              isFavorite={isFavoriteQR}
              onToggleFavorite={handleToggleFavoriteQR}
            />
          ) : activeTool === 'favorites' ? (
            <FavoritesView
              favorites={favorites}
              onBack={() => setActiveTool(null)}
              onOpenSingleQR={(value) => {
                setSingleQrInitialValue(value || '');
                setActiveTool('single-qr');
              }}
              onRemoveFavorite={(id) => {
                setFavorites(removeFavoriteQR(id));
                showToast('Removed from Favorites');
              }}
              onClearAll={() => {
                setFavorites(clearFavoriteQRs());
                showToast('Favorites cleared');
              }}
            />
          ) : activeTool === 'bulk-qr' ? (
            <BulkQRTool
              onBack={() => setActiveTool(null)}
              initialCodes={bulkQrTransfer?.ids}
              initialFlagged={bulkQrTransfer?.flagged}
              sourceLabel={bulkQrTransfer?.sourceLabel}
              transferNonce={bulkQrTransfer?.nonce}
              onScanMoreContainers={() => setActiveTool('loading-unloading')}
            />
          ) : activeTool === 'loading-unloading' ? (
            <LoadingUnloadingTool
              onBack={() => setActiveTool(null)}
              onLogContainers={(ids) => {
                ids.slice(0, 50).forEach((id) => {
                  void logHistory('container', id);
                });
              }}
              onTransferToBulkQR={(ids, flagged, sourceSummary) => {
                setBulkQrTransfer({
                  ids,
                  flagged,
                  sourceLabel: sourceSummary,
                  nonce: Date.now(),
                });
                setActiveTool('bulk-qr');
                showToast(
                  ids.length > 0
                    ? `${ids.length} container ${ids.length === 1 ? 'ID' : 'IDs'} sent to Bulk QR`
                    : `${flagged.length} flagged ${flagged.length === 1 ? 'item' : 'items'} sent for review`
                );
              }}
            />
          ) : activeTool === 'manage-products' ? (
            <ManageProductsTool onBack={() => setActiveTool(null)} />
          ) : bottomTab === 'home' ? (
            homeSubMode === 'location' ? (
              <LocationQRGenerator
                location={location}
                onChangeLocation={handleLocationChange}
                onDownloadCode={(code) => showToast(`Downloaded ${code} QR PNG`)}
              />
            ) : (
              <SKUBarcodeScanner
                initialQuery={eanInitialQuery}
                onLogHistory={(code, desc) => {
                  void logHistory('ean', code, desc);
                  showToast(`Logged ${code} to history`);
                }}
                onDownloadCode={(code) => showToast(`Downloaded ${code} PNG`)}
              />
            )
          ) : bottomTab === 'scanner' ? (
            <CameraOCRScanner
              onSyncLocation={(loc) => {
                setLocation(loc);
                saveLastLocation(loc);
              }}
              onOpenLocation={handleOpenLocationFromFeature}
              onOpenEan={handleOpenEanFromFeature}
              onLogHistory={(type, code, desc) => {
                void logHistory(type, code, desc);
              }}
            />
          ) : bottomTab === 'voice' ? (
            <VoiceQRScanner
              currentLocation={location}
              onDetectedLocation={(loc) => {
                setLocation(loc);
                saveLastLocation(loc);
                void logHistory('voice-location', formatLocation(loc));
              }}
              onOpenLocation={handleOpenLocationFromFeature}
              onDetectedSkuEan={(code, desc) => {
                void logHistory('ean', code, desc);
              }}
              onOpenEan={handleOpenEanFromFeature}
            />
          ) : (
            <HistoryView
              entries={historyEntries}
              onDeleteEntry={async (id) => {
                await deleteHistoryEntry(id);
                await refreshHistory();
              }}
              onClearAll={async () => {
                await clearAllHistory();
                await refreshHistory();
                showToast('History cleared');
              }}
              onOpenLocation={handleOpenLocationFromFeature}
              onOpenEan={handleOpenEanFromFeature}
            />
          )}
        </div>
      </main>

      {/* Offline-Safe GitHub Releases Update Checker */}
      <UpdateChecker
        manualCheckTrigger={updateCheckTrigger}
        onManualStatus={showToast}
      />

      {/* Real Connectivity Offline Banner (only shown when offline) */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-16 left-3 z-40 inline-flex items-center gap-1.5 rounded-xl bg-amber-600 text-white px-3 py-1.5 text-xs font-semibold shadow-md no-print"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>Offline Mode</span>
        </div>
      )}

      {/* Brief Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] text-white px-4 py-2 text-xs font-semibold shadow-md shadow-blue-500/20 whitespace-nowrap no-print"
        >
          {toastMessage}
        </div>
      )}

      {/* Fixed Bottom Navigation Bar (4 Items: Home, Scanner, Voice, History) */}
      <nav
        aria-label="Primary Navigation"
        className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-sky-100 shadow-[0_-4px_16px_rgba(14,165,233,0.08)] pb-safe no-print"
      >
        <div className="mx-auto max-w-3xl grid grid-cols-4 h-14">
          <button
            type="button"
            onClick={() => {
              setActiveTool(null);
              setBottomTab('home');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
              !activeTool && bottomTab === 'home'
                ? 'text-[#0077FF] font-semibold'
                : 'text-slate-500 hover:text-[#0077FF] font-medium'
            }`}
          >
            <Home className="h-5 w-5" />
            <span className="text-[11px] leading-none">Home</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTool(null);
              setBottomTab('scanner');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
              !activeTool && bottomTab === 'scanner'
                ? 'text-[#0077FF] font-semibold'
                : 'text-slate-500 hover:text-[#0077FF] font-medium'
            }`}
          >
            <ScanLine className="h-5 w-5" />
            <span className="text-[11px] leading-none">Scanner</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTool(null);
              setBottomTab('voice');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
              !activeTool && bottomTab === 'voice'
                ? 'text-[#0077FF] font-semibold'
                : 'text-slate-500 hover:text-[#0077FF] font-medium'
            }`}
          >
            <Mic className="h-5 w-5" />
            <span className="text-[11px] leading-none">Voice</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTool(null);
              setBottomTab('history');
              void refreshHistory();
            }}
            className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
              !activeTool && bottomTab === 'history'
                ? 'text-[#0077FF] font-semibold'
                : 'text-slate-500 hover:text-[#0077FF] font-medium'
            }`}
          >
            <History className="h-5 w-5" />
            <span className="text-[11px] leading-none">History</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
