/**
 * カテゴリーの色を文字に使うときの調整。明るい色（黄色など）でも読めるよう、文字だけ濃くする。
 * 点・線・背景は選んだ色のまま使う。
 */
type Rgb = [number, number, number];

function parse(hex: string): Rgb | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
const toHex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 2つの色の明るさの比（1〜21） */
export function contrast(a: string, b: string): number {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) return 1;
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/** 文字に使う色。その色を薄く敷いた背景（ラベルなど）の上でも 4.5:1 以上になるまで濃くする */
export function textColor(hex: string): string {
  const base = parse(hex);
  if (!base) return hex;
  const bg = toHex(base.map((v) => v * 0.1 + 255 * 0.9) as Rgb);
  for (let k = 1; k > 0; k -= 0.02) {
    const c = toHex(base.map((v) => v * k) as Rgb);
    if (contrast(c, bg) >= 4.5) return c;
  }
  return "#000000";
}
