import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  title: string;
  badge?: string;
  onClose: () => void;
  closeLabel?: string;
  maxWidthClass?: string;
  hideFooterButton?: boolean;
  children: React.ReactNode;
}

export function Modal({
  title,
  badge,
  onClose,
  closeLabel = 'Close',
  maxWidthClass = 'max-w-sm',
  hideFooterButton = false,
  children,
}: ModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0F231A]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="agrivision-modal-title"
      onClick={onClose}
    >
      <div
        className={`animate-modal-in my-auto w-full ${maxWidthClass} max-h-[90vh] overflow-y-auto rounded-2xl border border-[#DCE7E0] bg-white p-5 shadow-2xl sm:p-6`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="agrivision-modal-title"
              className="text-base font-bold text-[#142B3B] sm:text-lg"
            >
              {title}
            </h2>
            {badge && (
              <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B]">
                {badge}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-[#5D727D] transition hover:bg-[#F2F7F4] hover:text-[#142B3B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
            aria-label={closeLabel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3">{children}</div>

        {!hideFooterButton && (
          <button
            type="button"
            onClick={onClose}
            className="mt-5 w-full rounded-xl bg-[#176B45] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#125637] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
          >
            {closeLabel}
          </button>
        )}
      </div>
    </div>
  );
}
