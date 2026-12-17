import { Routes, Route, useLocation, useNavigate, Navigate } from 'react-router-dom';
import { isNative } from './utils/native';
import { useEffect, lazy, Suspense } from 'react';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useTheme } from './context/ThemeContext';
import { useFeedback } from './context/feedbackContext';
import Home from './pages/Home';
const Profile = lazy(() => import('./pages/Profile'));
import Landing from './pages/Landing';
const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const ExplorePage = lazy(() => import('./pages/ExplorePage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const RegisterProfessionalPage = lazy(() => import('./pages/RegisterProfessionalPage'));
const NearbyPage = lazy(() => import('./pages/NearbyPage'));
const EditProfessionalPage = lazy(() => import('./pages/EditProfessionalPage'));
const ProfessionalsByCategoryPage = lazy(() => import('./pages/ProfessionalsByCategoryPage'));
const MyProfilePage = lazy(() => import('./pages/MyProfilePage'));
const ChatsPage = lazy(() => import('./pages/ChatsPage'));
const ChatRoomPage = lazy(() => import('./pages/ChatRoomPage'));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const ProDashboardPage = lazy(() => import('./pages/ProDashboardPage'));
const SearchResults = lazy(() => import('./pages/SearchResults'));
const AllServices = lazy(() => import('./pages/AllServices'));
import ProtectedRoute from './components/ProtectedRoute';
import BottomNav from './components/BottomNav';
import DesktopFooter from './components/DesktopFooter';
import DesktopHeader from './components/DesktopHeader';
import { useAuth } from './context/AuthContext';
const NoLaborRelationshipPage = lazy(() => import('./pages/NoLaborRelationshipPage'));
const TermsAndConditionsPage = lazy(() => import('./pages/TermsAndConditionsPage'));
const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicyPage'));
const JobCompletionPage = lazy(() => import('./pages/JobCompletionPage'));
import CookieConsent from './components/CookieConsent';
import OfflineScreen from './components/OfflineScreen';
import { Analytics } from '@vercel/analytics/react';

// En la app de Android: sin landing, aviso de cookies ni analítica web (eso es para quien entra por el navegador)

// Mientras se descarga una pantalla que no viene en la carga inicial
function PageLoading() {
  return (
    <div role="status" className="flex flex-1 items-center justify-center py-24">
      <span className="size-9 animate-spin rounded-full border-4 border-primary/20 border-t-primary dark:border-teal-400/20 dark:border-t-teal-400" aria-hidden="true" />
      <span className="sr-only">Cargando…</span>
    </div>
  );
}

function App() {
  const location = useLocation();
  const { isAuthenticated } = useAuth();

  // Dirección oficial de cada página: sennfix.com, aunque se abra desde senn-fix.vercel.app (evita contenido duplicado en Google)
  useEffect(() => {
    let link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = `https://sennfix.com${location.pathname}`;
  }, [location.pathname]);

  const navigate = useNavigate();
  const { theme } = useTheme();
  const { showToast } = useFeedback();

  // Barra de estado del teléfono con el color de la app (íconos oscuros en tema claro y viceversa)
  useEffect(() => {
    if (!isNative) return;
    StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light }).catch(() => {});
    StatusBar.setBackgroundColor({ color: theme === 'dark' ? '#0F1614' : '#F4F6F3' }).catch(() => {});
  }, [theme]);

  // Botón "atrás" de Android: primero cierra la ventana abierta; en Inicio pide confirmar con un segundo toque
  useEffect(() => {
    if (!isNative) return;
    let lastBackAt = 0;
    const listener = CapApp.addListener('backButton', ({ canGoBack }) => {
      // Las ventanas (foto, confirmación, código de WhatsApp) ya se cierran con Escape: se reutiliza eso
      if (document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]')) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        return;
      }
      if (location.pathname === '/home') {
        if (Date.now() - lastBackAt < 2000) {
          CapApp.exitApp();
          return;
        }
        lastBackAt = Date.now();
        showToast('Pulsa atrás otra vez para salir', 'success');
        return;
      }
      if (canGoBack) navigate(-1);
      else navigate('/home', { replace: true });
    });
    return () => { listener.then(handle => handle.remove()); };
  }, [location.pathname, navigate, showToast]);

  // Ocultamos la barra de navegación en ciertas páginas
  const isChatRoom = location.pathname.startsWith('/chats/');
  // El mapa ocupa toda la pantalla: un pie de página debajo obligaría a bajar para nada
  const isMap = location.pathname === '/map';
  const showNav = !['/', '/login', '/register', '/register-professional', '/legal/no-labor-relationship', '/legal/terms-and-conditions', '/legal/privacy-policy'].includes(location.pathname) && !isChatRoom;

  return (
    <div className="relative w-full min-h-screen overflow-x-clip bg-background-light dark:bg-background-dark flex flex-col pt-[env(safe-area-inset-top)]">
      {/* Android 16 dibuja la app detrás de la barra de estado: esta franja del color de la app queda detrás de la hora
          para que el contenido que se desplaza no pase por debajo de los íconos del sistema (en la web mide 0) */}
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-[1150] h-[env(safe-area-inset-top)] bg-background-light dark:bg-background-dark" />
      <a href="#contenido" className="skip-link">Saltar al contenido</a>
      {showNav && <DesktopHeader />}
      <div id="contenido" tabIndex={-1} className={`flex-1 w-full flex flex-col outline-none ${showNav ? 'pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-0' : ''}`}>
        <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={isNative ? <Navigate to="/home" replace /> : <Landing />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/register-professional" element={<RegisterProfessionalPage />} />
          <Route path="/home" element={<Home />} />
          <Route path="/map" element={<NearbyPage />} />
          <Route path="/panel" element={<ProtectedRoute role="professional"><ProDashboardPage /></ProtectedRoute>} />
          <Route path="/profile/:id" element={<Profile />} />
          <Route path="/services/*" element={<ProfessionalsByCategoryPage />} />
          <Route path="/services" element={<AllServices />} />
          <Route path="/search" element={<SearchResults />} />
          <Route path="/admin/dashboard" element={<ProtectedRoute role="admin"><AdminDashboardPage /></ProtectedRoute>} />
          <Route path="/legal/no-labor-relationship" element={<NoLaborRelationshipPage />} />
          <Route path="/legal/terms-and-conditions" element={<TermsAndConditionsPage />} />
          <Route path="/legal/privacy-policy" element={<PrivacyPolicyPage />} />


          {/* Rutas Protegidas */}
          <Route
            path="/my-profile"
            element={<ProtectedRoute><MyProfilePage /></ProtectedRoute>}
          />
          <Route
            path="/chats"
            element={<ProtectedRoute><ChatsPage /></ProtectedRoute>}
          />
          <Route
            path="/chats/:chatId"
            element={<ProtectedRoute><ChatRoomPage /></ProtectedRoute>}
          />
          <Route
            path="/profile/edit/:id"
            element={<ProtectedRoute><EditProfessionalPage /></ProtectedRoute>}
          />
          <Route
            path="/jobs/:jobId/complete"
            element={<ProtectedRoute><JobCompletionPage /></ProtectedRoute>}
          />

          {/* Rutas Públicas (por ahora) */}
          <Route path="/explore" element={<ExplorePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </div>
      {showNav && <BottomNav />}
      {showNav && !isMap && <DesktopFooter />}
      {!isNative && <CookieConsent />}
      <OfflineScreen />
      {!isNative && <Analytics />}
    </div>
  )
}

export default App