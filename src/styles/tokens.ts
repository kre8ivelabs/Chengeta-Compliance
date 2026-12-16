/**
 * Raw colour values for places that cannot take Tailwind classes (SVG, Recharts).
 * Keep in step with tailwind.config.ts.
 */
export const COLORS = {
  brand: '#0756A5',
  brandDeep: '#073B70',
  brandSecondary: '#1678C8',
  brandLight: '#EAF3FB',
  brand300: '#9CC3E8',
  workspace: '#F5F8FC',
  ink: '#172B45',
  inkSecondary: '#64748B',
  inkMuted: '#94A3B8',
  grid: '#E8EEF5',
  track: '#E6EDF5',
  success: '#16A36A',
  warning: '#E9A23B',
  danger: '#DC5252',
  neutral: '#94A3B8',
} as const;

export const STATUS_COLOR = {
  compliant: COLORS.success,
  expiring: COLORS.warning,
  overdue: COLORS.danger,
  missing: '#8F1D1D',
  pending: COLORS.neutral,
  rejected: '#B4531F',
} as const;

export const TONE_COLOR = {
  brand: COLORS.brand,
  success: COLORS.success,
  warning: COLORS.warning,
  danger: COLORS.danger,
  neutral: COLORS.inkSecondary,
} as const;
