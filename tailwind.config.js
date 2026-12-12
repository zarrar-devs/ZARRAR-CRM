const c = (v) => `rgb(var(--${v}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Manrope Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      colors: {
        bg: c('bg'),
        surface: c('surface'),
        sunken: c('sunken'),
        line: c('line'),
        ink: c('ink'),
        muted: c('muted'),
        accent: c('accent'),
        good: c('good'),
        warn: c('warn'),
        bad: c('bad'),
        side: c('side'),
      },
      // Compact type scale: components stay readable at 100% zoom while showing more information per screen.
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
        xs: ['0.75rem', { lineHeight: '1.0625rem' }],
        sm: ['0.8125rem', { lineHeight: '1.25rem' }],
        base: ['0.875rem', { lineHeight: '1.375rem' }],
        lg: ['1rem', { lineHeight: '1.5rem' }],
        xl: ['1.125rem', { lineHeight: '1.625rem' }],
        '2xl': ['1.3125rem', { lineHeight: '1.75rem' }],
        '3xl': ['1.5rem', { lineHeight: '1.875rem' }],
        '4xl': ['1.75rem', { lineHeight: '2.125rem' }],
      },
      boxShadow: { card: '0 1px 2px rgb(15 23 42 / 0.05)', pop: '0 12px 32px rgb(15 23 42 / 0.16), 0 2px 6px rgb(15 23 42 / 0.08)' },
    },
  },
  plugins: [],
};
