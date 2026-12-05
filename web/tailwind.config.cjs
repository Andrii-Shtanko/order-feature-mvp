/** Tailwind theme — tokens from DESIGN.md (ux-epic-order-lifecycle-mvp). */
import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        'surface-base': '#FFFFFF',
        'surface-raised': '#F8FAFC',
        'border-default': '#E2E8F0',
        'text-primary': '#0F172A',
        'text-secondary': '#475569',
        accent: '#16A34A',
        'accent-hover': '#15803D',
        'status-pending': '#D97706',
        'status-paid': '#16A34A',
        'status-processing': '#2563EB',
        'status-completed': '#475569',
        'status-expired': '#DC2626',
        'status-refunded': '#7C3AED',
      },
      fontFamily: {
        sans: [
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      maxWidth: {
        page: '960px',
      },
      borderRadius: {
        sm: '4px',
        md: '8px',
      },
    },
  },
  plugins: [],
} satisfies Config;
