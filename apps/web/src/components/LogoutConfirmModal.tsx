import { IconLogout, IconX } from '@tabler/icons-react';
import { useState } from 'react';
import BottomSheetModal from './BottomSheetModal';

interface LogoutConfirmModalProps {
  open: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

export default function LogoutConfirmModal({
  open,
  busy = false,
  onClose,
  onConfirm,
}: LogoutConfirmModalProps) {
  return (
    <BottomSheetModal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Keluar"
      icon={
        <span className="flex size-9 items-center justify-center rounded-lg bg-error/12 text-error">
          <IconLogout size={19} stroke={1.85} aria-hidden="true" />
        </span>
      }
      size="sm"
      closeLabel="Batal keluar"
      footer={
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="btn btn-ghost btn-sm gap-1.5 border border-base-300"
          >
            <IconX size={16} stroke={1.85} aria-hidden="true" />
            <span>Batal</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className="btn btn-error btn-sm gap-1.5"
          >
            {busy ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              <IconLogout size={16} stroke={1.85} aria-hidden="true" />
            )}
            <span>Keluar</span>
          </button>
        </div>
      }
    >
      <div className="flex flex-col items-center py-3 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-error/12 text-error">
          <IconLogout size={28} stroke={1.75} aria-hidden="true" />
        </span>
        <p className="mt-3 text-base font-semibold tracking-tight">Keluar dari akun?</p>
      </div>
    </BottomSheetModal>
  );
}

export function AdminLogoutButton() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await fetch('/api/auth/sign-out', { method: 'POST', credentials: 'same-origin' });
      window.location.href = '/';
    } catch {
      setBusy(false);
    }
  };

  return (
    <>
      <span className="tooltip tooltip-bottom tooltip-end th-tip-mobile-only" data-tip="Keluar">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Keluar"
          className="btn btn-ghost btn-sm btn-square text-base-content/75 hover:text-error sm:w-auto sm:gap-1.5 sm:px-2.5 sm:text-xs"
        >
          <IconLogout size={17} stroke={1.75} aria-hidden="true" />
          <span className="hidden sm:inline">Keluar</span>
        </button>
      </span>

      <LogoutConfirmModal
        open={open}
        busy={busy}
        onClose={() => setOpen(false)}
        onConfirm={handleConfirm}
      />
    </>
  );
}
