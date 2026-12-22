/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Space Grotesk"', 'sans-serif'],
        sans: ['"DM Sans"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        orbit: {
          bg: '#F8F9FA',
          surface: '#FFFFFF',
          rail: '#E5E8EC',
          cobalt: '#0066CC',
          cobaltHover: '#0052A3',
          ink: '#1F2937',
          inkSoft: '#5B6470',
          line: '#E2E6EA',
          well: '#F1F3F5',
        },
      },
    },
  },
  plugins: [],
};
