import React, { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

interface VoucherQRCodeProps {
  code: string;
  size?: number;
  className?: string;
}

export const VoucherQRCode: React.FC<VoucherQRCodeProps> = ({
  code,
  size = 130,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const payload = (code || '').trim();
    if (!canvasRef.current || !payload) return;

    QRCode.toCanvas(canvasRef.current, payload, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#09090b',
        light: '#ffffff',
      },
    }).catch((err) => {
      console.warn('[VoucherQRCode] Gagal merender QR Code:', err);
    });
  }, [code, size]);

  return (
    <div
      className={`inline-flex items-center justify-center bg-white p-2.5 rounded-xl shadow-md border border-zinc-200 ${className}`}
      style={{ width: size + 20, height: size + 20 }}
    >
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        aria-label={`QR Code Voucher ${code}`}
        className="block rounded-sm"
      />
    </div>
  );
};
