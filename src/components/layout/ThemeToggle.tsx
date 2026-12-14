import { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';
import { cn } from '../../lib/utils';

interface ThemeToggleProps {
  label?: string;
  className?: string;
}

export function ThemeToggle({ label, className }: ThemeToggleProps = {}) {
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const stored = localStorage.getItem('ribax-theme');
    if (stored) return stored === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('ribax-theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('ribax-theme', 'light');
    }
  }, [isDark]);

  return (
    <button
      type="button"
      onClick={() => setIsDark((prev) => !prev)}
      className={cn(
        'p-2 rounded-lg border border-border bg-card hover:bg-muted text-foreground transition-colors focus:outline-none focus:ring-2 focus:ring-ring',
        label && 'inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold',
        className
      )}
      aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
      title={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
    >
      {isDark ? <Sun className="w-4 h-4 text-amber-400 shrink-0" /> : <Moon className="w-4 h-4 text-slate-700 shrink-0" />}
      {label && <span>{isDark ? 'Modo claro' : 'Modo oscuro'}</span>}
    </button>
  );
}
