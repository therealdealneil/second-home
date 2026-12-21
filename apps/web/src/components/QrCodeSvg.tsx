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
        dark: "#241916",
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
        className="flex items-center justify-center rounded-md border border-light-outline-variant bg-light-surface-container-low p-4 text-center font-body text-body-sm text-light-on-surface-variant"
      >
        QR unavailable. Use the link below.
      </div>
    );
  }

  if (!generated || generated.value !== value) {
    return (
      <div
        style={{ width: size, height: size }}
        className="animate-pulse rounded-md bg-light-surface-container-high"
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
      className="rounded-md bg-white"
    />
  );
}
