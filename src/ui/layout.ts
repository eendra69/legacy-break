// One decision for both halves of the screen: CSS places the HUD by `data-layout`, and the
// camera frames the table inside the space that HUD leaves free.

export type LayoutId = 'wide' | 'stack' | 'portrait' | 'short';

export interface Layout {
  id: LayoutId;
  /** Hand card width in pixels. */
  card: number;
  /** Pixels the HUD keeps on each edge. */
  inset: { top: number; bottom: number; side: number };
}

export function layoutFor(w: number, h: number): Layout {
  const hand = (card: number) => Math.round(card * 1.4);
  // phone held sideways: hand and buttons share one row
  if (h <= 500 && w > h) return { id: 'short', card: 60, inset: { top: 74, bottom: hand(60) + 38, side: 186 } };
  // phone or tablet held upright: rivals sit in rows at the back
  if (w / h < 0.9) return { id: 'portrait', card: 80, inset: { top: 200, bottom: hand(80) + 172, side: 4 } };
  // combat panel and log fit beside the table
  if (w >= 1200 && w / h >= 1.5) {
    const card = h <= 820 ? 100 : 124;
    return { id: 'wide', card, inset: { top: 80, bottom: hand(card) + 116, side: 238 } };
  }
  // combat panel lies in a strip under the player chips
  return { id: 'stack', card: 98, inset: { top: 154, bottom: hand(98) + 138, side: 10 } };
}
