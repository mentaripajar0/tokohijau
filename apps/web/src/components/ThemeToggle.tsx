import { useEffect, useState } from 'react';

const STORAGE_KEY = 'tokohijau-theme';
const LIGHT_THEME = 'tokohijau';
const DARK_THEME = 'tokohijau-dark';

function detectInitialDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.getAttribute('data-theme') === DARK_THEME;
}

export default function ThemeToggle({ className = '' }: { className?: string }) {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    setIsDark(detectInitialDark());

    const onThemeSync = () => setIsDark(detectInitialDark());
    window.addEventListener('tokohijau-theme-change', onThemeSync);
    window.addEventListener('storage', onThemeSync);
    return () => {
      window.removeEventListener('tokohijau-theme-change', onThemeSync);
      window.removeEventListener('storage', onThemeSync);
    };
  }, []);

  const toggle = () => {
    const nextDark = !isDark;
    const nextTheme = nextDark ? DARK_THEME : LIGHT_THEME;
    document.documentElement.setAttribute('data-theme', nextTheme);
    try {
      localStorage.setItem(STORAGE_KEY, nextTheme);
    } catch {
      // ignore private mode storage errors
    }
    setIsDark(nextDark);
    window.dispatchEvent(new CustomEvent('tokohijau-theme-change', { detail: nextTheme }));
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isDark ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
      title={isDark ? 'Tema Terang' : 'Tema Gelap'}
      className={`btn btn-ghost btn-sm btn-square ${className}`}
    >
      {isDark ? (
        <svg
          key="sun"
          className="th-spin-in size-[18px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      ) : (
        <svg
          key="moon"
          className="th-spin-in size-[18px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      )}
    </button>
  );
}
