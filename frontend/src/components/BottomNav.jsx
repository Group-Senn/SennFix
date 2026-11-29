import React from 'react';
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

  if (user && user.user_type === 'admin') {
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
                aria-label={badge > 0 ? `${tab.text}, ${badge} sin leer` : tab.text}
                className="group flex h-full flex-col items-center justify-center gap-1"
              >
                {({ isActive }) => (
                  <>
                    <span className="relative transition-transform duration-150 group-active:scale-90">
                      <span
                        className={`material-symbols-rounded block text-[28px] transition-colors ${isActive ? 'text-white animate-nav-pop' : 'text-white/55'}`}
                        aria-hidden="true"
                        style={{ fontVariationSettings: `'FILL' ${isActive ? 1 : 0}, 'wght' ${isActive ? 600 : 400}` }}
                      >
                        {tab.icon}
                      </span>
                      {badge > 0 && (
                        <span className="absolute -right-2.5 -top-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-xs font-bold leading-[18px] text-center ring-2 ring-[#022724] dark:ring-[#071311]">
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
