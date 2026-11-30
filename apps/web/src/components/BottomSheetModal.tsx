import { IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

interface BottomSheetModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
  closeLabel?: string;
  children: ReactNode;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-2xl',
};

const FLICK_MIN_DISTANCE_PX = 28;
const FLICK_MIN_VELOCITY = 0.42; // px per ms

let activeModalLocks = 0;
let savedHtmlOverflow = '';
let savedBodyOverflow = '';
let savedBodyOverscroll = '';

function acquireScrollLock(): () => void {
  if (typeof document === 'undefined') return () => {};
  if (activeModalLocks === 0) {
    savedHtmlOverflow = document.documentElement.style.overflow;
    savedBodyOverflow = document.body.style.overflow;
    savedBodyOverscroll = document.body.style.overscrollBehaviorY;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehaviorY = 'none';
  }
  activeModalLocks += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeModalLocks = Math.max(0, activeModalLocks - 1);
    if (activeModalLocks === 0) {
      document.documentElement.style.overflow = savedHtmlOverflow;
      document.body.style.overflow = savedBodyOverflow;
      document.body.style.overscrollBehaviorY = savedBodyOverscroll;
    }
  };
}

function rubberBandUp(absDy: number): number {
  return -Math.min(24, Math.round(Math.pow(absDy, 0.72) * 1.4));
}

export default function BottomSheetModal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  footer,
  size = 'md',
  closeLabel = 'Tutup',
  children,
}: BottomSheetModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragZoneRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const handleBarRef = useRef<HTMLSpanElement | null>(null);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [mounted, setMounted] = useState(open);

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
      box.style.transform = isDesktop
        ? 'translate3d(0, 12px, 0) scale(0.96)'
        : 'translate3d(0, 100%, 0)';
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

  // Entry transition + Escape key + scroll lock + visualViewport height sync (mobile keyboard safe)
  useEffect(() => {
    if (!mounted || !open) return;
    const dialog = dialogRef.current;
    const box = boxRef.current;
    const backdrop = backdropRef.current;
    const isDesktop = window.innerWidth >= 640;

    const releaseScrollLock = acquireScrollLock();

    const syncViewport = () => {
      if (!dialog) return;
      const vv = window.visualViewport;
      if (vv && vv.height >= 240) {
        dialog.style.setProperty('--th-modal-vh', `${Math.round(vv.height)}px`);
        dialog.style.setProperty('--th-modal-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
      } else {
        dialog.style.removeProperty('--th-modal-vh');
        dialog.style.removeProperty('--th-modal-top');
      }
    };

    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);

    if (box && backdrop) {
      box.style.transition = 'none';
      box.style.transform = isDesktop
        ? 'translate3d(0, 14px, 0) scale(0.96)'
        : 'translate3d(0, 100%, 0)';
      box.style.opacity = isDesktop ? '0' : '1';
      backdrop.style.transition = 'none';
      backdrop.style.opacity = '0';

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
      releaseScrollLock();
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('keydown', onKey);
    };
  }, [mounted, open, animateClose]);

  // Drag-to-close scoped strictly to the header/handle drag zone so form/body scrolling never conflicts
  useEffect(() => {
    if (!mounted || !open) return;
    const box = boxRef.current;
    const dragZone = dragZoneRef.current;
    if (!box || !dragZone) return;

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
      const el = target instanceof HTMLElement ? target : null;
      if (el?.closest('button, a, input, select, textarea')) return;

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
        dragging = true;
        setHandleActive(true);
      }

      if (!dragging) return;
      preventDefault();

      const now = performance.now();
      const dt = now - lastTime;
      if (dt > 0) {
        const instantV = (clientY - lastY) / dt;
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

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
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

    dragZone.addEventListener('touchstart', onTouchStart, { passive: true });
    dragZone.addEventListener('touchmove', onTouchMove, { passive: false });
    dragZone.addEventListener('touchend', onTouchEnd, { passive: true });
    dragZone.addEventListener('touchcancel', onTouchEnd, { passive: true });
    dragZone.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    return () => {
      dragZone.removeEventListener('touchstart', onTouchStart);
      dragZone.removeEventListener('touchmove', onTouchMove);
      dragZone.removeEventListener('touchend', onTouchEnd);
      dragZone.removeEventListener('touchcancel', onTouchEnd);
      dragZone.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [mounted, open, animateClose]);

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <dialog
      ref={dialogRef}
      open
      className="th-modal-dialog modal modal-open modal-bottom sm:modal-middle"
    >
      <div
        ref={boxRef}
        className={`th-sheet-interactive modal-box flex w-full max-w-none flex-col overflow-hidden rounded-t-2xl rounded-b-none border-x-0 border-b-0 border-t border-base-300 bg-base-100 p-0 shadow-xl overscroll-contain will-change-transform sm:rounded-2xl sm:border ${SIZE_CLASSES[size]}`}
      >
        {/* Unified Drag Zone + Aligned Header */}
        <div
          ref={dragZoneRef}
          data-sheet-drag-zone
          className="shrink-0 cursor-grab touch-none select-none border-b border-base-300/70 px-5 pb-3.5 pt-2.5 active:cursor-grabbing sm:px-6 sm:pt-5"
        >
          <div className="mx-auto mb-2.5 flex justify-center sm:hidden" aria-hidden="true">
            <span
              ref={handleBarRef}
              className="h-1 w-10 rounded-full bg-base-300 transition-all duration-150"
            />
          </div>

          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {icon && <div className="shrink-0">{icon}</div>}
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold tracking-tight sm:text-lg">
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 truncate text-xs text-base-content/60">{subtitle}</p>
                )}
              </div>
            </div>

            <span className="tooltip tooltip-left -mr-1.5 -mt-0.5 shrink-0" data-tip={closeLabel}>
              <button
                type="button"
                onClick={() => animateClose()}
                className="btn btn-circle btn-ghost btn-sm"
                aria-label={closeLabel}
              >
                <IconX size={18} stroke={1.75} aria-hidden="true" />
              </button>
            </span>
          </div>
        </div>

        {/* Scrollable Content Body (min-h-0 guarantees flex overflow scrolling) */}
        <div
          className={`th-sheet-scroll min-h-0 flex-1 overflow-y-auto px-5 pt-4 sm:px-6 sm:py-5 ${
            footer ? 'pb-5' : 'pb-[max(1.5rem,env(safe-area-inset-bottom))]'
          }`}
        >
          {children}
        </div>

        {/* Optional Sticky Footer Action Bar */}
        {footer && (
          <div className="shrink-0 border-t border-base-300/80 bg-base-100/95 px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:px-6 sm:py-4">
            {footer}
          </div>
        )}
      </div>

      <div
        ref={backdropRef}
        className="modal-backdrop backdrop-blur-[2px]"
        onClick={() => animateClose()}
      />
    </dialog>,
    document.body
  );
}
