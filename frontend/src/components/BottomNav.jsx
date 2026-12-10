import React, { useEffect, useState } from 'react';
import { tapFeedback } from '../utils/native';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';

// Barra de pestañas al estilo WhatsApp/TikTok: sólida de borde a borde, y la pestaña activa
// se distingue solo porque su ícono se rellena y se ilumina. Esquinas e íconos redondeados para que no se vea plana
const CLIENT_TABS = [
  { to: '/home', icon: 'home', text: 'Inicio' },
  { to: '/explore', icon: 'explore', text: 'Explorar' },
  { to: '/map', icon: 'location_on', text: 'Cerca' },
  { to: '/chats', icon: 'forum', text: 'Chats' },
  { to: '/my-profile', icon: 'person', text: 'Perfil' },
];
// El profesional no busca a otros en el mapa: en su lugar tiene su panel
const PRO_TABS = CLIENT_TABS.map(t => (t.to === '/map' ? { to: '/panel', icon: 'insights', text: 'Mi panel' } : t));

function BottomNav() {
  const { user } = useAuth();
  const { notifications } = useNotifications();
  // Mientras se escribe, la barra se oculta: si no, sube con el teclado y tapa el campo
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const isTextField = (el) => el?.matches?.('textarea, select, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]):not([type="button"]):not([type="submit"])');
    const onFocusIn = (e) => setTyping(isTextField(e.target));
    const onFocusOut = () => setTimeout(() => setTyping(isTextField(document.activeElement)), 0);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  if ((user && user.user_type === 'admin') || typing) {
    return null;
  }

  const TABS = user?.user_type === 'professional' ? PRO_TABS : CLIENT_TABS;
  const unreadChats = notifications.filter(n => !n.is_read && n.type === 'new_message').length;

  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-[1100] md:hidden rounded-t-[28px] bg-[#022724] dark:bg-[#071311] ring-1 ring-white/10 shadow-[0_-8px_24px_rgba(2,39,36,0.25)] dark:shadow-[0_-8px_24px_rgba(0,0,0,0.6)] pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="grid h-[68px] grid-cols-5 px-2">
        {TABS.map((tab) => {
          const badge = tab.to === '/chats' ? unreadChats : 0;
          return (
            <li key={tab.to} className="list-none">
              <NavLink
                to={tab.to}
                viewTransition
                aria-label={badge > 0 ? `${tab.text}, ${badge} sin leer` : tab.text}
                onClick={tapFeedback}
                className="group flex h-full flex-col items-center justify-center gap-1"
              >
                {({ isActive }) => (
                  <>
                    {/* Activa: el ícono se asienta sobre una sombra de verde más oscuro que la barra */}
                    <span className={`relative flex h-8 w-14 items-center justify-center rounded-full transition-[background-color,transform] duration-200 group-active:scale-90 ${isActive ? 'bg-black/35 shadow-[inset_0_2px_6px_rgba(0,0,0,0.45)]' : 'bg-transparent'}`}>
                      <span
                        className={`material-symbols-rounded block text-[28px] transition-colors ${isActive ? 'text-white animate-nav-pop' : 'text-white/55'}`}
                        aria-hidden="true"
                        style={{ fontVariationSettings: `'FILL' ${isActive ? 1 : 0}, 'wght' ${isActive ? 600 : 400}` }}
                      >
                        {tab.icon}
                      </span>
                      {badge > 0 && (
                        <span className="absolute right-1.5 -top-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-xs font-bold leading-[18px] text-center ring-2 ring-[#022724] dark:ring-[#071311]">
                          {badge > 9 ? '9+' : badge}
                        </span>
                      )}
                    </span>
                    {/* El nombre lo lee el aria-label del enlace; aquí es solo visual */}
                    <span aria-hidden="true" className={`text-xs leading-none transition-colors ${isActive ? 'font-bold text-white' : 'font-medium text-white/55'}`}>
                      {tab.text}
                    </span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export default BottomNav;
