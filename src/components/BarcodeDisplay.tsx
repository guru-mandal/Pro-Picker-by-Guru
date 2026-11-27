import React, { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';

interface BarcodeDisplayProps {
  value: string;
  height?: number;
  displayValue?: boolean;
  className?: string;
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

export const BarcodeDisplay: React.FC<BarcodeDisplayProps> = ({
  value,
  height = 84,
  displayValue = true,
  className = '',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const svg = svgRef.current;
    const trimmed = value.trim();
    if (!svg || !trimmed) return;

    try {
      setError(null);
      const format = isValidEan13(trimmed) ? 'EAN13' : 'CODE128';
      JsBarcode(svg, trimmed, {
        format,
        lineColor: '#000000',
        background: '#FFFFFF',
        width: trimmed.length > 16 ? 1.6 : 2.1,
        height,
        margin: 10,
        displayValue,
        font: 'JetBrains Mono, monospace',
        fontSize: 15,
        textMargin: 6,
      });
    } catch {
      try {
        JsBarcode(svg, trimmed, {
          format: 'CODE128',
          lineColor: '#000000',
          background: '#FFFFFF',
          width: 1.8,
          height,
          margin: 10,
          displayValue,
          font: 'JetBrains Mono, monospace',
          fontSize: 15,
          textMargin: 6,
        });
      } catch {
        setError('Unable to encode barcode for this value.');
      }
    }
  }, [value, height, displayValue]);

  if (error) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
        {error}
      </div>
    );
  }

  return (
    <div className={`flex items-center justify-center overflow-hidden bg-white ${className}`}>
      <svg
        ref={svgRef}
        className="max-w-full h-auto"
        role="img"
        aria-label={`Barcode for ${value}`}
      />
    </div>
  );
};
