import React from 'react';
import { flushSync } from 'react-dom';
import { useTheme } from '../context/ThemeContext';
import { tapFeedback } from '../utils/native';

// Interruptor de modo oscuro con paisaje: día con sol y nubes, noche con luna y estrellas (estilos en index.css)
function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Modo oscuro"
      title={dark ? 'Activar modo claro' : 'Activar modo oscuro'}
      onClick={(e) => {
        tapFeedback();
        // El tema nuevo se revela en un círculo que crece desde el interruptor (estilos: .theme-transition en index.css)
        if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return toggleTheme();
        const r = e.currentTarget.getBoundingClientRect();
        const root = document.documentElement;
        root.style.setProperty('--theme-x', `${r.left + r.width / 2}px`);
        root.style.setProperty('--theme-y', `${r.top + r.height / 2}px`);
        root.classList.add('theme-transition');
        document.startViewTransition(() => flushSync(toggleTheme)).finished.finally(() => root.classList.remove('theme-transition'));
      }}
      className="theme-switch"
    >
      <span className="theme-switch__stars" aria-hidden="true" />
      <span className="theme-switch__cloud theme-switch__cloud--a" aria-hidden="true" />
      <span className="theme-switch__cloud theme-switch__cloud--b" aria-hidden="true" />
      <span className="theme-switch__knob" aria-hidden="true" />
    </button>
  );
}

export default ThemeToggle;
