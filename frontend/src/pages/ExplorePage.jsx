import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useFeedback } from '../context/feedbackContext';
import { usePageTitle } from '../utils/usePageTitle';
import EmptyState from '../components/EmptyState';
import PullToRefresh from '../components/PullToRefresh';
import { flushSync } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getAbsoluteImageUrl } from '../utils/imageHelper';
import SearchBar from '../components/SearchBar';
import AdBanner from '../components/AdBanner';
import ColdStartNote from '../components/ColdStartNote';
import ExplorePostDialog from '../components/ExplorePostDialog';
import ExploreUploadDialog from '../components/ExploreUploadDialog';

// Explorar: un mosaico de trabajos reales para descubrir profesionales (como la lupa de Instagram)
function ExplorePage() {
  const { showToast } = useFeedback();
  usePageTitle('Explorar trabajos');
  const { isAuthenticated, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [chatError, setChatError] = useState('');
  const [showUpload, setShowUpload] = useState(false);
  const [published, setPublished] = useState(false);
  const triggerRef = useRef(null);

  const fetchPosts = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(window.API_URL + '/api/explore/posts', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      setPosts(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error al cargar Explorar:', err);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  useEffect(() => {
    if (!published) return;
    const timer = setTimeout(() => setPublished(false), 8000);
    return () => clearTimeout(timer);
  }, [published]);

  // Si se llega desde "Trabajos recientes" del inicio, se abre esa foto
  const openFromHome = location.state?.openPost;
  const openedFromHome = useRef(false);
  useEffect(() => {
    if (openedFromHome.current || !openFromHome || !posts.some(p => p.id === openFromHome)) return;
    // Una sola vez por visita: al cerrar la ficha o recargar la lista no vuelve a abrirse
    openedFromHome.current = true;
    setSelectedId(openFromHome);
  }, [openFromHome, posts]);

  const selectedPost = posts.find(p => p.id === selectedId) || null;

  // La miniatura y la foto de la ficha comparten nombre: el navegador anima una hacia la otra.
  // Sin soporte (o con "reducir movimiento") simplemente se abre, como antes.
  const morph = (thumb, update) => {
    const canAnimate = document.startViewTransition && thumb && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!canAnimate) return update();
    thumb.style.viewTransitionName = 'explore-photo';
    const transition = document.startViewTransition(() => {
      thumb.style.viewTransitionName = '';
      flushSync(update);
    });
    return transition;
  };

  const openPost = (post, element) => {
    triggerRef.current = element;
    setChatError('');
    morph(element.querySelector('img'), () => setSelectedId(post.id));
  };

  const closePost = useCallback(() => {
    const trigger = triggerRef.current;
    const thumb = trigger?.querySelector('img');
    if (document.startViewTransition && thumb && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // Al cerrar es al revés: la foto de la ficha vuelve a su lugar en el mosaico
      const transition = document.startViewTransition(() => {
        flushSync(() => setSelectedId(null));
        thumb.style.viewTransitionName = 'explore-photo';
      });
      transition.finished.finally(() => { thumb.style.viewTransitionName = ''; });
    } else {
      setSelectedId(null);
    }
    trigger?.focus();
  }, []);

  const handleLike = async (post) => {
    if (!isAuthenticated) {
      navigate('/login', { state: { from: location } });
      return;
    }
    // Instantáneo: el corazón cambia al tocarlo y se corrige con la respuesta del servidor (o vuelve atrás si falla)
    const before = { likes_count: post.likes_count || 0, liked_by_me: Boolean(post.liked_by_me) };
    const update = (fields) => setPosts(prev => prev.map(p => (p.id === post.id ? { ...p, ...fields } : p)));
    update({ liked_by_me: !before.liked_by_me, likes_count: Math.max(0, before.likes_count + (before.liked_by_me ? -1 : 1)) });
    try {
      const response = await fetch(`${window.API_URL}/api/explore/posts/${post.id}/like`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      update({ likes_count: data.likes_count, liked_by_me: data.liked });
    } catch (err) {
      console.error('Error al dar me gusta:', err);
      update(before);
      showToast('No pudimos guardar tu me gusta. Inténtalo de nuevo.');
    }
  };

  const handleChat = async (professionalId) => {
    if (!isAuthenticated) {
      navigate('/login', { state: { from: location } });
      return;
    }
    setChatError('');
    try {
      const response = await fetch(window.API_URL + '/api/chats/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('token')}` },
        body: JSON.stringify({ recipientId: professionalId })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'No se pudo abrir el chat.');
      navigate(`/chats/${data.conversationId}`);
    } catch (err) {
      setChatError(err.message);
    }
  };

  return (
    <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-8 pt-4 md:pt-8 pb-10">
      <PullToRefresh onRefresh={fetchPosts} />
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight text-primary dark:text-white">Explorar</h1>
          <p className="mt-1 text-muted dark:text-slate-400">Trabajos reales de profesionales de Santa Cruz.</p>
        </div>
        {user?.user_type === 'professional' && (
          <button onClick={() => setShowUpload(true)} className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border-none bg-primary px-4 py-2.5 font-bold text-white cursor-pointer">
            <span className="material-symbols-outlined text-xl" aria-hidden="true">add_a_photo</span>
            <span className="hidden sm:inline">Publicar un trabajo</span>
            <span className="sm:hidden">Publicar</span>
          </button>
        )}
      </div>

      {/* En pantallas grandes la búsqueda ya está en el encabezado */}
      <div className="max-w-xl lg:hidden"><SearchBar /></div>

      {published && (
        <p role="status" className="mt-4 rounded-xl bg-teal-50 p-4 text-sm font-semibold text-teal-900 dark:bg-teal-950/40 dark:text-teal-200">
          Listo. Un administrador revisará tu foto y se verá aquí cuando la apruebe.
        </p>
      )}

      <AdBanner />

      <div className="mt-6">
        {loading ? (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" aria-busy="true" aria-label="Cargando trabajos">
              {Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-square skeleton rounded-xl bg-slate-200/70 dark:bg-slate-800" />)}
            </div>
            <ColdStartNote />
          </>
        ) : error ? (
          <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-700">
            <p className="font-semibold text-ink dark:text-slate-100">No pudimos cargar los trabajos.</p>
            <p className="mt-1 text-sm text-muted dark:text-slate-400">Revisa tu conexión e inténtalo de nuevo.</p>
            <button onClick={fetchPosts} className="mt-4 rounded-xl border-none bg-primary px-4 py-2.5 text-sm font-bold text-white cursor-pointer">Reintentar</button>
          </div>
        ) : posts.length === 0 ? (
          <EmptyState
            icon="photo_library"
            title="Aún no hay trabajos publicados"
            text={user?.user_type === 'professional' ? 'Sé el primero: sube una foto de un trabajo que hayas hecho.' : 'Los profesionales irán subiendo fotos de sus trabajos.'}
          />
        ) : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {posts.map(post => (
              <li key={post.id}>
                <button
                  onClick={(e) => openPost(post, e.currentTarget)}
                  aria-label={`${post.professional_name}, ${post.specialty}${post.zone ? `, en ${post.zone}` : ''}${post.description ? `: ${post.description}` : ''}`}
                  className="content-in group relative block aspect-square w-full overflow-hidden rounded-xl border-none bg-slate-200 p-0 cursor-pointer transition-transform duration-150 ease-out active:scale-[0.96] dark:bg-slate-800"
                >
                  {/* Si la foto no carga queda el recuadro neutro: una imagen de relleno haría pasar un trabajo falso por real */}
                  <img loading="lazy" decoding="async" src={getAbsoluteImageUrl(post.image_url)} onError={(e) => { e.target.style.visibility = 'hidden'; }} alt="" className="h-full w-full object-cover" />
                  {post.sponsorship_level > 0 && (
                    <span className="absolute left-2 top-2 rounded-full bg-casco px-2 py-0.5 text-xs font-bold text-slate-900">Patrocinado</span>
                  )}
                  {/* Siempre visible: en celular no existe el "pasar el mouse" */}
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2.5 pt-8 text-left">
                    <span className="block truncate text-sm font-bold text-white">{post.professional_name}</span>
                    <span className="block truncate text-xs text-white/85">{post.specialty}</span>
                    {post.zone && (
                      <span className="mt-0.5 flex items-center gap-0.5 truncate text-xs text-white/85">
                        <span className="material-symbols-outlined text-sm" aria-hidden="true">location_on</span>
                        <span className="truncate">{post.zone}</span>
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {selectedPost && (
        <ExplorePostDialog
          post={selectedPost}
          isOwn={String(user?.id) === String(selectedPost.professional_id)}
          chatError={chatError}
          onClose={closePost}
          onLike={handleLike}
          onChat={handleChat}
        />
      )}

      {showUpload && (
        <ExploreUploadDialog
          onClose={() => setShowUpload(false)}
          onPublished={() => {
            setShowUpload(false);
            setPublished(true);
            fetchPosts();
          }}
        />
      )}
    </main>
  );
}

export default ExplorePage;
