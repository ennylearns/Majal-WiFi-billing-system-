/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: '#175CD3',

        'surface-canvas': '#F8FAFC',
        'surface-card': '#FFFFFF',
        'surface-dim': '#F1F5F9',

        'border-subtle': '#E2E8F0',
        'border-strong': '#CBD5E1',

        'text-primary': '#0F172A',
        'text-secondary': '#475569',
        'text-muted': '#64748B',
        'text-placeholder': '#94A3B8',

        'primary-hover': '#154FB3',
        'primary-active': '#0E3F96',
        'primary-light': '#EFF6FF',

        'status-success': '#16A34A',
        'status-success-bg': '#F0FDF4',
        'status-success-border': '#BBF7D0',

        'status-danger': '#DC2626',
        'status-danger-bg': '#FEF2F2',
        'status-danger-border': '#FECACA',

        'status-warning': '#D97706',
        'status-warning-bg': '#FFFBEB',
        'status-warning-border': '#FDE68A',

        'admin-canvas': 'rgb(var(--admin-canvas) / <alpha-value>)',
        'admin-surface': 'rgb(var(--admin-surface) / <alpha-value>)',
        'admin-control': 'rgb(var(--admin-control) / <alpha-value>)',
        'admin-border': 'rgb(var(--admin-border) / <alpha-value>)',
        'admin-border-strong': 'rgb(var(--admin-border-strong) / <alpha-value>)',
        'admin-text': 'rgb(var(--admin-text) / <alpha-value>)',
        'admin-text-secondary': 'rgb(var(--admin-text-secondary) / <alpha-value>)',
        'admin-text-muted': 'rgb(var(--admin-text-muted) / <alpha-value>)',
        'admin-accent': 'rgb(var(--admin-accent) / <alpha-value>)',
        'admin-accent-bg': 'rgb(var(--admin-accent-bg) / <alpha-value>)',
        'admin-accent-on': 'rgb(var(--admin-accent-on) / <alpha-value>)',
        'admin-warning': 'rgb(var(--admin-warning) / <alpha-value>)',
        'admin-warning-bg': 'rgb(var(--admin-warning-bg) / <alpha-value>)',
        'admin-danger': 'rgb(var(--admin-danger) / <alpha-value>)',
        'admin-danger-bg': 'rgb(var(--admin-danger-bg) / <alpha-value>)',
      },

      borderRadius: {
        card: '12px',
        control: '8px',
        badge: '6px',
      },

      fontFamily: {
        display: ['Manrope', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['Source Code Pro', 'ui-monospace', 'monospace'],
      },

      boxShadow: {
        card: '0 1px 3px 0 rgb(0 0 0 / 0.08), 0 1px 2px -1px rgb(0 0 0 / 0.06)',
        'card-hover': '0 4px 12px 0 rgb(0 0 0 / 0.10), 0 2px 6px -1px rgb(0 0 0 / 0.07)',
      },

      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
}
