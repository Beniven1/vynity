import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';

/**
 * Real camera-scannable QR code generator for Vynity Jam sessions
 */
export default function JamQRCode({ value, jamId, size = 80 }) {
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    let target = value;
    if (!target && typeof window !== 'undefined') {
      const origin = window.location.origin;
      target = jamId ? `${origin}/#jam=${jamId}` : `${origin}/#jam`;
    }

    QRCode.toDataURL(target || 'https://vynity.app/#jam', {
      width: size * 3, // High DPI for crisp camera scanning
      margin: 1,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        setDataUrl(url);
      })
      .catch((err) => {
        console.warn('[JamQRCode] QR generation failed:', err);
      });
  }, [value, jamId, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="bg-white rounded p-1 flex items-center justify-center animate-pulse"
      >
        <span className="w-4 h-4 rounded-full border-2 border-black border-t-transparent animate-spin" />
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt="Scan to join Jam session"
      width={size}
      height={size}
      className="rounded-sm block"
      style={{ width: `${size}px`, height: `${size}px` }}
    />
  );
}
