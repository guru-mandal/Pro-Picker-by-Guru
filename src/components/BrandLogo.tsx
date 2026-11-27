import React from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 28, className = '' }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="pp-brand-grad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00B4DB" />
          <stop offset="100%" stopColor="#0066FF" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="url(#pp-brand-grad)" />
      <rect x="6" y="6" width="52" height="52" rx="10" fill="#003B8E" fillOpacity="0.24" />
      <rect x="11" y="11" width="16" height="16" rx="3" fill="none" stroke="#FFFFFF" strokeWidth="3.5" />
      <rect x="16.5" y="16.5" width="5" height="5" rx="1" fill="#BAE6FD" />
      <rect x="37" y="11" width="16" height="16" rx="3" fill="none" stroke="#FFFFFF" strokeWidth="3.5" />
      <rect x="42.5" y="16.5" width="5" height="5" rx="1" fill="#FFFFFF" />
      <rect x="11" y="37" width="16" height="16" rx="3" fill="none" stroke="#FFFFFF" strokeWidth="3.5" />
      <rect x="16.5" y="42.5" width="5" height="5" rx="1" fill="#FFFFFF" />
      <rect x="36" y="36" width="6.5" height="6.5" rx="1.5" fill="#7DD3FC" />
      <rect x="46.5" y="36" width="6.5" height="6.5" rx="1.5" fill="#FFFFFF" />
      <rect x="36" y="46.5" width="17" height="6.5" rx="1.5" fill="#E0F2FE" />
    </svg>
  );
};
