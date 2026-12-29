/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      colors: {
        vault: {
          bg: '#090a0f',
          surface: '#10121a',
          elevated: '#161923',
          border: '#232736',
          accent: '#6366f1',
          violet: '#8b5cf6',
        },
      },
    },
  },
  plugins: [],
};
