import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface BottomSheetModalProps {
  open: boolean;
  onClose: () => void;
  maxWidthClass?: string;
  closeLabel?: string;
  children: ReactNode;
}

const DISMISS_DISTANCE_PX = 90;
const FLICK_MIN_DISTANCE_PX = 36;
const FLICK_MIN_VELOCITY = 0.45; // px per ms

function hasScrolledParent(target: EventTarget | null, boundary: HTMLElement | null): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== boundary) {
    if (node.scrollTop > 0) return true;
    node = node.parentElement;
  }
  return boundary ? boundary.scrollTop > 0 : false;
}

export default function BottomSheetModal({
  open,
  onClose,
  maxWidthClass = 'max-w-md',
  closeLabel = 'Tutup',
  children,
}: BottomSheetModalProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const draggingRef = useRef<boolean>(false);

  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setDragY(0);
      setIsDragging(false);
      setIsClosing(false);
    }
  }, [open]);

  const animateClose = useCallback(() => {
    if (isClosing) return;
    setIsDragging(false);
    setIsClosing(true);
    setTimeout(() => {
      onClose();
    }, 190);
  }, [isClosing, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') animateClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, animateClose]);

  if (!open) return null;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isClosing || e.touches.length !== 1) return;
    // Allow inner scroll containers to scroll upward naturally before dragging sheet
    if (hasScrolledParent(e.target, boxRef.current)) {
      startYRef.current = null;
      return;
    }
    startYRef.current = e.touches[0].clientY;
    startTimeRef.current = performance.now();
    draggingRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (startYRef.current === null || isClosing || e.touches.length !== 1) return;
    const deltaY = e.touches[0].clientY - startYRef.current;

    if (deltaY <= 0) {
      if (draggingRef.current) {
        setDragY(0);
      }
      return;
    }

    // Wait for a small deadzone (6px) before locking into sheet drag
    if (!draggingRef.current && deltaY < 6) return;

    draggingRef.current = true;
    setIsDragging(true);
    setDragY(deltaY);
  };

  const handleTouchEnd = () => {
    if (startYRef.current === null) return;
    const elapsed = Math.max(1, performance.now() - startTimeRef.current);
    const velocity = dragY / elapsed;
    const shouldClose =
      draggingRef.current &&
      (dragY >= DISMISS_DISTANCE_PX ||
        (dragY >= FLICK_MIN_DISTANCE_PX && velocity >= FLICK_MIN_VELOCITY));

    startYRef.current = null;
    draggingRef.current = false;

    if (shouldClose) {
      animateClose();
    } else {
      setIsDragging(false);
      setDragY(0);
    }
  };

  const backdropOpacity = isClosing
    ? 0
    : isDragging
      ? Math.max(0.15, 1 - dragY / 320)
      : undefined;

  const sheetTransform = isClosing
    ? 'translate3d(0, 100%, 0)'
    : dragY > 0
      ? `translate3d(0, ${dragY}px, 0)`
      : undefined;

  return (
    <dialog open className="modal modal-open modal-bottom sm:modal-middle">
      <div
        ref={boxRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform: sheetTransform,
          transition: isDragging
            ? 'none'
            : isClosing || dragY === 0
              ? 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 190ms ease'
              : undefined,
          opacity: isClosing ? 0.6 : undefined,
        }}
        className={`th-sheet-box th-sheet-interactive modal-box ${maxWidthClass} border border-base-300 p-6 overscroll-contain`}
      >
        {/* Interactive swipe-down grab handle (mobile) */}
        <div
          className="mx-auto -mt-2 mb-3 flex cursor-grab justify-center py-1.5 sm:hidden"
          aria-hidden="true"
        >
          <span
            className={`h-1 rounded-full transition-all duration-150 ${
              isDragging ? 'w-12 bg-primary/70' : 'w-10 bg-base-300'
            }`}
          />
        </div>

        <button
          type="button"
          onClick={animateClose}
          className="btn btn-circle btn-ghost btn-sm absolute right-3 top-3"
          aria-label={closeLabel}
        >
          ✕
        </button>

        {children}
      </div>

      <div
        className="modal-backdrop th-backdrop"
        style={{
          opacity: backdropOpacity,
          transition: isDragging ? 'none' : 'opacity 190ms ease',
        }}
        onClick={animateClose}
      />
    </dialog>
  );
}
