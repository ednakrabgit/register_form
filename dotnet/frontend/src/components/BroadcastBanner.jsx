import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Megaphone, AlertTriangle, AlertOctagon, ExternalLink, X, Clock } from 'lucide-react';
import { API_BASE_URL } from '../config/api';

const DISMISSED_STORAGE_KEY = 'viriyah_dismissed_announcements_v1';

function readDismissedMap() {
  try {
    const raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeDismissedMap(map) {
  try {
    localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function isSafeInternalRoute(url) {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//');
}

function isSafeExternalUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

function formatShortDate(dtStr) {
  if (!dtStr) return '';
  try {
    return new Date(dtStr).toLocaleString('th-TH', {
      day: 'numeric',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

const SEVERITY_STYLES = {
  Urgent: {
    container: 'bg-rose-50 border-rose-300 border-l-4 border-l-rose-600 text-rose-950 shadow-sm',
    badge: 'bg-rose-600 text-white',
    badgeText: 'ประกาศด่วน',
    iconBg: 'bg-rose-100 text-rose-700',
    button: 'bg-rose-600 hover:bg-rose-700 text-white',
    Icon: AlertOctagon,
  },
  Warning: {
    container: 'bg-amber-50 border-amber-300 border-l-4 border-l-amber-500 text-amber-950 shadow-sm',
    badge: 'bg-amber-500 text-white',
    badgeText: 'แจ้งเตือนสำคัญ',
    iconBg: 'bg-amber-100 text-amber-700',
    button: 'bg-amber-600 hover:bg-amber-700 text-white',
    Icon: AlertTriangle,
  },
  Info: {
    container: 'bg-blue-50/90 border-blue-200 border-l-4 border-l-[#2B375F] text-slate-900 shadow-xs',
    badge: 'bg-[#2B375F] text-white',
    badgeText: 'ข่าวสาร / ประกาศ',
    iconBg: 'bg-blue-100 text-[#2B375F]',
    button: 'bg-[#2B375F] hover:bg-[#001b47] text-white',
    Icon: Megaphone,
  },
};

export default function BroadcastBanner({
  audience = 'public',
  previewItems = null,
  className = '',
}) {
  const isPreview = Array.isArray(previewItems);
  const [items, setItems] = useState(isPreview ? previewItems : []);
  const [dismissedMap, setDismissedMap] = useState(() => (isPreview ? {} : readDismissedMap()));

  useEffect(() => {
    if (isPreview) {
      setItems(previewItems);
      return undefined;
    }

    let cancelled = false;
    const qs = audience ? `?audience=${encodeURIComponent(audience)}` : '';
    fetch(`${API_BASE_URL}/announcements/active${qs}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled && Array.isArray(data)) {
          setItems(data);
        }
      })
      .catch(() => {
        // Silent fallback when offline
      });

    return () => {
      cancelled = true;
    };
  }, [audience, isPreview, previewItems]);

  const handleDismiss = (item) => {
    if (isPreview || item.isDismissible === false) return;
    const next = {
      ...dismissedMap,
      [String(item.id)]: String(item.updatedAt || '1'),
    };
    setDismissedMap(next);
    writeDismissedMap(next);
  };

  const visibleItems = items.filter((item) => {
    if (isPreview) return true;
    if (item.isDismissible === false) return true;
    const dismissedVer = dismissedMap[String(item.id)];
    return dismissedVer !== String(item.updatedAt || '1');
  });

  if (visibleItems.length === 0) return null;

  return (
    <div className={`space-y-3 ${className}`} role="region" aria-label="ประกาศข่าวสารระบบ">
      {visibleItems.map((item) => {
        const sev = SEVERITY_STYLES[item.severity] || SEVERITY_STYLES.Info;
        const IconComp = sev.Icon;
        const hasInternalLink = isSafeInternalRoute(item.linkUrl);
        const hasExternalLink = isSafeExternalUrl(item.linkUrl);
        const linkText = item.linkLabel || 'เปิดดูรายละเอียด';

        return (
          <div
            key={item.id ?? item.title}
            className={`rounded-xl border px-4 py-3.5 transition-all ${sev.container}`}
          >
            <div className="flex items-start gap-3">
              <div className={`p-2 rounded-lg shrink-0 mt-0.5 relative ${sev.iconBg}`}>
                <IconComp className="w-5 h-5" />
                {item.severity === 'Urgent' && (
                  <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-600"></span>
                  </span>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${sev.badge}`}>
                    {sev.badgeText}
                  </span>
                  <h4 className="font-bold text-sm sm:text-base leading-snug">{item.title}</h4>
                </div>

                <p className="text-xs sm:text-sm opacity-90 whitespace-pre-line leading-relaxed">
                  {item.message}
                </p>

                {(hasInternalLink || hasExternalLink || item.endAt) && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      {hasInternalLink && (
                        <Link
                          to={item.linkUrl}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shadow-xs transition ${sev.button}`}
                        >
                          <span>{linkText}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                      )}
                      {hasExternalLink && (
                        <a
                          href={item.linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shadow-xs transition ${sev.button}`}
                        >
                          <span>{linkText}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>

                    {item.endAt && (
                      <span className="inline-flex items-center gap-1 text-[11px] opacity-70">
                        <Clock className="w-3 h-3" />
                        แสดงถึง {formatShortDate(item.endAt)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {!isPreview && item.isDismissible !== false && (
                <button
                  type="button"
                  onClick={() => handleDismiss(item)}
                  className="p-1 rounded-lg opacity-60 hover:opacity-100 hover:bg-black/5 transition shrink-0 cursor-pointer"
                  title="ปิดข้อความประกาศนี้ชั่วคราว"
                  aria-label="ปิดประกาศ"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
