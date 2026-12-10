import { useEffect } from 'react';

const DEFAULT_TITLE = 'SENN Fix - Soluciones a un toque | Santa Cruz, Bolivia';

// Título de la pestaña (y de Google) para cada pantalla: "Plomeros en Santa Cruz | SENN Fix"
export function usePageTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} | SENN Fix` : DEFAULT_TITLE;
  }, [title]);
}
