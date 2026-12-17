import React from 'react';

// Estado vacío con ilustración: un círculo suave con el ícono del tema y detalles de la marca
// (amarillo casco y menta). "children" lleva las acciones o lo que haga falta debajo del texto.
function EmptyState({ icon, title, text, children }) {
  return (
    <div className="empty-in flex flex-col items-center px-6 py-10 text-center">
      <div className="empty-in__art relative mb-5 size-32" aria-hidden="true">
        <div className="absolute inset-0 rounded-full bg-gradient-to-br from-primary/10 to-teal-400/20 dark:from-teal-400/10 dark:to-primary/40" />
        <div className="absolute inset-4 rounded-full bg-white shadow-sm dark:bg-slate-800" />
        <span
          className="material-symbols-outlined absolute inset-0 flex items-center justify-center text-[3.25rem] text-primary dark:text-teal-400"
          style={{ fontVariationSettings: "'FILL' 1, 'wght' 400" }}
        >
          {icon}
        </span>
        <span className="absolute right-2 top-3 size-3 rounded-full bg-casco" />
        <span className="absolute bottom-4 left-1 size-2 rounded-full bg-teal-400" />
        <span className="absolute -right-1 bottom-8 size-1.5 rounded-full bg-primary/40 dark:bg-teal-400/60" />
      </div>
      <p className="font-display text-lg font-extrabold text-ink dark:text-slate-100">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-muted dark:text-slate-400">{text}</p>}
      {children && <div className="mt-5 w-full">{children}</div>}
    </div>
  );
}

export default EmptyState;
