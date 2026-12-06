import { qrPath } from "@/lib/core/qr";

// Design Ref: §3.4 — 링크를 QR로 그린다. 칸 표를 SVG 경로 하나로 그리고, 둘레는 흰 칸 2개
export default function QrCode({ text, size, label, testId }: { text: string; size: string; label: string; testId?: string }) {
  const qr = qrPath(text);
  return (
    <svg data-testid={testId} viewBox={`0 0 ${qr.size} ${qr.size}`} style={{ width: size, height: size }} role="img" aria-label={label} shapeRendering="crispEdges" className="shrink-0">
      <rect width={qr.size} height={qr.size} fill="#fff" />
      <path d={qr.path} fill="#000" />
    </svg>
  );
}
