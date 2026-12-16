import React, { useState, useEffect } from 'react';

/**
 * Official Vynity Logo:
 * Pure Solid White Badge (#FFFFFF) with Black Infinity Cutout (#000000).
 * Clean, iconic Apple / Beats luxury aesthetic.
 */
export default function VynityLogo({
  className = 'w-7 h-7',
  variant = 'badge', // 'badge' (pure white circle badge) | 'raw' (pure flat infinity)
  fillColor,
  iconColor = '#000000',
}) {
  const [activeBrandColor, setActiveBrandColor] = useState('#ffffff');

  useEffect(() => {
    const checkColor = () => {
      try {
        const saved = localStorage.getItem('vynity_brand_color') || localStorage.getItem('vynity_theme_accent');
        if (saved) {
          setActiveBrandColor(saved);
        } else {
          setActiveBrandColor('#ffffff');
        }
      } catch {}
    };
    checkColor();
    window.addEventListener('storage', checkColor);
    window.addEventListener('vynity_theme_change', checkColor);
    return () => {
      window.removeEventListener('storage', checkColor);
      window.removeEventListener('vynity_theme_change', checkColor);
    };
  }, []);

  const badgeBg = fillColor || activeBrandColor || '#ffffff';

  if (variant === 'raw') {
    return (
      <svg
        viewBox="0 0 100 60"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
      >
        {/* Pure Solid Flat Infinity Curve */}
        <path
          d="M 50 30 C 40 13 14 13 14 30 C 14 47 40 47 50 30 C 60 13 86 13 86 30 C 86 47 60 47 50 30 Z"
          stroke={badgeBg}
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      {/* 100% Flat Solid Analog Amber Gold Circle Badge (Zero Shading / Zero Gradient, just like Spotify) */}
      <circle
        cx="50"
        cy="50"
        r="48"
        fill={badgeBg}
      />

      {/* Solid Black Infinity Figure-8 Curve */}
      <path
        d="M 50 50 C 40 32 14 32 14 50 C 14 68 40 68 50 50 C 60 32 86 32 86 50 C 86 68 60 68 50 50 Z"
        stroke={iconColor}
        strokeWidth="7.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
