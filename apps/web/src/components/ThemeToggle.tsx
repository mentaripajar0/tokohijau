import { IconMoon, IconSun } from '@tabler/icons-react';
import { useEffect, useState } from 'react';

const STORAGE_KEY = 'tokohijau-theme';
const LIGHT_THEME = 'tokohijau';
const DARK_THEME = 'tokohijau-dark';

function detectInitialDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.getAttribute('data-theme') === DARK_THEME;
}

export default function ThemeToggle({
  className = '',
  tooltipPosition = 'bottom',
}: {
  className?: string;
  tooltipPosition?: 'bottom' | 'left';
}) {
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

  const tipLabel = isDark ? 'Tema Terang' : 'Tema Gelap';

  return (
    <span
      className={`tooltip ${tooltipPosition === 'left' ? 'tooltip-left' : 'tooltip-bottom'}`}
      data-tip={tipLabel}
    >
      <button
        type="button"
        onClick={toggle}
        aria-label={isDark ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
        className={`btn btn-ghost btn-sm btn-square ${className}`}
      >
        {isDark ? (
          <IconSun key="sun" size={18} stroke={1.75} className="th-spin-in" aria-hidden="true" />
        ) : (
          <IconMoon key="moon" size={18} stroke={1.75} className="th-spin-in" aria-hidden="true" />
        )}
      </button>
    </span>
  );
}
