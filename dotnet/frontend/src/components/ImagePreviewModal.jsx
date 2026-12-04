import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, X, AlertCircle, RotateCw, FlipHorizontal2, Loader2 } from 'lucide-react';

let lastCopyAnnouncement = '';

function legacyCopy(text) {
  const previousFocus = document.activeElement;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

async function writeTextToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return legacyCopy(text);
  }
}

export default function ImagePreviewModal({
  isOpen,
  imageUrl,
  publicUrl,
  title = 'แสดงรูปภาพ',
  subtitle = '',
  canTransform = false,
  transforming = false,
  onTransform = null,
  onClose,
}) {
  const dialogRef = useRef(null);
  const copyTimerRef = useRef(null);
  const titleId = useId();
  const urlInputId = useId();

  const [copyStatus, setCopyStatus] = useState('idle'); // 'idle' | 'copied' | 'failed'
  const [statusMessage, setStatusMessage] = useState('');

  const effectivePublicUrl = publicUrl || imageUrl || '';

  const reportCopyOutcome = (ok) => {
    clearTimeout(copyTimerRef.current);
    setCopyStatus('idle');
    setStatusMessage('');

    let message = ok ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกไม่สำเร็จ';
    if (message === lastCopyAnnouncement) {
      message += '\u00A0';
    }
    lastCopyAnnouncement = message;

    requestAnimationFrame(() => {
      setCopyStatus(ok ? 'copied' : 'failed');
      setStatusMessage(message);
    });

    copyTimerRef.current = setTimeout(() => {
      setCopyStatus('idle');
      setStatusMessage('');
    }, 2200);
  };

  // Sync open state with native showModal() / close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && imageUrl) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen, imageUrl]);

  // Handle native close event + closedby fallback for Safari/older browsers
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      clearTimeout(copyTimerRef.current);
      setCopyStatus('idle');
      setStatusMessage('');
      onClose?.();
    };

    dialog.addEventListener('close', handleClose);

    // Fallback light-dismiss only when native `closedby` is unsupported (e.g. Safari)
    let cleanupBackdrop = null;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onPointerDown = (e) => {
        pressedOutside = outside(e);
      };
      const onPointerUp = (e) => {
        if (pressedOutside && outside(e) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupBackdrop = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupBackdrop?.();
    };
  }, [onClose]);

  // Register Invoker Commands (`command="--copy"`) with progressive click fallback (single path only)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const performCopy = async (targetEl) => {
      if (!targetEl) return;
      const text = targetEl.matches('input, textarea')
        ? targetEl.value.trim()
        : targetEl.innerText.trim();
      if (!text) return;
      const ok = await writeTextToClipboard(text);
      reportCopyOutcome(ok);
    };

    if ('CommandEvent' in window) {
      const onCommand = (event) => {
        if (event.command === '--copy' && event.target?.id === urlInputId) {
          void performCopy(event.target);
        }
      };
      document.addEventListener('command', onCommand, true);
      return () => document.removeEventListener('command', onCommand, true);
    }

    const onClickFallback = (event) => {
      if (event.defaultPrevented) return;
      const button = event.target?.closest?.('button[command="--copy"]');
      if (!button) return;
      const targetId = button.getAttribute('commandfor');
      if (targetId !== urlInputId) return;
      const target = document.getElementById(targetId);
      if (target) {
        void performCopy(target);
      }
    };
    dialog.addEventListener('click', onClickFallback);
    return () => dialog.removeEventListener('click', onClickFallback);
  }, [urlInputId]);

  useEffect(() => {
    return () => clearTimeout(copyTimerRef.current);
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="image-preview-dialog"
      aria-labelledby={titleId}
      {...{ closedby: 'any' }}
    >
      <div className="bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] border border-slate-200">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 id={titleId} className="text-base font-bold text-slate-800 truncate">
              {title}
            </h1>
            {subtitle && (
              <p className="text-xs text-slate-500 mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
          <form method="dialog" className="shrink-0">
            <button
              type="submit"
              aria-label="ปิดหน้าต่างแสดงรูปภาพ"
              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/80 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </form>
        </div>

        {/* Full Image Preview */}
        <div className="bg-slate-900/95 p-4 flex items-center justify-center overflow-auto min-h-[240px] max-h-[62vh]">
          {imageUrl && (
            <img
              src={imageUrl}
              alt={title}
              className="max-w-full max-h-[58vh] w-auto h-auto object-contain rounded-lg shadow-lg"
            />
          )}
        </div>

        {/* Public Link & Action Footer */}
        <div className="px-5 py-4 bg-white border-t border-slate-200 space-y-3">
          {canTransform && typeof onTransform === 'function' && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
              <span className="text-xs font-semibold text-slate-600">
                ปรับทิศทางภาพ (กรณีภาพกลับด้าน/ตะแคง):
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={transforming}
                  onClick={() => onTransform({ rotateDegrees: 0, flipHorizontal: true })}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-300 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {transforming ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  กลับซ้าย-ขวา (แก้ Mirror)
                </button>
                <button
                  type="button"
                  disabled={transforming}
                  onClick={() => onTransform({ rotateDegrees: 90, flipHorizontal: false })}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-50 text-blue-800 hover:bg-blue-100 border border-blue-200 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {transforming ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />}
                  หมุนขวา 90°
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={urlInputId} className="text-xs font-semibold text-slate-600">
              ลิงก์สาธารณะ (Public Link)
            </label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                id={urlInputId}
                type="text"
                readOnly
                value={effectivePublicUrl}
                onFocus={(e) => e.target.select()}
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-slate-700 bg-slate-100 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/30"
              />

              <div className="flex items-center gap-2 shrink-0">
                <span className="relative inline-flex items-center gap-2">
                  <button
                    type="button"
                    autoFocus
                    {...{ command: '--copy', commandfor: urlInputId }}
                    data-copied={copyStatus === 'copied' ? '' : undefined}
                    data-failed={copyStatus === 'failed' ? '' : undefined}
                    className={`min-h-[38px] min-w-[38px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-colors cursor-pointer shadow-sm ${
                      copyStatus === 'copied'
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : copyStatus === 'failed'
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-primary hover:bg-[#002882] text-white'
                    }`}
                  >
                    {copyStatus === 'copied' ? (
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : copyStatus === 'failed' ? (
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {copyStatus === 'copied'
                        ? 'คัดลอกลิงก์แล้ว'
                        : copyStatus === 'failed'
                        ? 'คัดลอกไม่สำเร็จ'
                        : 'Copy Public Link'}
                    </span>
                  </button>
                  <span
                    role="status"
                    data-visible={statusMessage ? 'true' : 'false'}
                    className="copy-feedback-tip sr-only sm:not-sr-only sm:absolute sm:-top-9 sm:left-1/2 sm:-translate-x-1/2 sm:whitespace-nowrap sm:px-2.5 sm:py-1 sm:rounded-md sm:text-xs sm:font-semibold sm:bg-slate-900 sm:text-white sm:shadow-md pointer-events-none"
                  >
                    {statusMessage}
                  </span>
                </span>

                {effectivePublicUrl && (
                  <a
                    href={effectivePublicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>เปิดแท็บใหม่</span>
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
