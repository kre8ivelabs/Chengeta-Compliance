/**
 * Branded product illustration for the authentication screens: a laptop
 * showing the CHENGETA workspace, with compliance cards around it.
 * Pure SVG, decorative only.
 */
export function ProductIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 520 360" className={className} aria-hidden focusable="false">
      {/* floor shadow */}
      <ellipse cx="260" cy="322" rx="210" ry="14" fill="#E3ECF6" />

      {/* laptop screen */}
      <rect x="92" y="40" width="336" height="216" rx="12" fill="#073B70" />
      <rect x="102" y="50" width="316" height="196" rx="6" fill="#F5F8FC" />
      {/* sidebar */}
      <rect x="102" y="50" width="20" height="196" fill="#073B70" />
      <rect x="122" y="50" width="46" height="196" fill="#0756A5" />
      {[70, 86, 102, 118, 134, 150, 166].map((y, i) => (
        <g key={y}>
          <rect x="107" y={y} width="10" height="7" rx="2" fill={i === 1 ? '#FFFFFF' : '#5C9BD8'} />
          <rect x="128" y={y + 1} width={i === 1 ? 34 : 28} height="5" rx="2.5" fill={i === 1 ? '#FFFFFF' : '#5C9BD8'} opacity={i === 1 ? 1 : 0.7} />
        </g>
      ))}
      {/* header */}
      <rect x="180" y="60" width="74" height="9" rx="3" fill="#073B70" />
      <rect x="352" y="60" width="54" height="9" rx="4.5" fill="#FFFFFF" stroke="#D3DDEA" />
      {/* KPI tiles */}
      {[
        { x: 180, fill: '#0756A5', text: '#FFFFFF' },
        { x: 239, fill: '#FFFFFF', text: '#16A36A' },
        { x: 298, fill: '#FFFFFF', text: '#E9A23B' },
        { x: 357, fill: '#FFFFFF', text: '#DC5252' },
      ].map((t) => (
        <g key={t.x}>
          <rect x={t.x} y="78" width="51" height="28" rx="4" fill={t.fill} stroke="#E3EAF3" />
          <rect x={t.x + 6} y="85" width="8" height="8" rx="2" fill={t.text} opacity={t.fill === '#FFFFFF' ? 0.9 : 0.4} />
          <rect x={t.x + 20} y="86" width="24" height="5" rx="2.5" fill={t.fill === '#FFFFFF' ? '#172B45' : '#FFFFFF'} />
          <rect x={t.x + 20} y="95" width="16" height="3" rx="1.5" fill={t.fill === '#FFFFFF' ? '#94A3B8' : '#9CC3E8'} />
        </g>
      ))}
      {/* readiness bar */}
      <rect x="180" y="113" width="228" height="4" rx="2" fill="#E6EDF5" />
      <rect x="180" y="113" width="168" height="4" rx="2" fill="#0756A5" />
      {/* table panel */}
      <rect x="180" y="124" width="140" height="112" rx="4" fill="#FFFFFF" stroke="#E3EAF3" />
      {[134, 150, 166, 182, 198, 214].map((y, i) => (
        <g key={y}>
          {i === 1 && <rect x="184" y={y - 4} width="132" height="13" rx="2" fill="#0756A5" />}
          <rect x="190" y={y} width="40" height="4" rx="2" fill={i === 1 ? '#FFFFFF' : '#CBD5E1'} />
          <rect x="240" y={y} width="28" height="4" rx="2" fill={i === 1 ? '#9CC3E8' : '#E2E8F0'} />
          <rect x="282" y={y - 1} width="26" height="6" rx="3" fill={i === 1 ? '#FFFFFF' : ['#E7F6EF', '#FDF3E3', '#FCECEC'][i % 3]} />
        </g>
      ))}
      {/* donut panel */}
      <rect x="326" y="124" width="82" height="112" rx="4" fill="#FFFFFF" stroke="#E3EAF3" />
      <circle cx="367" cy="170" r="24" fill="none" stroke="#E6EDF5" strokeWidth="8" />
      <circle cx="367" cy="170" r="24" fill="none" stroke="#16A36A" strokeWidth="8" strokeDasharray="105 151" transform="rotate(-90 367 170)" />
      <circle cx="367" cy="170" r="24" fill="none" stroke="#E9A23B" strokeWidth="8" strokeDasharray="22 151" strokeDashoffset="-107" transform="rotate(-90 367 170)" />
      <circle cx="367" cy="170" r="24" fill="none" stroke="#DC5252" strokeWidth="8" strokeDasharray="12 151" strokeDashoffset="-131" transform="rotate(-90 367 170)" />
      <rect x="340" y="206" width="54" height="4" rx="2" fill="#CBD5E1" />
      <rect x="348" y="216" width="38" height="4" rx="2" fill="#E2E8F0" />

      {/* laptop base */}
      <path d="M60 262h400l-18 22H78z" fill="#0756A5" />
      <rect x="60" y="256" width="400" height="8" rx="3" fill="#1678C8" />
      <rect x="226" y="256" width="68" height="5" rx="2.5" fill="#073B70" />

      {/* floating card: verified document */}
      <g>
        <rect x="18" y="150" width="104" height="76" rx="8" fill="#FFFFFF" stroke="#D3DDEA" />
        <rect x="30" y="162" width="22" height="28" rx="3" fill="#EAF3FB" />
        <path d="M35 172h12M35 178h12M35 184h8" stroke="#0756A5" strokeWidth="2" strokeLinecap="round" />
        <rect x="60" y="164" width="48" height="5" rx="2.5" fill="#172B45" />
        <rect x="60" y="174" width="34" height="4" rx="2" fill="#94A3B8" />
        <rect x="30" y="202" width="58" height="12" rx="6" fill="#E7F6EF" />
        <circle cx="38" cy="208" r="2.5" fill="#16A36A" />
        <rect x="44" y="206" width="38" height="4" rx="2" fill="#16A36A" opacity="0.7" />
      </g>

      {/* floating card: renewal reminder */}
      <g>
        <rect x="406" y="18" width="102" height="64" rx="8" fill="#FFFFFF" stroke="#D3DDEA" />
        <rect x="418" y="30" width="24" height="24" rx="5" fill="#FDF3E3" />
        <rect x="423" y="36" width="14" height="13" rx="2" fill="none" stroke="#E9A23B" strokeWidth="2" />
        <path d="M423 40h14" stroke="#E9A23B" strokeWidth="2" />
        <rect x="450" y="32" width="46" height="5" rx="2.5" fill="#172B45" />
        <rect x="450" y="42" width="30" height="4" rx="2" fill="#94A3B8" />
        <rect x="418" y="64" width="78" height="4" rx="2" fill="#E6EDF5" />
        <rect x="418" y="64" width="52" height="4" rx="2" fill="#E9A23B" />
      </g>

      {/* shield badge */}
      <g transform="translate(446 182)">
        <circle cx="26" cy="26" r="26" fill="#0756A5" />
        <path d="M26 12 15 16.5v8.6c0 6.9 4.6 12.6 11 14.6 6.4-2 11-7.7 11-14.6v-8.6L26 12Z" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="m20.5 26 4 4 7.5-8" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
