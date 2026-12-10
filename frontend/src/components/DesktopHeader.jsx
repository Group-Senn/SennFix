import React, { useState, useEffect, useRef } from 'react';
import { NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/feedbackContext';
import ThemeToggle from './ThemeToggle';
import NotificationBell from './NotificationBell';
import { useNotifications } from '../context/NotificationContext';
import SearchBar from './SearchBar';
import logoNav from '../assets/logoNav.svg';
import logoNavDark from '../assets/logoNavDark.svg';
import letra from '../assets/letra.svg';
import letraDark from '../assets/letraDark.svg';
import { getAbsoluteImageUrl, handleImageError } from '../utils/imageHelper';

function DesktopHeader() {
  const { user, isAuthenticated, logout } = useAuth();
  const { showToast } = useFeedback();
  const { notifications } = useNotifications();
  const unreadChats = notifications.filter(n => !n.is_read && n.type === 'new_message').length;
  const navigate = useNavigate();
  const location = useLocation();
  const showSearch = !['/home', '/search'].includes(location.pathname);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [locationName, setLocationName] = useState(() => localStorage.getItem('locationName') || 'Buscando ubicación...');
  const menuRef = useRef(null);

  const handleLogout = () => {
    setIsMenuOpen(false);
    logout();
    navigate('/');
  };

  const handleContactSupport = async () => {
    setIsMenuOpen(false);
    const token = localStorage.getItem('token');
    if (!token) {
      navigate('/login');
      return;
    }
    try {
      const response = await fetch(window.API_URL + '/api/chats/support', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        }
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'No se pudo iniciar el chat de soporte.');
      navigate(`/chats/${data.conversationId}`);
    } catch (err) {
      showToast(`No pudimos abrir el chat de soporte. ${err.message}`);
    }
  };

  useEffect(() => {
    function handleClickOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setIsMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;

    const cached = localStorage.getItem('locationName');
    if (cached) {
      setLocationName(cached);
      return;
    }

    // Este encabezado también se monta en celular (oculto): nunca pide permiso, solo usa la ubicación si ya está autorizada
    const locate = () => navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        try {
          const geoResponse = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&accept-language=es`);
          const geoData = await geoResponse.json();
          const city = geoData.address.city || geoData.address.town || geoData.address.state;
          const country = geoData.address.country;
          const name = `${city}, ${country}`;
          setLocationName(name);
          localStorage.setItem('locationName', name);
        } catch (error) {
          console.error("Error in reverse geocoding header:", error);
          setLocationName('Ubicación no disponible');
        }
      },
      (error) => {
        console.error("Error getting location in header:", error);
        setLocationName('Ubicación no permitida');
      },
      { enableHighAccuracy: false, timeout: 7000, maximumAge: 300000 }
    );
    navigator.permissions?.query({ name: 'geolocation' })
      .then(status => { if (status.state === 'granted') locate(); })
      .catch(() => {});
  }, [isAuthenticated]);

  const navItems = [
    { to: '/home', text: 'Inicio', icon: 'home' },
    { to: '/explore', text: 'Explorar', icon: 'explore' },
    user?.user_type === 'professional'
      ? { to: '/panel', text: 'Panel', icon: 'insights' }
      : { to: '/map', text: 'Mapa', icon: 'location_on' },
    { to: '/chats', text: 'Chats', icon: 'forum', badge: unreadChats },
    { to: '/my-profile', text: 'Perfil', icon: 'person' },
  ];
  const activeIndex = navItems.findIndex(i => location.pathname === i.to || location.pathname.startsWith(`${i.to}/`));

  return (
    <header className="sticky top-0 left-0 right-0 z-[2000] h-16 w-full bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-sm hidden md:flex items-center justify-between px-8">
      {/* Brand Identity / Logo */}
      <Link to="/" className="flex shrink-0 items-center gap-2.5 group">
        {/* Logo image responsive to dark mode */}
        <img 
          src={logoNav} 
          alt="Logo de SENN Fix" 
          className="h-9 w-auto object-contain transition-transform dark:hidden" 
        />
        <img 
          src={logoNavDark} 
          alt="Logo de SENN Fix" 
          className="h-9 w-auto object-contain transition-transform hidden dark:block" 
        />
        
        {/* Brand Text image responsive to dark mode */}
        <img 
          src={letra} 
          alt="SENN Fix" 
          className="h-6 w-auto object-contain dark:hidden" 
        />
        <img 
          src={letraDark} 
          alt="SENN Fix" 
          className="h-6 w-auto object-contain hidden dark:block" 
        />
      </Link>

      {/* Centered Navigation Links */}
      {/* Dock: todas las pestañas miden lo mismo, así el indicador amarillo solo se desliza (sin medir nada) */}
      <nav aria-label="Navegación principal" className="relative flex shrink-0 rounded-full bg-primary p-1 ring-1 ring-white/10 shadow-[0_6px_18px_rgba(4,63,59,0.25)]">
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-1 left-1 w-12 xl:w-24 2xl:w-[6.5rem] rounded-full bg-casco transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${activeIndex >= 0 ? 'opacity-100' : 'opacity-0'}`}
          style={{ transform: `translateX(${Math.max(activeIndex, 0) * 100}%)` }}
        />
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            viewTransition
            title={item.text}
            aria-label={item.badge > 0 ? `${item.text}, ${item.badge} sin leer` : item.text}
            className={({ isActive }) =>
              `relative flex h-10 w-12 xl:w-24 2xl:w-[6.5rem] items-center justify-center gap-1.5 rounded-full text-sm transition-[color,transform] duration-150 active:scale-95 ${
                isActive ? 'font-extrabold text-primary' : 'font-semibold text-white/80 hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={`material-symbols-outlined text-[22px] ${isActive ? 'animate-nav-pop' : ''}`}
                  aria-hidden="true"
                  style={{ fontVariationSettings: `'FILL' ${isActive ? 1 : 0}, 'wght' ${isActive ? 600 : 400}` }}
                >
                  {item.icon}
                </span>
                <span className="hidden xl:inline">{item.text}</span>
                {item.badge > 0 && (
                  <span className="absolute right-1 top-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-xs font-bold leading-[18px] text-center ring-2 ring-primary">
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Right Controls */}
      <div className="flex items-center gap-4">
        {showSearch && (
          <div className="hidden lg:block w-48 xl:w-44 2xl:w-60">
            <SearchBar compact />
          </div>
        )}
        {isAuthenticated ? (
          <>
            {/* Location Display */}
            <div className="hidden 2xl:flex items-center gap-1 text-xs text-muted dark:text-slate-400 font-semibold max-w-[150px] mr-1">
              <span className="material-symbols-outlined !text-[14px] shrink-0 text-primary dark:text-teal-400">location_on</span>
              <span className="truncate" title={locationName}>{locationName}</span>
            </div>

            <NotificationBell />
          </>
        ) : null}
        
        <ThemeToggle />

        {/* Menu Dropdown next to ThemeSwitcher */}
        <div className="relative z-50" ref={menuRef}>
          <button
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            className="p-1.5 rounded-full hover:bg-primary/5 dark:hover:bg-slate-800 text-primary dark:text-slate-200 transition-colors flex items-center justify-center border-none bg-transparent cursor-pointer"
            title="Menú de opciones"
          >
            <span className="material-symbols-outlined text-[22px]">menu</span>
          </button>

          {isMenuOpen && (
            <div className="absolute right-0 mt-3 w-56 bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-outline-variant/10 dark:border-slate-700 overflow-hidden z-[60] flex flex-col py-1 animate-scale-up">
              <Link
                to="/legal/terms-and-conditions"
                onClick={() => setIsMenuOpen(false)}
                className="px-4 py-2.5 text-xs font-bold text-primary/80 dark:text-slate-350 hover:bg-primary/5 dark:hover:bg-slate-750 flex items-center gap-2.5 transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">gavel</span>
                Términos y Condiciones
              </Link>
              <Link
                to="/legal/privacy-policy"
                onClick={() => setIsMenuOpen(false)}
                className="px-4 py-2.5 text-xs font-bold text-primary/80 dark:text-slate-350 hover:bg-primary/5 dark:hover:bg-slate-750 flex items-center gap-2.5 transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">policy</span>
                Políticas de Privacidad
              </Link>
              <Link
                to="/legal/no-labor-relationship"
                onClick={() => setIsMenuOpen(false)}
                className="px-4 py-2.5 text-xs font-bold text-primary/80 dark:text-slate-350 hover:bg-primary/5 dark:hover:bg-slate-750 flex items-center gap-2.5 transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">verified_user</span>
                Deslinde Laboral
              </Link>
              
              {isAuthenticated && (
                <button
                  onClick={handleContactSupport}
                  className="w-full text-left px-4 py-2.5 text-xs font-bold text-primary/80 dark:text-slate-350 hover:bg-primary/5 dark:hover:bg-slate-750 flex items-center gap-2.5 transition-colors border-none bg-transparent cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">help</span>
                  Soporte técnico
                </button>
              )}
              
              {user && user.user_type === 'admin' && (
                <Link
                  to="/admin/dashboard"
                  onClick={() => setIsMenuOpen(false)}
                  className="px-4 py-2.5 text-xs font-bold text-teal-600 dark:text-teal-400 hover:bg-teal-500/5 flex items-center gap-2.5 transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">admin_panel_settings</span>
                  Consola de administración
                </Link>
              )}
              
              <hr className="border-outline-variant/10 dark:border-slate-700 my-1" />
              
              {isAuthenticated ? (
                <button
                  onClick={handleLogout}
                  className="w-full text-left px-4 py-2.5 text-xs font-bold text-red-600 hover:bg-red-500/5 flex items-center gap-2.5 transition-colors border-none bg-transparent cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">logout</span>
                  Cerrar sesión
                </button>
              ) : (
                <Link
                  to="/login"
                  onClick={() => setIsMenuOpen(false)}
                  className="px-4 py-2.5 text-xs font-bold text-primary dark:text-teal-400 hover:bg-primary/5 dark:hover:bg-slate-750 flex items-center gap-2.5 transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">login</span>
                  Iniciar sesión
                </Link>
              )}
            </div>
          )}
        </div>

        <div className="h-4 w-px bg-primary/10 dark:bg-slate-700" />

        {isAuthenticated ? (
          /* User Profile Card - links directly to my-profile */
          <Link
            to="/my-profile"
            className="flex items-center gap-2.5 text-left group p-1 rounded-xl hover:bg-primary/5 dark:hover:bg-slate-800 transition-colors"
          >
            {user?.imageUrl ? (
              <img
                src={getAbsoluteImageUrl(user.imageUrl)}
                onError={handleImageError}
                alt={user.name}
                className="w-9 h-9 rounded-full border border-primary/10 object-cover shrink-0 transition-transform"
              />
            ) : (
              <span className="material-symbols-outlined text-[36px] text-muted dark:text-slate-400 shrink-0">
                account_circle
              </span>
            )}
            <div className="hidden 2xl:flex flex-col max-w-[170px] [&>*]:truncate">
              <span className="text-xs font-bold text-primary dark:text-slate-100 leading-tight">
                {user?.name}
              </span>
              <span className="text-xs text-muted dark:text-slate-400 font-medium">
                {user?.user_type === 'professional' ? 'Profesional' : user?.user_type === 'admin' ? 'Administrador' : 'Cliente'}
              </span>
            </div>
          </Link>
        ) : (
          /* Iniciar sesión message in the navbar, shown ONLY when unauthenticated */
          <div className="flex items-center gap-2">
            <Link to="/login" className="btn-wave inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2 text-sm font-bold">
              <span className="material-symbols-outlined text-lg" aria-hidden="true">login</span>
              <span>Iniciar sesión</span>
            </Link>
            <Link to="/register" className="hidden 2xl:inline-flex whitespace-nowrap rounded-full bg-primary dark:bg-teal-400 px-4 py-2 text-sm font-bold text-white dark:text-slate-900 hover:opacity-90 transition-opacity">
              Registrarme
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}

export default DesktopHeader;
