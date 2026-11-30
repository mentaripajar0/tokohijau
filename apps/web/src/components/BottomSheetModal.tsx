import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface BottomSheetModalProps {
  open: boolean;
  onClose: () => void;
  maxWidthClass?: string;
  closeLabel?: string;
  children: ReactNode;
}

const FLICK_MIN_DISTANCE_PX = 28;
const FLICK_MIN_VELOCITY = 0.42; // px per ms

function hasScrolledParent(target: EventTarget | null, boundary: HTMLElement | null): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== boundary) {
    if (node.scrollTop > 0) return true;
    node = node.parentElement;
  }
  return boundary ? boundary.scrollTop > 0 : false;
}

function rubberBandUp(absDy: number): number {
  return -Math.min(24, Math.round(Math.pow(absDy, 0.72) * 1.4));
}

export default function BottomSheetModal({
  open,
  onClose,
  maxWidthClass = 'max-w-md',
  closeLabel = 'Tutup',
  children,
}: BottomSheetModalProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const handleBarRef = useRef<HTMLSpanElement | null>(null);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [mounted, setMounted] = useState(open);

  // Sync mount/unmount and run smooth GPU entry transition (no CSS keyframe fill-mode lock!)
  useEffect(() => {
    if (open) {
      closingRef.current = false;
      setMounted(true);
    } else if (!closingRef.current) {
      setMounted(false);
    }
  }, [open]);

  const animateClose = useCallback((velocityPxPerMs = 0) => {
    if (closingRef.current) return;
    closingRef.current = true;

    const box = boxRef.current;
    const backdrop = backdropRef.current;
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 640;

    if (box) {
      const sheetHeight = Math.max(box.offsetHeight, 320);
      const durationMs =
        velocityPxPerMs > 0.5
          ? Math.max(130, Math.min(220, Math.round(sheetHeight / velocityPxPerMs)))
          : 210;

      box.style.transition = `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${durationMs}ms ease`;
      box.style.transform = isDesktop ? 'translate3d(0, 12px, 0) scale(0.96)' : 'translate3d(0, 100%, 0)';
      box.style.opacity = isDesktop ? '0' : '0.9';

      if (backdrop) {
        backdrop.style.transition = `opacity ${durationMs}ms ease`;
        backdrop.style.opacity = '0';
      }

      window.setTimeout(() => {
        setMounted(false);
        onCloseRef.current();
      }, durationMs);
    } else {
      setMounted(false);
      onCloseRef.current();
    }
  }, []);

  // Entry animation + Escape key + body overscroll lock
  useEffect(() => {
    if (!mounted || !open) return;
    const box = boxRef.current;
    const backdrop = backdropRef.current;
    const isDesktop = window.innerWidth >= 640;

    const prevOverscroll = document.body.style.overscrollBehaviorY;
    document.body.style.overscrollBehaviorY = 'none';

    if (box && backdrop) {
      box.style.transition = 'none';
      box.style.transform = isDesktop
        ? 'translate3d(0, 14px, 0) scale(0.96)'
        : 'translate3d(0, 100%, 0)';
      box.style.opacity = isDesktop ? '0' : '1';
      backdrop.style.transition = 'none';
      backdrop.style.opacity = '0';

      // Double rAF guarantees initial off-screen frame paints before transitioning in
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (closingRef.current || !boxRef.current || !backdropRef.current) return;
          boxRef.current.style.transition =
            'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 210ms ease';
          boxRef.current.style.transform = 'translate3d(0, 0, 0) scale(1)';
          boxRef.current.style.opacity = '1';
          backdropRef.current.style.transition = 'opacity 200ms ease-out';
          backdropRef.current.style.opacity = '1';
        });
      });
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') animateClose();
    };
    window.addEventListener('keydown', onKey);

    return () => {
      document.body.style.overscrollBehaviorY = prevOverscroll;
      window.removeEventListener('keydown', onKey);
    };
  }, [mounted, open, animateClose]);

  // Direct non-passive touch & pointer listeners for true 60-120fps 1:1 realtime drag
  useEffect(() => {
    if (!mounted || !open) return;
    const box = boxRef.current;
    if (!box) return;

    let active = false;
    let dragging = false;
    let lockedHorizontal = false;
    let startX = 0;
    let startY = 0;
    let currentDy = 0;
    let lastY = 0;
    let lastTime = 0;
    let recentVelocity = 0;

    const setHandleActive = (isActive: boolean) => {
      const bar = handleBarRef.current;
      if (!bar) return;
      bar.style.width = isActive ? '3rem' : '2.5rem';
      bar.style.backgroundColor = isActive ? 'var(--color-primary)' : 'var(--color-base-300)';
    };

    const applyRealtimeFrame = (dy: number) => {
      const backdrop = backdropRef.current;
      const sheetHeight = Math.max(box.offsetHeight, 260);
      const renderedY = dy >= 0 ? dy : rubberBandUp(-dy);

      box.style.transition = 'none';
      box.style.transform = `translate3d(0, ${renderedY}px, 0)`;

      if (backdrop) {
        backdrop.style.transition = 'none';
        const progress = Math.max(0, Math.min(1, dy / sheetHeight));
        backdrop.style.opacity = String(Math.max(0.08, 1 - progress * 0.92));
      }
    };

    const snapBack = () => {
      const backdrop = backdropRef.current;
      setHandleActive(false);
      box.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      box.style.transform = 'translate3d(0, 0, 0) scale(1)';
      if (backdrop) {
        backdrop.style.transition = 'opacity 220ms ease-out';
        backdrop.style.opacity = '1';
      }
    };

    const beginDrag = (clientX: number, clientY: number, target: EventTarget | null) => {
      if (closingRef.current) return;
      if (hasScrolledParent(target, box)) {
        active = false;
        return;
      }
      active = true;
      dragging = false;
      lockedHorizontal = false;
      startX = clientX;
      startY = clientY;
      currentDy = 0;
      lastY = clientY;
      lastTime = performance.now();
      recentVelocity = 0;
    };

    const moveDrag = (clientX: number, clientY: number, preventDefault: () => void) => {
      if (!active || closingRef.current) return;
      const dx = clientX - startX;
      const dy = clientY - startY;

      if (!dragging && !lockedHorizontal) {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
          lockedHorizontal = true;
          active = false;
          return;
        }
        if (Math.abs(dy) < 5) return;
        // Only start dragging upward if user started on the grab handle area; downward starts anywhere at scrollTop=0
        if (dy < 0 && startY - box.getBoundingClientRect().top > 64) {
          active = false;
          return;
        }
        dragging = true;
        setHandleActive(true);
      }

      if (!dragging) return;
      preventDefault();

      const now = performance.now();
      const dt = now - lastTime;
      if (dt > 0) {
        const instantV = (clientY - lastY) / dt;
        // Smooth exponential moving average of velocity for natural flick detection
        recentVelocity = recentVelocity * 0.4 + instantV * 0.6;
        lastY = clientY;
        lastTime = now;
      }

      currentDy = dy;
      applyRealtimeFrame(dy);
    };

    const endDrag = () => {
      if (!active) return;
      active = false;
      if (!dragging) return;
      dragging = false;
      setHandleActive(false);

      const sheetHeight = Math.max(box.offsetHeight, 260);
      const dismissThreshold = Math.min(110, sheetHeight * 0.28);
      const shouldDismiss =
        currentDy >= dismissThreshold ||
        (currentDy >= FLICK_MIN_DISTANCE_PX && recentVelocity >= FLICK_MIN_VELOCITY);

      if (shouldDismiss) {
        animateClose(Math.max(0.5, recentVelocity));
      } else {
        snapBack();
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      beginDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      moveDrag(e.touches[0].clientX, e.touches[0].clientY, () => {
        if (e.cancelable) e.preventDefault();
      });
    };

    const onTouchEnd = () => endDrag();

    // Pointer fallback for mouse dragging the grab handle (e.g. desktop or DevTools touch)
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-sheet-handle]')) return;
      beginDrag(e.clientX, e.clientY, e.target);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !active) return;
      moveDrag(e.clientX, e.clientY, () => e.preventDefault());
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      endDrag();
    };

    box.addEventListener('touchstart', onTouchStart, { passive: true });
    box.addEventListener('touchmove', onTouchMove, { passive: false });
    box.addEventListener('touchend', onTouchEnd, { passive: true });
    box.addEventListener('touchcancel', onTouchEnd, { passive: true });
    box.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    return () => {
      box.removeEventListener('touchstart', onTouchStart);
      box.removeEventListener('touchmove', onTouchMove);
      box.removeEventListener('touchend', onTouchEnd);
      box.removeEventListener('touchcancel', onTouchEnd);
      box.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [mounted, open, animateClose]);

  if (!mounted) return null;

  return (
    <dialog open className="modal modal-open modal-bottom sm:modal-middle">
      <div
        ref={boxRef}
        className={`th-sheet-interactive modal-box ${maxWidthClass} border border-base-300 p-6 overscroll-contain will-change-transform`}
      >
        {/* Interactive swipe-down grab handle (touch-action: none so drag starts instantly) */}
        <div
          data-sheet-handle
          className="mx-auto -mt-2 mb-3 flex cursor-grab touch-none justify-center py-2 active:cursor-grabbing sm:hidden"
          aria-hidden="true"
        >
          <span
            ref={handleBarRef}
            className="h-1 w-10 rounded-full bg-base-300 transition-all duration-150"
          />
        </div>

        <button
          type="button"
          onClick={() => animateClose()}
          className="btn btn-circle btn-ghost btn-sm absolute right-3 top-3"
          aria-label={closeLabel}
        >
          ✕
        </button>

        {children}
      </div>

      <div
        ref={backdropRef}
        className="modal-backdrop backdrop-blur-[2px]"
        onClick={() => animateClose()}
      />
    </dialog>
  );
}
