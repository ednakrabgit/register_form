import { Phone } from 'lucide-react';

/**
 * Official Viriyah Insurance 1557 Hotline Badge (CI Manual pp. 13-14):
 * - Stacked layout (never single-line horizontal per CI p.14)
 * - White clearspace container on dark or light backgrounds
 * - Viriyah Blue (#0033A2) label + pill, Gold (#FCAF17) 1557 digits
 */
export function ViriyahHotlineBadge({ size = 'md', className = '' }) {
  const isCompact = size === 'sm';
  return (
    <a
      href="tel:1557"
      title="ศูนย์ลูกค้าสัมพันธ์ วิริยะประกันภัย โทร. 1557"
      className={`inline-flex flex-col items-center bg-white border border-[#EAEDF2] rounded-md select-none shrink-0 transition-colors hover:border-[#0033A2]/40 ${
        isCompact ? 'px-2.5 py-1' : 'px-3 py-1.5'
      } ${className}`}
    >
      <span
        className={`font-heading font-bold text-[#0033A2] leading-none tracking-tight mb-1 ${
          isCompact ? 'text-[10px]' : 'text-[11px]'
        }`}
      >
        วิริยะประกันภัย
      </span>
      <span
        className={`inline-flex items-center gap-1 bg-[#0033A2] rounded font-heading font-bold leading-none ${
          isCompact ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-sm'
        }`}
      >
        <Phone className={isCompact ? 'w-2.5 h-2.5 text-white fill-white/20' : 'w-3 h-3 text-white fill-white/20'} />
        <span className="text-[#FCAF17] tracking-wide">1557</span>
      </span>
    </a>
  );
}

/**
 * Official Viriyah Corporate Slogan (CI Manual pp. 11-12):
 * - Always single line (`whitespace-nowrap`), never split across 2 lines
 * - Official colors only: #0033A2 on light surface, #FFFFFF on #0033A2 surface
 */
export function ViriyahSlogan({ variant = 'blue', className = '' }) {
  const colorClass = variant === 'white' ? 'text-white' : 'text-[#0033A2]';
  return (
    <span
      className={`inline-block whitespace-nowrap font-heading font-semibold tracking-wide ${colorClass} ${className}`}
    >
      “ความเป็นธรรม คือ นโยบาย”
    </span>
  );
}
