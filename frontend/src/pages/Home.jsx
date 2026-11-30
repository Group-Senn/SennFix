import React, { useState, useEffect, useRef } from 'react';
import PullToRefresh from '../components/PullToRefresh';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/feedbackContext';
import SearchBar from '../components/SearchBar';
import { CredentialRow } from '../components/ProfessionalCredential';
import { POPULAR_TRADES } from '../utils/trades';
import AdBanner from '../components/AdBanner';
import RecentWork from '../components/RecentWork';
import { useTheme } from '../context/ThemeContext';
import logoNav from '../assets/logoNav.svg';
import logoNavDark from '../assets/logoNavDark.svg';
import letra from '../assets/letra.svg';
import letraDark from '../assets/letraDark.svg';

function Home() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useFeedback();
  const navigate = useNavigate();
  const [locationName, setLocationName] = useState('Buscando ubicación...');
  const [nearbyProfessionals, setNearbyProfessionals] = useState([]);
  const [loading, setLoading] = useState(true);
  // Sin ubicación se muestran todos los profesionales de Santa Cruz en lugar de una sección vacía
  const [hasLocation, setHasLocation] = useState(true);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef(null);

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

  // Cada vez que se toca "Usar mi ubicación" se vuelve a pedir (y recién ahí aparece el permiso)
  const [locateRequest, setLocateRequest] = useState(0);
  // Deslizar para actualizar: vuelve a cargar profesionales y trabajos recientes
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    // 1. Intentar cargar desde el localStorage
    const cachedLat = localStorage.getItem('senn_latitude');
    const cachedLon = localStorage.getItem('senn_longitude');
    const cachedName = localStorage.getItem('senn_location_name');

    const fetchNearby = async (lat, lon) => {
      try {
        const token = localStorage.getItem('token');
        const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
        const profResponse = await fetch(`${window.API_URL}/api/professionals/nearby?lat=${lat}&lon=${lon}`, { headers });
        if (!profResponse.ok) throw new Error('No se pudieron cargar los profesionales.');
        const profData = await profResponse.json();
        setNearbyProfessionals(profData);
      } catch (error) {
        console.error(error);
      } finally {
        setLoading(false);
      }
    };

    if (cachedLat && cachedLon && cachedName) {
      setLocationName(cachedName);
      fetchNearby(parseFloat(cachedLat), parseFloat(cachedLon));
    }

    // 2. Geolocalización: sin preguntar al abrir; solo si ya hay permiso o si la persona tocó "Usar mi ubicación"
    const onGeoError = (error) => {
      console.error("Error de geolocalización:", error);
      if (locateRequest > 0) showToast('No pudimos obtener tu ubicación. Revisa el permiso de ubicación.');
      if (!cachedName) {
        setLocationName('Santa Cruz, Bolivia');
        setHasLocation(false);
        fetch(`${window.API_URL}/api/professionals`)
          .then(res => (res.ok ? res.json() : []))
          .then(setNearbyProfessionals)
          .catch(() => setNearbyProfessionals([]))
          .finally(() => setLoading(false));
      }
    };
    const askPosition = () => navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;

        // Comprobar si las coordenadas han cambiado significativamente
        const isCoordsSame = cachedLat && cachedLon && 
          Math.abs(parseFloat(cachedLat) - latitude) < 0.01 && 
          Math.abs(parseFloat(cachedLon) - longitude) < 0.01;

        if (isCoordsSame && cachedName) {
          // Ya cargamos con las mismas coordenadas, no hacer nada más
          return;
        }

        let newLocationName = 'Ubicación no encontrada';
        // Obtener nombre de la ubicación (Reverse Geocoding)
        try {
          const geoResponse = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&accept-language=es`);
          const geoData = await geoResponse.json();
          const city = geoData.address.city || geoData.address.town || geoData.address.state;
          const country = geoData.address.country;
          newLocationName = `${city}, ${country}`;
          setLocationName(newLocationName);
          
          // Guardar en caché
          localStorage.setItem('senn_latitude', latitude.toString());
          localStorage.setItem('senn_longitude', longitude.toString());
          localStorage.setItem('senn_location_name', newLocationName);
        } catch (error) {
          console.error("Error en reverse geocoding:", error);
          if (!cachedName) {
            setLocationName('Ubicación no encontrada');
          }
        }

        // Obtener profesionales cercanos con las nuevas coordenadas
        fetchNearby(latitude, longitude);
      },
      onGeoError,
      {
        enableHighAccuracy: false,
        timeout: locateRequest > 0 ? 15000 : 5000,
        maximumAge: 300000
      }
    );

    // En la app de Android el permiso que vale es el del sistema (el del WebView siempre dice "prompt")
    const alreadyAllowed = Capacitor.isNativePlatform()
      ? Geolocation.checkPermissions().then(p => p.location === 'granted')
      : navigator.permissions?.query
        ? navigator.permissions.query({ name: 'geolocation' }).then(status => status.state === 'granted')
        : Promise.resolve(true);
    if (locateRequest > 0) {
      askPosition();
    } else {
      alreadyAllowed
        .then(allowed => (allowed ? askPosition() : onGeoError(new Error('Sin permiso de ubicación todavía'))))
        .catch(askPosition);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- showToast es estable; solo se repite al pedir la ubicación
  }, [locateRequest, refreshKey]);

  // Los disponibles ahora van en su propia fila; "Cerca de ti" muestra al resto, sin repetir
  const onlineNow = nearbyProfessionals.filter(p => p.is_online);
  const others = nearbyProfessionals.filter(p => !p.is_online);

  useEffect(() => {
    function handleClickOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setIsMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <>
      <PullToRefresh onRefresh={() => { setRefreshKey(k => k + 1); return new Promise(resolve => setTimeout(resolve, 900)); }} />
      {/* Barra superior de celular, como en una app: marca a la izquierda y menú a la derecha */}
      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b border-primary/10 bg-background-light/90 px-4 py-2 backdrop-blur-md dark:border-slate-700 dark:bg-background-dark/90 md:hidden">
        <Link to="/home" className="flex items-center gap-2" aria-label="SENN Fix, inicio">
          <img src={logoNav} alt="" className="h-8 w-auto dark:hidden" />
          <img src={logoNavDark} alt="" className="hidden h-8 w-auto dark:block" />
          <img src={letra} alt="" className="h-5 w-auto dark:hidden" />
          <img src={letraDark} alt="" className="hidden h-5 w-auto dark:block" />
        </Link>

        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            aria-label="Menú"
            aria-expanded={isMenuOpen}
            className="flex size-11 items-center justify-center rounded-full border-none bg-transparent text-primary active:bg-primary/10 dark:text-slate-200 dark:active:bg-slate-700 cursor-pointer"
          >
            <span className="material-symbols-outlined" aria-hidden="true">more_vert</span>
          </button>

          {isMenuOpen && (
            <div className="animate-feedback absolute right-0 z-50 mt-2 flex w-64 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-800">
              <button onClick={() => { toggleTheme(); setIsMenuOpen(false); }} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-ink dark:text-slate-100 hover:bg-primary/5 dark:hover:bg-slate-700 transition-colors border-none bg-transparent cursor-pointer">
                <span className="material-symbols-outlined text-xl text-primary dark:text-teal-400" aria-hidden="true">{theme === 'dark' ? 'light_mode' : 'dark_mode'}</span>
                {theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
              </button>
              <button onClick={handleContactSupport} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-ink dark:text-slate-100 hover:bg-primary/5 dark:hover:bg-slate-700 transition-colors border-none bg-transparent cursor-pointer">
                <span className="material-symbols-outlined text-xl text-primary dark:text-teal-400" aria-hidden="true">help</span>
                Soporte técnico
              </button>
              {user && user.user_type === 'admin' && (
                <Link to="/admin/dashboard" onClick={() => setIsMenuOpen(false)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-ink dark:text-slate-100 hover:bg-primary/5 dark:hover:bg-slate-700 transition-colors border-none bg-transparent cursor-pointer">
                  <span className="material-symbols-outlined text-xl text-primary dark:text-teal-400" aria-hidden="true">admin_panel_settings</span>
                  Consola de administración
                </Link>
              )}
              <hr className="my-1 border-slate-200 dark:border-slate-700" />
              <Link to="/legal/terms-and-conditions" onClick={() => setIsMenuOpen(false)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-ink dark:text-slate-100 hover:bg-primary/5 dark:hover:bg-slate-700 transition-colors border-none bg-transparent cursor-pointer !font-medium !text-muted dark:!text-slate-400">Términos y Condiciones</Link>
              <Link to="/legal/privacy-policy" onClick={() => setIsMenuOpen(false)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-ink dark:text-slate-100 hover:bg-primary/5 dark:hover:bg-slate-700 transition-colors border-none bg-transparent cursor-pointer !font-medium !text-muted dark:!text-slate-400">Políticas de Privacidad</Link>
              <Link to="/legal/no-labor-relationship" onClick={() => setIsMenuOpen(false)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-ink dark:text-slate-100 hover:bg-primary/5 dark:hover:bg-slate-700 transition-colors border-none bg-transparent cursor-pointer !font-medium !text-muted dark:!text-slate-400">Deslinde Laboral</Link>
              <hr className="my-1 border-slate-200 dark:border-slate-700" />
              {user ? (
                <button
                  onClick={() => { setIsMenuOpen(false); logout(); navigate('/login'); }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-ink dark:text-slate-100 hover:bg-primary/5 dark:hover:bg-slate-700 transition-colors border-none bg-transparent cursor-pointer !text-red-700 dark:!text-red-400"
                >
                  <span className="material-symbols-outlined text-xl" aria-hidden="true">logout</span>
                  Cerrar sesión
                </button>
              ) : (
                <Link to="/login" onClick={() => setIsMenuOpen(false)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-ink dark:text-slate-100 hover:bg-primary/5 dark:hover:bg-slate-700 transition-colors border-none bg-transparent cursor-pointer !text-primary dark:!text-teal-400">
                  <span className="material-symbols-outlined text-xl" aria-hidden="true">login</span>
                  Iniciar sesión
                </Link>
              )}
            </div>
          )}
        </div>
      </header>

       <div className="mx-auto w-full max-w-6xl animate-page-entry">
         <div className="p-6 lg:px-8">
           {/* Banner de acceso rápido a consola de administración si es admin */}
           {user && user.user_type === 'admin' && (
             <div className="mb-6 p-4 bg-teal-500/10 border border-teal-500/20 rounded-2xl flex items-center justify-between gap-4">
               <div>
                 <h3 className="text-sm font-bold text-teal-800 dark:text-teal-450 flex items-center gap-1.5">
                   <span className="material-symbols-outlined text-lg">admin_panel_settings</span>
                   Consola de administración Activa
                 </h3>
                 <p className="text-xs text-teal-900/70 dark:text-slate-350 mt-1">Gestiona solicitudes de profesionales, reportes, soporte y estadísticas.</p>
               </div>
               <Link 
                 to="/admin/dashboard" 
                 className="px-4 py-2 bg-teal-500 hover:bg-teal-600 text-white rounded-xl font-bold text-xs transition-colors cursor-pointer border-none no-underline flex items-center gap-1.5 shrink-0"
               >
                 Ir a la consola
               </Link>
             </div>
           )}
           <p className="md:hidden flex items-center gap-1 text-sm font-semibold text-muted dark:text-slate-400">
             <span className="material-symbols-outlined text-base text-primary dark:text-teal-400" aria-hidden="true">location_on</span>
             <span className="truncate">{user ? `Hola, ${user.name.split(' ')[0]} · ` : ''}{locationName}</span>
           </p>
           <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight text-primary dark:text-white mt-2">¿Qué necesitas arreglar hoy?</h1>
         </div>

        <main className="flex-1 pb-12 px-4 md:px-6 lg:px-8 space-y-10">
          <div>
            <SearchBar />
            {/* Siempre visible: antes vivía dentro de "Cerca de ti" y desaparecía si todos estaban en línea */}
            <Link
              to="/map"
              className="mt-3 inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-bold text-primary dark:text-teal-400 hover:border-primary dark:hover:border-teal-400 transition-colors"
            >
              <span className="material-symbols-outlined text-xl" aria-hidden="true">map</span>
              {hasLocation ? 'Ver mapa cerca de ti' : 'Ver mapa de Santa Cruz'}
            </Link>
          </div>

          <section aria-labelledby="oficios-titulo">
            <div className="flex justify-between items-center mb-4">
              <h2 id="oficios-titulo" className="text-xl md:text-2xl font-extrabold text-primary dark:text-white">Oficios más pedidos</h2>
              <Link to="/services" className="text-sm font-bold text-primary dark:text-teal-400 hover:underline">Ver todos</Link>
            </div>
            <ul className="grid grid-cols-4 lg:grid-cols-8 gap-2 md:gap-3">
              {POPULAR_TRADES.map(trade => (
                <li key={trade.name}>
                  <Link
                    to={`/services/${trade.name}`}
                    className="flex flex-col items-center gap-2 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1 py-3 text-center hover:border-primary dark:hover:border-teal-400 transition-colors"
                  >
                    <span className="w-11 h-11 rounded-xl bg-primary/5 dark:bg-teal-400/10 flex items-center justify-center">
                      <span className="material-symbols-outlined text-2xl text-primary dark:text-teal-400" aria-hidden="true">{trade.icon}</span>
                    </span>
                    <span className="text-xs font-semibold text-ink dark:text-slate-200">{trade.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <RecentWork key={refreshKey} />

          <AdBanner />

          {!loading && onlineNow.length > 0 && (
            <section aria-labelledby="disponibles-titulo">
              <h2 id="disponibles-titulo" className="mb-4 flex items-center gap-2 text-xl md:text-2xl font-extrabold text-primary dark:text-white">
                <span className="w-2.5 h-2.5 rounded-full bg-casco" aria-hidden="true" />
                Disponibles ahora
              </h2>
              <CredentialRow professionals={onlineNow} label="Profesionales disponibles ahora" />
            </section>
          )}

          {(loading || others.length > 0 || onlineNow.length === 0) && (
          <section aria-labelledby="cerca-titulo">
            <h2 id="cerca-titulo" className="mb-4 text-xl md:text-2xl font-extrabold text-primary dark:text-white">
              {hasLocation ? 'Cerca de ti' : 'Profesionales en Santa Cruz'}
            </h2>
            {loading || others.length > 0 ? (
              <CredentialRow professionals={others} loading={loading} label={hasLocation ? 'Profesionales cerca de ti' : 'Profesionales en Santa Cruz'} />
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center">
                <p className="font-semibold text-ink dark:text-slate-100">Aún no hay profesionales en tu zona.</p>
                <p className="mt-1 text-sm text-muted dark:text-slate-400">Busca por oficio o mira el mapa de Santa Cruz.</p>
                <Link to="/services" className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white">
                  Ver todos los oficios
                </Link>
              </div>
            )}
            {!hasLocation && (
              <button
                type="button"
                onClick={() => setLocateRequest(n => n + 1)}
                className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-primary dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400"
              >
                <span className="material-symbols-outlined text-xl" aria-hidden="true">my_location</span>
                Usar mi ubicación para ver a los más cercanos
              </button>
            )}
          </section>
          )}
        </main>
      </div>
    </>
  );
}

export default Home;