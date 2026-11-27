import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';

function sanitizeFilename(raw: string): string {
  return raw.trim().replace(/[^A-Za-z0-9-_]+/g, '_').replace(/^_+|_+$/g, '') || 'code';
}

function triggerPngDownload(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = Number(code[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return checkDigit === Number(code[12]);
}

/**
 * Generates a high-resolution PNG of a QR code (with crisp white border and code label below)
 * and triggers a browser/WebView file download.
 */
export async function downloadQRCodePng(
  value: string,
  subtitle?: string,
  filenamePrefix = 'ProPicker-QR'
): Promise<boolean> {
  const trimmed = value.trim();
  if (!trimmed) return false;

  const qrSize = 480;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, trimmed, {
    width: qrSize,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });

  const pad = 32;
  const hasSubtitle = Boolean(subtitle && subtitle.trim() && subtitle.trim() !== trimmed);
  const labelHeight = hasSubtitle ? 96 : 64;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = qrSize + pad * 2;
  outCanvas.height = qrSize + pad * 2 + labelHeight;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) return false;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  ctx.drawImage(qrCanvas, pad, pad, qrSize, qrSize);

  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontSize = trimmed.length > 22 ? 22 : 30;
  ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.fillText(trimmed, outCanvas.width / 2, qrSize + pad + 34, outCanvas.width - pad * 2);

  if (hasSubtitle && subtitle) {
    ctx.fillStyle = '#475569';
    ctx.font = '500 18px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillText(subtitle.trim(), outCanvas.width / 2, qrSize + pad + 72, outCanvas.width - pad * 2);
  }

  const dataUrl = outCanvas.toDataURL('image/png');
  triggerPngDownload(dataUrl, `${filenamePrefix}-${sanitizeFilename(trimmed)}.png`);
  return true;
}

/**
 * Generates a high-resolution PNG of a 1D Barcode (EAN-13 or CODE128) with crisp white padding
 * and optional product description, and triggers a PNG download.
 */
export function downloadBarcodePng(
  value: string,
  description?: string,
  filenamePrefix = 'ProPicker-Barcode'
): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;

  const barcodeCanvas = document.createElement('canvas');
  const format = isValidEan13(trimmed) ? 'EAN13' : 'CODE128';

  try {
    JsBarcode(barcodeCanvas, trimmed, {
      format,
      lineColor: '#000000',
      background: '#FFFFFF',
      width: trimmed.length > 16 ? 2.4 : 3.2,
      height: 150,
      margin: 24,
      displayValue: true,
      font: 'monospace',
      fontSize: 24,
      textMargin: 10,
    });
  } catch {
    try {
      JsBarcode(barcodeCanvas, trimmed, {
        format: 'CODE128',
        lineColor: '#000000',
        background: '#FFFFFF',
        width: 2.6,
        height: 150,
        margin: 24,
        displayValue: true,
        font: 'monospace',
        fontSize: 24,
        textMargin: 10,
      });
    } catch {
      return false;
    }
  }

  const desc = description?.trim();
  const hasDesc = Boolean(desc && desc !== trimmed);
  const padX = 24;
  const padTop = 20;
  const descHeight = hasDesc ? 54 : 20;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = Math.max(barcodeCanvas.width + padX * 2, 480);
  outCanvas.height = barcodeCanvas.height + padTop + descHeight;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) return false;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

  const drawX = Math.floor((outCanvas.width - barcodeCanvas.width) / 2);
  ctx.drawImage(barcodeCanvas, drawX, padTop);

  if (hasDesc && desc) {
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 18px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillText(desc, outCanvas.width / 2, barcodeCanvas.height + padTop + 26, outCanvas.width - padX * 2);
  }

  const dataUrl = outCanvas.toDataURL('image/png');
  triggerPngDownload(dataUrl, `${filenamePrefix}-${sanitizeFilename(trimmed)}.png`);
  return true;
}
