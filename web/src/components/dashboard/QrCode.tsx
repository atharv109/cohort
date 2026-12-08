"use client";
import { QRCodeSVG } from "qrcode.react";

export default function QrCode({ url }: { url: string }) {
  return (
    <QRCodeSVG
      value={url} size={512} level="M" marginSize={4}
      bgColor="#F6F8F7" fgColor="#0B1512" className="block h-auto w-full"
      title={`QR code that opens ${url}`}
    />
  );
}
