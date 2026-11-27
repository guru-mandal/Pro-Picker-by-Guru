import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  className?: string;
  variant?: 'button' | 'menu';
  onAction?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  className = '',
  variant = 'button',
  onAction,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    if (variant === 'menu') {
      return (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onAction?.();
            void install();
          }}
          className={`w-full px-3.5 py-2.5 text-left text-sm font-medium text-[#0077FF] hover:bg-sky-50/70 flex items-center gap-2.5 transition-colors min-h-[44px] ${className}`}
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>Install Offline App</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => {
          onAction?.();
          void install();
        }}
        className={`inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 text-white shadow-md shadow-blue-500/20 px-4 py-2.5 text-sm font-medium transition-all whitespace-nowrap shrink-0 min-h-[44px] ${className}`}
      >
        <Download className="h-4 w-4" />
        Install Offline App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        {variant === 'menu' ? (
          <button
            type="button"
            role="menuitem"
            onClick={() => setShowIOSGuide(true)}
            className={`w-full px-3.5 py-2.5 text-left text-sm font-medium text-[#0077FF] hover:bg-sky-50/70 flex items-center gap-2.5 transition-colors min-h-[44px] ${className}`}
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>Install on iOS</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className={`inline-flex items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-sky-50/70 transition-colors whitespace-nowrap shrink-0 min-h-[44px] ${className}`}
          >
            <Download className="h-4 w-4" />
            Install on iOS
          </button>
        )}

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-2xl bg-white/95 backdrop-blur-md p-6 shadow-[0_12px_32px_rgba(14,165,233,0.18)] border border-sky-100">
              <h3 className="text-base font-semibold text-slate-900">Install Pro Picker on iOS</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => {
                  setShowIOSGuide(false);
                  onAction?.();
                }}
                className="mt-5 w-full rounded-xl bg-gradient-to-r from-[#00B4DB] to-[#0066FF] hover:brightness-105 py-2.5 text-sm font-medium text-white shadow-md shadow-blue-500/20 min-h-[44px] transition-all"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
