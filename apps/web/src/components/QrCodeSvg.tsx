"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

type QrCodeSvgProps = {
  value: string;
  size?: number;
  label?: string;
};

export function QrCodeSvg({
  value,
  size = 200,
  label = "QR code to open Second Home on mobile",
}: QrCodeSvgProps) {
  const [generated, setGenerated] = useState<{ value: string; dataUrl: string } | null>(null);
  const [failedValue, setFailedValue] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: size,
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (!active) return;
        setGenerated({ value, dataUrl: url });
        setFailedValue(null);
      })
      .catch(() => {
        if (!active) return;
        setFailedValue(value);
      });

    return () => {
      active = false;
    };
  }, [size, value]);

  if (failedValue === value) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500"
      >
        QR unavailable. Use the link below.
      </div>
    );
  }

  if (!generated || generated.value !== value) {
    return (
      <div
        style={{ width: size, height: size }}
        className="animate-pulse rounded-xl bg-slate-200"
        aria-label="Generating QR code"
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={generated.dataUrl}
      width={size}
      height={size}
      alt={label}
      className="rounded-xl border border-slate-200 bg-white p-2 shadow-xs"
    />
  );
}
