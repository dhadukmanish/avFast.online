/** @type {import('tailwindcss').Config} */
// Colour system modelled on the Microsoft Teams (Fluent) light theme:
// brand purple ramp, neutral (non-blue) greys, 4px controls / 8px surfaces, Segoe UI.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#EFF0FA', 100: '#E8EBFA', 200: '#C5CBFA', 300: '#9299F7', 400: '#878DF6', 500: '#7F85F5', 600: '#5B5FC7', 700: '#4F52B2', 800: '#444791', 900: '#2F2F4A' },
        slate: { 50: '#FAFAFA', 100: '#F5F5F5', 200: '#EBEBEB', 300: '#D1D1D1', 400: '#ADADAD', 500: '#707070', 600: '#616161', 700: '#424242', 800: '#292929', 900: '#242424' },
        line: '#E0E0E0',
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
