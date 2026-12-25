// One decision for both halves of the screen: CSS places the HUD by `data-layout`, and the
// camera frames the table inside the space that HUD leaves free.

export type LayoutId = 'wide' | 'stack' | 'portrait' | 'short';

export interface Layout {
  id: LayoutId;
  /** Hand card width in pixels. */
  card: number;
  /** Pixels the HUD keeps on each edge. */
  inset: { top: number; bottom: number; left: number; right: number };
}

export function layoutFor(w: number, h: number): Layout {
  const hand = (card: number) => Math.round(card * 1.4);
  // phone, always played sideways: players left, fight and buttons right, hand along the foot (phone.css)
  if (h <= 500 && w > h) return { id: 'short', card: 60, inset: { top: 6, bottom: hand(60) + 8, left: 148, right: 204 } };
  // tablet held upright, or a narrow window: rivals sit in rows at the back
  if (w / h < 0.9) return { id: 'portrait', card: 80, inset: { top: 200, bottom: hand(80) + 172, left: 4, right: 4 } };
  // combat panel and log fit beside the table
  if (w >= 1200 && w / h >= 1.5) {
    const card = h <= 820 ? 100 : 124;
    return { id: 'wide', card, inset: { top: 80, bottom: hand(card) + 116, left: 238, right: 238 } };
  }
  // combat panel lies in a strip under the player chips
  return { id: 'stack', card: 98, inset: { top: 154, bottom: hand(98) + 138, left: 10, right: 10 } };
}
