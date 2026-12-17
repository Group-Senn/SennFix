import React, { useEffect, useRef } from 'react';
import LikeButton from './LikeButton';
import { useSheetDrag } from '../utils/useSheetDrag';
import { tapFeedback } from '../utils/native';
import { Link } from 'react-router-dom';
import { getAbsoluteImageUrl, handleImageError } from '../utils/imageHelper';

const relativeTime = (iso) => {
  const days = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  if (days < 30) return rtf.format(-days, 'day');
  if (days < 365) return rtf.format(-Math.floor(days / 30), 'month');
  return rtf.format(-Math.floor(days / 365), 'year');
};

// Ficha de una publicación: quién la hizo, qué trabajo es, me gusta y cómo contactarle
function ExplorePostDialog({ post, isOwn, chatError, onClose, onLike, onChat }) {
  const closeRef = useRef(null);
  // Cada me gusta nuevo lanza un "+1" (la clave distinta reinicia la animación)
  const { panelRef, dragProps } = useSheetDrag(onClose);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const likes = post.likes_count || 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="explore-post-title"
      onClick={onClose}
      className="fixed inset-0 z-[2000] flex items-end justify-center bg-black/70 md:items-center md:p-4"
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] dark:bg-slate-800 md:max-h-[560px] md:flex-row md:rounded-2xl md:pb-0"
      >
        {/* En celular, la foto y la barrita sirven para arrastrar la hoja hacia abajo y cerrarla */}
        <div {...dragProps} className="relative h-64 w-full shrink-0 bg-slate-200 dark:bg-slate-700 md:h-auto md:min-h-[360px] md:w-1/2">
          <img loading="lazy" decoding="async"
            src={getAbsoluteImageUrl(post.image_url)}
            onError={(e) => { e.target.style.visibility = 'hidden'; }}
            alt={post.description || `Trabajo de ${post.professional_name}`}
            className="absolute inset-0 h-full w-full object-cover"
            style={{ viewTransitionName: 'explore-photo' }}
          />
          <span aria-hidden="true" className="absolute left-1/2 top-2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-white/80 shadow md:hidden" />
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5 md:p-6">
          <button
            ref={closeRef}
            onClick={onClose}
            aria-label="Cerrar"
            className="absolute right-3 top-3 flex size-10 items-center justify-center rounded-full border-none bg-black/40 text-white cursor-pointer md:bg-slate-100 md:text-slate-700 dark:md:bg-slate-700 dark:md:text-slate-200"
          >
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>

          <Link to={`/profile/${post.professional_id}`} onClick={onClose} className="flex items-center gap-3 pr-10">
            <img loading="lazy" decoding="async"
              src={getAbsoluteImageUrl(post.professional_image)}
              onError={handleImageError}
              alt=""
              className="h-12 w-12 rounded-full object-cover"
            />
            <span className="min-w-0">
              <span id="explore-post-title" className="block truncate font-display text-lg font-bold text-ink dark:text-white">{post.professional_name}</span>
              <span className="block truncate text-sm text-muted dark:text-slate-400">{post.specialty}</span>
            </span>
          </Link>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {post.sponsorship_level > 0 && (
              <span className="rounded-full bg-casco px-2.5 py-1 text-xs font-bold text-slate-900">Patrocinado</span>
            )}
            {post.has_gold_seal && (
              <span className="inline-flex items-center gap-1 rounded-full border border-primary px-2.5 py-1 text-xs font-bold text-primary dark:border-teal-400 dark:text-teal-400">
                <span className="material-symbols-outlined text-sm" aria-hidden="true">workspace_premium</span>
                Sello de Oro
              </span>
            )}
            {post.zone && (
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-ink dark:text-slate-200">
                <span className="material-symbols-outlined text-base text-primary dark:text-teal-400" aria-hidden="true">location_on</span>
                {post.zone}
              </span>
            )}
            <span className="text-xs text-muted dark:text-slate-400">{relativeTime(post.created_at)}</span>
          </div>

          {post.description && <p className="mt-4 whitespace-pre-line leading-relaxed text-ink dark:text-slate-300">{post.description}</p>}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <LikeButton liked={post.liked_by_me} count={likes} onClick={() => { tapFeedback(); onLike(post); }} />
            {likes === 0 && <span className="text-sm text-muted dark:text-slate-400">Sé la primera persona en dar me gusta</span>}
            <span className="sr-only" role="status">{`${likes} me gusta`}</span>
          </div>

          <div className="mt-auto flex flex-col gap-2 pt-6 sm:flex-row">
            <Link to={`/profile/${post.professional_id}`} onClick={onClose} className="btn-wave flex flex-1 items-center justify-center gap-2 whitespace-nowrap px-4 py-3 text-center font-bold">
              <span className="material-symbols-outlined" aria-hidden="true">person</span>
              <span>Ver perfil</span>
            </Link>
            {!isOwn && (
              <button onClick={() => onChat(post.professional_id)} className="flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl border-none bg-primary px-4 py-3 font-bold text-white cursor-pointer">
                <span className="material-symbols-outlined" aria-hidden="true">forum</span>
                Escribir por chat
              </button>
            )}
          </div>
          {chatError && <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-400" role="alert">{chatError}</p>}
        </div>
      </div>
    </div>
  );
}

export default ExplorePostDialog;
