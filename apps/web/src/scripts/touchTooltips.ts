/**
 * Mobile / Touch Long-Press Tooltip Controller.
 *
 * On touch devices (@media (hover: none), (pointer: coarse)), instant CSS :hover
 * tooltips are suppressed in global.css so quick taps never flash sticky tooltips.
 * Pressing and holding an icon button (~380ms) opens its DaisyUI tooltip cleanly
 * without triggering the button's click action or native browser context menu.
 */
const LONG_PRESS_MS = 380;
const MOVE_CANCEL_PX = 10;
const AUTO_HIDE_MS = 900;

declare global {
  interface Window {
    __thTouchTooltipsInit?: boolean;
  }
}

export function initTouchTooltips(): void {
  if (typeof window === 'undefined' || window.__thTouchTooltipsInit) return;
  window.__thTouchTooltipsInit = true;

  let pressTimer: number | null = null;
  let hideTimer: number | null = null;
  let pendingTip: HTMLElement | null = null;
  let activeTip: HTMLElement | null = null;
  let startX = 0;
  let startY = 0;
  let suppressClickUntil = 0;

  const clearPressTimer = () => {
    if (pressTimer !== null) {
      window.clearTimeout(pressTimer);
      pressTimer = null;
    }
    pendingTip = null;
  };

  const clearHideTimer = () => {
    if (hideTimer !== null) {
      window.clearTimeout(hideTimer);
      hideTimer = null;
    }
  };

  const closeActive = () => {
    clearHideTimer();
    if (activeTip) {
      activeTip.classList.remove('tooltip-open');
      activeTip = null;
    }
  };

  const isTouchTooltipAllowed = (tip: HTMLElement): boolean => {
    if (!tip.getAttribute('data-tip')) return false;
    if (tip.classList.contains('th-tip-mobile-only') && window.innerWidth >= 640) {
      return false;
    }
    return true;
  };

  document.addEventListener(
    'touchstart',
    (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        clearPressTimer();
        closeActive();
        return;
      }

      const target = e.target instanceof Element ? e.target : null;
      const tip = target?.closest<HTMLElement>('.tooltip[data-tip]') ?? null;

      if (activeTip && activeTip !== tip) {
        closeActive();
      }
      clearPressTimer();

      if (!tip || !isTouchTooltipAllowed(tip)) return;

      const touch = e.touches[0];
      pendingTip = tip;
      startX = touch.clientX;
      startY = touch.clientY;

      pressTimer = window.setTimeout(() => {
        pressTimer = null;
        if (!pendingTip) return;
        const targetTip = pendingTip;
        pendingTip = null;

        closeActive();
        activeTip = targetTip;
        targetTip.classList.add('tooltip-open');
        suppressClickUntil = performance.now() + 2000;

        try {
          if (typeof navigator.vibrate === 'function') {
            navigator.vibrate(10);
          }
        } catch {
          // ignore vibration permission errors
        }
      }, LONG_PRESS_MS);
    },
    { passive: true },
  );

  document.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        clearPressTimer();
        return;
      }
      const touch = e.touches[0];
      const dist = Math.hypot(touch.clientX - startX, touch.clientY - startY);

      if (pendingTip && dist > MOVE_CANCEL_PX) {
        clearPressTimer();
      }
      if (activeTip && dist > 24) {
        closeActive();
      }
    },
    { passive: true },
  );

  const handleTouchFinish = () => {
    clearPressTimer();
    if (activeTip) {
      suppressClickUntil = performance.now() + 450;
      clearHideTimer();
      hideTimer = window.setTimeout(closeActive, AUTO_HIDE_MS);
    }
  };

  document.addEventListener('touchend', handleTouchFinish, { passive: true });
  document.addEventListener('touchcancel', () => {
    clearPressTimer();
    closeActive();
  }, { passive: true });

  document.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (performance.now() <= suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
        suppressClickUntil = 0;
      }
    },
    { capture: true },
  );

  document.addEventListener('contextmenu', (e: MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    if ((activeTip || pendingTip) && target?.closest('.tooltip[data-tip]')) {
      e.preventDefault();
    }
  });

  window.addEventListener(
    'scroll',
    () => {
      clearPressTimer();
      closeActive();
    },
    { passive: true, capture: true },
  );
}

initTouchTooltips();
