import type { Config } from 'tailwindcss';

export default {
  content: ['./app/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        fond: 'var(--fond)', surface: 'var(--surface)', encre: 'var(--encre)', attenue: 'var(--attenue)', trait: 'var(--trait)',
        accent: 'var(--accent)', 'accent-doux': 'var(--accent-doux)',
        crit: 'var(--crit)', 'crit-doux': 'var(--crit-doux)', alerte: 'var(--alerte)', 'alerte-doux': 'var(--alerte-doux)', ok: 'var(--ok)', 'ok-doux': 'var(--ok-doux)',
      },
      fontFamily: { sans: ['var(--police)'], mono: ['var(--police-mono)'] },
    },
  },
} satisfies Config;
