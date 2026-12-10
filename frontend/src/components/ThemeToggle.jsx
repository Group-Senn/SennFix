import React from 'react';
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
      onClick={() => {
        tapFeedback();
        toggleTheme();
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
