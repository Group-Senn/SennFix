import React, { useState } from 'react';

// Corazón de "popular-puma-87" (Priyanshu02020, Uiverse, MIT)
const Heart = () => (
  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="m11.645 20.91-.007-.003-.022-.012a15.247 15.247 0 0 1-.383-.218 25.18 25.18 0 0 1-4.244-3.17C4.688 15.36 2.25 12.174 2.25 8.25 2.25 5.322 4.714 3 7.688 3A5.5 5.5 0 0 1 12 5.052 5.5 5.5 0 0 1 16.313 3c2.973 0 5.437 2.322 5.437 5.25 0 3.925-2.438 7.111-4.739 9.256a25.175 25.175 0 0 1-4.244 3.17 15.247 15.247 0 0 1-.383.219l-.022.012-.007.004-.003.001a.752.752 0 0 1-.704 0l-.003-.001Z" />
  </svg>
);

// Botón "Me gusta": corazón que se pinta de rojo y contador que sube o baja (estilos en index.css: .like-b)
function LikeButton({ liked, count, onClick }) {
  // Cada "me gusta" nuevo (no al quitarlo) lanza una ráfaga de partículas; la clave la reinicia
  const [burst, setBurst] = useState(0);
  // La cuenta sube al dar me gusta y baja al quitarlo; la clave nueva reinicia la animación
  const number = <span key={count} className="count-roll" data-dir={liked ? 'up' : 'down'}>{count}</span>;
  const label = `Me gusta, ${count} ${count === 1 ? 'persona' : 'personas'}`;

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onClick={(e) => { if (!liked) setBurst((b) => b + 1); onClick(e); }}
        aria-pressed={Boolean(liked)}
        aria-label={label}
        className="like-b"
      >
        <span className="like-b__main" aria-hidden="true"><Heart />Me gusta</span>
        <span className="like-b__count" aria-hidden="true">{number}</span>
      </button>
      {burst > 0 && (
        <span key={burst} className="like-burst" aria-hidden="true">
          {[0, 60, 120, 180, 240, 300].map((a) => <span key={a} style={{ '--a': `${a}deg` }} />)}
        </span>
      )}
    </span>
  );
}

export default LikeButton;
