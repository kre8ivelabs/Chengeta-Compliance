import type { Config } from 'tailwindcss';

/**
 * CHENGETA Compliance design tokens.
 * Colour values mirror src/styles/tokens.ts so charts (which need raw hex)
 * and Tailwind classes stay in one system.
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#0756A5',
          deep: '#073B70',
          deeper: '#052C55',
          secondary: '#1678C8',
          light: '#EAF3FB',
          50: '#F2F7FD',
          100: '#EAF3FB',
          200: '#CFE2F5',
          300: '#9CC3E8',
          400: '#5C9BD8',
          500: '#1678C8',
          600: '#0756A5',
          700: '#073B70',
          800: '#052C55',
          900: '#031D39',
        },
        workspace: '#F5F8FC',
        ink: {
          DEFAULT: '#172B45',
          secondary: '#64748B',
          /** Body text on the public website: #64748B is 4.47:1 on #F5F8FC, below WCAG AA. */
          subtle: '#5B6B80',
          muted: '#94A3B8',
        },
        line: {
          DEFAULT: '#E3EAF3',
          strong: '#D3DDEA',
        },
        success: { DEFAULT: '#16A36A', text: '#0E7A4E', soft: '#E7F6EF' },
        warning: { DEFAULT: '#E9A23B', text: '#975A0A', soft: '#FDF3E3' },
        danger: { DEFAULT: '#DC5252', text: '#B53A3A', soft: '#FCECEC' },
        neutral: { DEFAULT: '#94A3B8', text: '#556274', soft: '#EFF2F6' },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      borderRadius: {
        card: '10px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(23, 43, 69, 0.04), 0 2px 8px rgba(23, 43, 69, 0.05)',
        raised: '0 4px 16px rgba(23, 43, 69, 0.08), 0 1px 3px rgba(23, 43, 69, 0.06)',
        overlay: '0 12px 40px rgba(7, 27, 52, 0.18)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        'slide-in-left': { from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(0)' } },
        'slide-in-right': { from: { transform: 'translateX(100%)' }, to: { transform: 'translateX(0)' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
      },
      animation: {
        'fade-in': 'fade-in 120ms ease-out',
        'slide-up': 'slide-up 160ms ease-out',
        'slide-in-left': 'slide-in-left 200ms ease-out',
        'slide-in-right': 'slide-in-right 200ms ease-out',
      },
    },
  },
  plugins: [],
} satisfies Config;
