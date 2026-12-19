// The loading screen from index.html: up until the title, and again if a match starts before its cards are in.

const el = document.querySelector<HTMLElement>('#boot');

export const boot = {
  show(): void {
    if (el) document.body.prepend(el);
  },
  hide(): void {
    el?.remove();
  },
  progress(part: number): void {
    const bar = el?.querySelector<HTMLElement>('#boot-bar i');
    if (bar) bar.style.transform = `scaleX(${part})`;
  },
};
