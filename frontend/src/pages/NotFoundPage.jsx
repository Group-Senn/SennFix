import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import EmptyState from '../components/EmptyState';
import { usePageTitle } from '../utils/usePageTitle';

// Página para direcciones que no existen (antes la pantalla quedaba vacía)
function NotFoundPage() {
  usePageTitle('Página no encontrada');
  // El servidor responde 200 también aquí (es una sola aplicación): se le pide a Google que no la indexe
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 items-center px-4 py-10">
      <div className="w-full">
        <EmptyState icon="explore_off" title="No encontramos esta página" text="Puede que el enlace esté mal escrito o que la página ya no exista.">
          <div className="flex flex-wrap justify-center gap-2">
            <Link to="/home" className="rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white dark:bg-teal-400 dark:text-slate-900">Ir al inicio</Link>
            <Link to="/services" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-primary dark:border-slate-700 dark:text-teal-400">Ver todos los oficios</Link>
          </div>
        </EmptyState>
      </div>
    </main>
  );
}

export default NotFoundPage;
