import React, { useState, useEffect, useRef } from 'react';
import { usePageTitle } from '../utils/usePageTitle';
import EmptyState from '../components/EmptyState';
import PullToRefresh from '../components/PullToRefresh';
import { Link } from 'react-router-dom';
import { getAbsoluteImageUrl, handleImageError } from '../utils/imageHelper';

function ChatsPage() {
  usePageTitle('Chats');
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const refreshRef = useRef(null);

  useEffect(() => {
    const fetchConversations = async () => {
      const token = localStorage.getItem('token');
      try {
        const response = await fetch(window.API_URL + '/api/chats', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!response.ok) throw new Error('No hay mensajes');
        const data = await response.json();
        setConversations(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    refreshRef.current = fetchConversations;
    fetchConversations();
    const interval = setInterval(fetchConversations, 4000);
    return () => clearInterval(interval);
  }, []);

  return (
    <>
      <PullToRefresh onRefresh={() => refreshRef.current?.()} />
      <header className="sticky top-0 z-40 flex items-center bg-background-light/80 dark:bg-monte-noche/80 backdrop-blur-md px-4 py-4 justify-between border-b border-primary/10 dark:border-slate-700">
        <h1 className="text-primary dark:text-slate-100 text-lg font-bold leading-tight tracking-tight flex-1 text-center">Chats</h1>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto pb-32 md:pt-4">
        {loading && (
          <div className="p-4 space-y-4">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="flex items-center gap-4 p-3 rounded-xl">
                {/* Avatar skeleton */}
                <div className="w-14 h-14 rounded-full skeleton bg-slate-200 dark:bg-slate-700 shrink-0"></div>
                {/* Content skeleton */}
                <div className="flex-1 space-y-2">
                  <div className="flex justify-between">
                    <div className="h-4 skeleton bg-slate-200 dark:bg-slate-700 rounded w-1/3"></div>
                    <div className="h-3 skeleton bg-slate-200 dark:bg-slate-700 rounded w-10"></div>
                  </div>
                  <div className="h-3 skeleton bg-slate-200 dark:bg-slate-700 rounded w-2/3"></div>
                </div>
              </div>
            ))}
          </div>
        )}
        {error && <div className="p-8 text-center text-primary/70">{error}</div>}
        {!loading && !error && conversations.length === 0 && (
          <EmptyState icon="forum" title="Aún no tienes chats" text="Cuando le escribas a un profesional, la conversación aparecerá aquí.">
            <Link to="/home" className="inline-flex rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white dark:bg-teal-400 dark:text-slate-900">Buscar un profesional</Link>
          </EmptyState>
        )}
        {!loading && !error && conversations.length > 0 && (
          <div className="p-4 space-y-2">
            {conversations.map(chat => (
              <Link to={`/chats/${chat.id}`} key={chat.id} className="content-in flex items-center gap-4 p-3 rounded-xl hover:bg-primary/5 transition-colors">
                <div className="relative">
                  <img loading="lazy" decoding="async" 
                    src={getAbsoluteImageUrl(chat.other_user_avatar)} 
                    alt={chat.other_user_name} 
                    className="w-14 h-14 rounded-full object-cover" 
                    onError={handleImageError}
                  />
                </div>
                <div className="flex-1 overflow-hidden">
                  <div className="flex justify-between items-start">
                    <h2 className="font-bold text-primary dark:text-slate-100">{chat.other_user_name}</h2>
                    <p className="text-xs text-muted flex-shrink-0">
                      {chat.last_message_time ? new Date(chat.last_message_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                    </p>
                  </div>
                  <div className="flex justify-between items-end mt-1">
                    <p className="text-sm text-primary/70 dark:text-slate-400 truncate">{chat.last_message || 'Inicia una conversación'}</p>
                    {/* La lógica de no leídos se añadirá en el futuro */}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </>
  );
}

export default ChatsPage;