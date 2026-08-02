/** Sticky-header scroll spy. Everything else on the page is native HTML. */
import { NAV } from '../data/sections';

const nav = document.querySelector<HTMLElement>('.jump');

if (nav) {
  const entries = NAV.map((item) => ({
    el: document.getElementById(item.id),
    link: nav.querySelector<HTMLAnchorElement>(`[data-jump="${item.id}"]`),
  })).filter((e): e is { el: HTMLElement; link: HTMLAnchorElement } => !!e.el && !!e.link);

  let current: HTMLAnchorElement | null = null;
  let queued = false;

  const header = document.querySelector<HTMLElement>('.header');

  const update = (): void => {
    queued = false;
    // Measured, not derived from the custom property — the token is in rem and
    // the root font size is not ours to assume.
    const threshold = (header?.getBoundingClientRect().height ?? 52) + 28;

    // Sorted by real document position, so a nested target (Getting in, which
    // lives inside the manual) resolves correctly regardless of NAV order.
    const passed = entries
      .map((e) => ({ ...e, top: e.el.getBoundingClientRect().top }))
      .sort((a, b) => a.top - b.top)
      .filter((e) => e.top <= threshold);

    const active = passed.length > 0 ? passed[passed.length - 1].link : entries[0].link;
    if (active === current) return;

    current?.removeAttribute('aria-current');
    active.setAttribute('aria-current', 'true');
    current = active;

    // Keep the active chip in view in the horizontally scrolling header.
    const navBox = nav.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    if (box.left < navBox.left || box.right > navBox.right) {
      nav.scrollTo({
        left: active.offsetLeft - nav.clientWidth / 2 + active.clientWidth / 2,
        behavior: 'smooth',
      });
    }
  };

  const schedule = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  };

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  update();
}

export {};
