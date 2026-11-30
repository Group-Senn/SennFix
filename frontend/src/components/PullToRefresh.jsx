import React, { useEffect, useRef, useState } from 'react';
import { isNative } from '../utils/native';

const TRIGGER = 70; // px que hay que tirar para actualizar

// "Deslizar hacia abajo para actualizar", solo en la app: en el navegador del celular Chrome ya
// recarga la página con el mismo gesto y los dos chocarían.
function PullToRefresh({ onRefresh }) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const state = useRef({ startY: null, pull: 0, busy: false });
  const callback = useRef(onRefresh);

  useEffect(() => {
    callback.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    if (!isNative) return undefined;
    const s = state.current;
    const onStart = (e) => {
      // Solo si la pantalla está arriba del todo y no hay una ventana abierta encima
      const blocked = s.busy || window.scrollY > 0 || document.querySelector('[aria-modal="true"]');
      s.startY = blocked ? null : e.touches[0].clientY;
    };
    const onMove = (e) => {
      if (s.startY === null) return;
      const distance = e.touches[0].clientY - s.startY;
      s.pull = distance > 0 ? Math.min(distance * 0.5, TRIGGER + 30) : 0;
      setPull(s.pull);
    };
    const onEnd = () => {
      if (s.startY === null) return;
      s.startY = null;
      if (s.pull < TRIGGER) {
        s.pull = 0;
        setPull(0);
        return;
      }
      s.busy = true;
      setRefreshing(true);
      setPull(TRIGGER);
      Promise.resolve(callback.current?.()).finally(() => {
        s.busy = false;
        s.pull = 0;
        setRefreshing(false);
        setPull(0);
      });
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
    };
  }, []);

  if (!isNative) return null;
  const ready = pull >= TRIGGER;
  return (
    <>
      {(pull > 0 || refreshing) && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed left-1/2 top-0 z-[1200] flex size-10 items-center justify-center rounded-full bg-white shadow-lg ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700"
          style={{ transform: `translate(-50%, ${pull - 20}px)`, transition: refreshing || pull === 0 ? 'transform 0.2s ease-out' : 'none' }}
        >
          <span
            className={`material-symbols-outlined text-2xl text-primary dark:text-teal-400 ${refreshing ? 'animate-spin' : ''}`}
            style={refreshing ? undefined : { transform: `rotate(${pull * 4}deg)`, opacity: ready ? 1 : 0.6 }}
          >
            refresh
          </span>
        </div>
      )}
      <span className="sr-only" role="status">{refreshing ? 'Actualizando…' : ''}</span>
    </>
  );
}

export default PullToRefresh;
