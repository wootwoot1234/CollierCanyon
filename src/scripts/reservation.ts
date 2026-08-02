/**
 * The reservation island.
 *
 * Decodes `q`, resolves the mode against San Diego time, and fills the panel
 * the server already laid out. It never adds or removes structure, which is
 * what keeps the resolve free of layout shift.
 */
import { decodeToken, readTokenFromQuery, type Reservation } from '../lib/token';
import { formatDate, formatHour, formatStay, isCodeLive, resolveMode } from '../lib/mode';
import { onCopy } from './dom';

/** Writes the same text into every matching slot on the page. */
function setAll(selector: string, value: string): void {
  document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    el.textContent = value;
  });
}

/**
 * The door code and WiFi password. Called only for UPCOMING and ACTIVE — once
 * a stay is over these are never written into the document at all, rather than
 * written and then hidden in CSS where anyone could read them back out.
 */
function fillSecrets(panel: HTMLElement, res: Reservation, upcoming: boolean, codeLive: boolean): void {
  const digits = res.doorCode.split('');
  panel.querySelectorAll<HTMLElement>('.keycap').forEach((cap, i) => {
    cap.textContent = digits[i] ?? '•';
  });
  setAll('[data-code-readout]', `Door code ${digits.join(' ')}`);

  if (upcoming) {
    setAll(
      '[data-activation]',
      `Activates at ${formatHour(res.checkInHour)} on ${formatDate(res.checkIn)}. `,
    );
  } else if (!codeLive) {
    // Check-in day, before the check-in hour: the panel is live but the lock
    // is not armed yet.
    setAll('[data-activation-pending]', `Activates at ${formatHour(res.checkInHour)} today. `);
  }

  const keypad = panel.querySelector<HTMLElement>('[data-keypad]');
  const codeButton = panel.querySelector<HTMLElement>('[data-copy-code]');
  if (keypad && codeButton) onCopy(codeButton, keypad, () => res.doorCode, 'Door code');

  if (res.wifiPassword) {
    setAll('[data-res-wifi]', res.wifiPassword);
    document.querySelectorAll<HTMLElement>('[data-copy-wifi]').forEach((button) => {
      onCopy(button, button, () => res.wifiPassword, 'WiFi password');
    });
  } else {
    // A link generated without --wifi. Say nothing rather than showing dots
    // that never resolve.
    document.querySelectorAll<HTMLElement>('.res__wifi, [data-wifi-block]').forEach((el) => {
      el.hidden = true;
    });
  }
}

const reservation = decodeToken(readTokenFromQuery(window.location.search));
const mode = resolveMode(reservation);
const root = document.documentElement;

// One attribute drives the whole page: the come-back block and every
// [data-secret] element key off it.
root.dataset.mode = mode.toLowerCase();
if (mode === 'PUBLIC') root.dataset.token = 'none';

const panel = document.querySelector<HTMLElement>('[data-reservation]');

if (panel) {
  panel.dataset.mode = mode.toLowerCase();

  if (reservation && mode !== 'PUBLIC') {
    const codeLive = isCodeLive(reservation);
    panel.dataset.codeLive = String(codeLive);

    setAll('[data-res-stay]', formatStay(reservation));
    setAll(
      '[data-res-times]',
      `Check in from ${formatHour(reservation.checkInHour)} · ` +
        `Checkout by ${formatHour(reservation.checkOutHour)}`,
    );

    if (mode !== 'PAST') {
      fillSecrets(panel, reservation, mode === 'UPCOMING', codeLive);
    }
  }
}

/* --- copy buttons outside the panel (the address) ------------------ */

document.querySelectorAll<HTMLElement>('[data-copy]').forEach((button) => {
  const value = button.dataset.copy ?? '';
  const label = button.dataset.copyLabel ?? 'Text';
  onCopy(button, button, () => value, label);
});

export {};
