import React, { useEffect, useState } from 'react';

// Pantalla "sin internet": aparece cuando el teléfono pierde la conexión y se va sola al volver
function OfflineScreen() {
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [stillOffline, setStillOffline] = useState(false);

  useEffect(() => {
    const goOffline = () => setOffline(true);
    // Al volver la conexión se recarga la pantalla actual para traer datos frescos
    const goOnline = () => {
      setOffline(false);
      setStillOffline(false);
    };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!offline) return null;

  const retry = () => {
    if (navigator.onLine) window.location.reload();
    else setStillOffline(true);
  };

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="offline-title" aria-describedby="offline-text" className="fixed inset-0 z-[3500] flex flex-col items-center justify-center bg-background-light px-8 text-center dark:bg-background-dark">
      <span className="flex size-20 items-center justify-center rounded-full bg-primary/10 dark:bg-teal-400/10">
        <span className="material-symbols-outlined text-5xl text-primary dark:text-teal-400" aria-hidden="true">wifi_off</span>
      </span>
      <h1 id="offline-title" className="mt-6 font-display text-2xl font-extrabold text-primary dark:text-white">Sin conexión a internet</h1>
      <p id="offline-text" className="mt-2 max-w-xs text-muted dark:text-slate-400">
        Revisa tus datos móviles o el Wi-Fi. Esta pantalla se cierra sola cuando vuelvas a tener conexión.
      </p>
      <button
        type="button"
        onClick={retry}
        className="mt-6 cursor-pointer rounded-xl border-none bg-primary px-6 py-3 font-bold text-white dark:bg-teal-400 dark:text-slate-900"
      >
        Reintentar
      </button>
      <p role="status" className="mt-3 min-h-5 text-sm font-semibold text-red-700 dark:text-red-400">
        {stillOffline ? 'Todavía no hay conexión.' : ''}
      </p>
    </div>
  );
}

export default OfflineScreen;
