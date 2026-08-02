/** Small DOM helpers shared by the islands. No framework, no dependencies. */

/**
 * Copies text, falling back to the legacy path for non-secure contexts —
 * `navigator.clipboard` is undefined over plain HTTP, which is exactly the
 * situation a guest testing on a local network might hit.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Speaks a message through the page's single status region. */
export function announce(message: string): void {
  const region = document.querySelector<HTMLElement>('[data-live]');
  if (!region) return;
  region.textContent = '';
  window.setTimeout(() => {
    region.textContent = message;
  }, 60);
}

/** Flashes "Copied" on an element for a moment. */
export function flashCopied(el: HTMLElement, ms = 1600): void {
  el.dataset.copied = 'true';
  window.setTimeout(() => {
    delete el.dataset.copied;
  }, ms);
}

/** Wires a click handler that copies and flashes. */
export function onCopy(button: HTMLElement, flashTarget: HTMLElement, getText: () => string, label: string): void {
  button.addEventListener('click', async () => {
    const text = getText();
    if (!text) return;
    const ok = await copyText(text);
    if (ok) {
      flashCopied(flashTarget);
      announce(`${label} copied`);
    } else {
      announce(`Could not copy. ${label} is ${text}`);
    }
  });
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
