/** @type {import('tailwindcss').Config} */
// Colour system modelled on the Microsoft Teams (Fluent) light theme:
// brand purple ramp, neutral (non-blue) greys, 4px controls / 8px surfaces, Segoe UI.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#EFF0FA', 100: '#E8EBFA', 200: '#C5CBFA', 300: '#9299F7', 400: '#878DF6', 500: '#7F85F5', 600: '#5B5FC7', 700: '#4F52B2', 800: '#444791', 900: '#2F2F4A' },
        slate: { 50: '#FAFAFA', 100: '#F3F3F3', 200: '#E3E3E3', 300: '#C8C8C8', 400: '#8F8F8F', 500: '#5E5E5E', 600: '#4A4A4A', 700: '#333333', 800: '#1F1F1F', 900: '#141414' },
        line: '#D0D0D0',
        canvas: '#F5F5F5',
      },
      fontFamily: { sans: ['"Segoe UI Variable Text"', '"Segoe UI"', '"Noto Sans Gujarati"', 'system-ui', '-apple-system', 'Roboto', '"Helvetica Neue"', 'sans-serif'] },
      boxShadow: {
        fluent: '0 0 2px rgba(0,0,0,.12), 0 2px 4px rgba(0,0,0,.14)',
        fluent8: '0 0 2px rgba(0,0,0,.12), 0 4px 8px rgba(0,0,0,.14)',
        fluent28: '0 0 8px rgba(0,0,0,.12), 0 14px 28px rgba(0,0,0,.14)',
      },
    },
  },
  plugins: [],
};
