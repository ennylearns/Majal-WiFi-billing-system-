/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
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
        control: '8px',
        badge: '6px',
      },

      fontFamily: {
        display: ['Manrope', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['Source Code Pro', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
}
