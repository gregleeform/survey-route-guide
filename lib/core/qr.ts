// Design Ref: §3.4 · 10.2 — 링크를 QR 칸 표로 바꾸고 SVG 한 줄 경로로 만든다 (순수 계산, uqr)

import { encode } from "uqr";

export type QrPath = {
  /** 한 변의 칸 수 (둘레의 흰 칸 포함) */
  size: number;
  /** QR 형 (1~40) */
  version: number;
  /** viewBox `0 0 size size`에 그릴 검은 칸 경로 */
  path: string;
};

/** 둘레 흰 칸 수. 인쇄물은 둘레가 흰 종이라 2칸만 둔다 */
export const QR_BORDER = 2;

/** 글자 → QR 경로. 오류 정정은 L(가장 덜 촘촘), 한 줄의 이어진 검은 칸은 막대 하나로 묶는다 */
export function qrPath(text: string): QrPath {
  const qr = encode(text, { ecc: "L", border: QR_BORDER });
  const parts: string[] = [];
  qr.data.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < row.length && row[x]) x++;
      parts.push(`M${start} ${y}h${x - start}v1h-${x - start}z`);
    }
  });
  return { size: qr.size, version: qr.version, path: parts.join("") };
}

/** QR 그림(둘레 흰 칸 포함)을 printMm 크기로 찍을 때 한 칸의 크기(mm) */
export function moduleMm(qr: Pick<QrPath, "size">, printMm: number): number {
  return printMm / qr.size;
}
