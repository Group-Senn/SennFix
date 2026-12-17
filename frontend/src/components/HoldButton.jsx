import React, { useRef, useState } from 'react';

const HOLD_MS = 1200;

// Mantener presionado para confirmar: evita borrar algo por un toque accidental.
// Con mouse, dedo o teclado (Enter/Espacio) hay que sostenerlo HOLD_MS; si se suelta antes, no pasa nada.
// Un lector de pantalla activa con un clic sin puntero (detail 0): ahí se confirma directo,
// porque el botón ya está dentro de una ventana de confirmación.
function HoldButton({ onConfirm, children, className = '', ...rest }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(null);
  const byKeyboard = useRef(false);

  const start = () => {
    if (timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      navigator.vibrate?.(30);
      onConfirm();
    }, HOLD_MS);
  };
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const isHoldKey = (e) => e.key === 'Enter' || e.key === ' ';

  return (
    <button
      type="button"
      {...rest}
      className={`hold-btn ${holding ? 'is-holding' : ''} ${className}`}
      style={{ '--hold-ms': `${HOLD_MS}ms` }}
      onPointerDown={(e) => { if (e.button === 0) start(); }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (isHoldKey(e)) { e.preventDefault(); byKeyboard.current = true; if (!e.repeat) start(); } }}
      onKeyUp={(e) => { if (isHoldKey(e)) { e.preventDefault(); cancel(); } }}
      onClick={(e) => {
        if (e.detail === 0 && !byKeyboard.current) onConfirm();
        byKeyboard.current = false;
      }}
    >
      <span className="hold-fill" aria-hidden="true" />
      <span className="relative">{holding ? 'Sigue presionando…' : children}</span>
    </button>
  );
}

export default HoldButton;
