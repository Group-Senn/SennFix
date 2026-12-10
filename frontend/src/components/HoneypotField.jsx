import React from 'react';

// Trampa para robots: un campo que las personas no ven ni pueden alcanzar con el teclado.
// Si llega completado, el servidor finge el registro sin crear nada.
function HoneypotField({ inputRef }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute -left-[9999px] top-0 h-px w-px overflow-hidden">
      <label htmlFor="website-field">Sitio web</label>
      <input ref={inputRef} id="website-field" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
    </div>
  );
}

export default HoneypotField;
