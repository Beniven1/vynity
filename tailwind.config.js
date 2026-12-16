/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        apple: {
          bg: '#0a0b0e',
          glass: 'rgba(255, 255, 255, 0.05)',
          'glass-hover': 'rgba(255, 255, 255, 0.1)',
          'glass-active': 'rgba(255, 255, 255, 0.15)',
          border: 'rgba(255, 255, 255, 0.1)',
          'border-light': 'rgba(255, 255, 255, 0.16)',
          pink: '#fa2d48',
          purple: '#b83bfa',
          cyan: '#00d2ff',
          subtext: '#9898a0',
          muted: '#686872',
        }
      },
      borderRadius: {
        '2xl': '1rem',
        '3xl': '1.5rem',
        '4xl': '2rem',
      },
      animation: {
        'breathe-slow': 'breathe 14s ease-in-out infinite alternate',
        'breathe-reverse': 'breatheReverse 18s ease-in-out infinite alternate',
        'glow-pulse': 'glowPulse 3s ease-in-out infinite alternate',
        'float': 'float 6s ease-in-out infinite',
      },
      keyframes: {
        breathe: {
          '0%': { transform: 'scale(1) translate(0%, 0%) rotate(0deg)', opacity: '0.45' },
          '50%': { transform: 'scale(1.25) translate(4%, 5%) rotate(8deg)', opacity: '0.7' },
          '100%': { transform: 'scale(0.95) translate(-3%, -2%) rotate(-5deg)', opacity: '0.45' },
        },
        breatheReverse: {
          '0%': { transform: 'scale(1.1) translate(0%, 0%) rotate(0deg)', opacity: '0.4' },
          '50%': { transform: 'scale(0.85) translate(-6%, -4%) rotate(-12deg)', opacity: '0.65' },
          '100%': { transform: 'scale(1.2) translate(5%, 3%) rotate(6deg)', opacity: '0.4' },
        },
        glowPulse: {
          '0%': { filter: 'drop-shadow(0 0 10px rgba(250, 45, 72, 0.3))' },
          '100%': { filter: 'drop-shadow(0 0 24px rgba(250, 45, 72, 0.65))' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-6px)' },
        }
      }
    },
  },
  plugins: [],
}
