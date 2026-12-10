import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';

function NotificationBell() {
  const { isAuthenticated } = useAuth();
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);
  const navigate = useNavigate();

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleNotificationClick = async (notif) => {
    setIsOpen(false);
    
    // Mark as read
    if (!notif.is_read) {
      await markAsRead(notif.id);
    }

    // Redirect
    if (notif.type === 'new_message') {
      navigate(`/chats/${notif.related_id}`);
    } else if (notif.type === 'photo_verified') {
      navigate('/my-profile');
    } else if (notif.type === 'nearby_pro') {
      navigate(`/profile/${notif.related_id}`);
    }
  };

  const getNotificationIcon = (type) => {
    switch (type) {
      case 'new_message':
        return { name: 'forum', bg: 'bg-blue-500/10 text-blue-700 dark:text-blue-400' };
      case 'photo_verified':
        return { name: 'photo_library', bg: 'bg-green-500/10 text-green-600 dark:text-green-400' };
      case 'nearby_pro':
        return { name: 'location_on', bg: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' };
      default:
        return { name: 'notifications', bg: 'bg-primary/5 text-primary' };
    }
  };

  const formatTime = (dateString) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'Justo ahora';
    if (diffMins < 60) return `Hace ${diffMins} min`;
    if (diffHours < 24) return `Hace ${diffHours} h`;
    return `Hace ${diffDays} d`;
  };

  if (!isAuthenticated) return null;

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="bell-btn"
        title="Notificaciones"
        aria-label={unreadCount > 0 ? `Notificaciones, ${unreadCount} sin leer` : 'Notificaciones'}
        aria-expanded={isOpen}
      >
        {/* La clave cambia con cada notificación nueva: así la campana vuelve a sonar */}
        <svg key={unreadCount} viewBox="0 0 448 512" aria-hidden="true" className={`bell-btn__icon ${unreadCount > 0 ? 'bell-btn__icon--ring' : ''}`}>
          <path d="M224 0c-17.7 0-32 14.3-32 32V49.9C119.5 61.4 64 124.2 64 200v33.4c0 45.4-15.5 89.5-43.8 124.9L5.3 377c-5.8 7.2-6.9 17.1-2.9 25.4S14.8 416 24 416H424c9.2 0 17.6-5.3 21.6-13.6s2.9-18.2-2.9-25.4l-14.9-18.6C399.5 322.9 384 278.8 384 233.4V200c0-75.8-55.5-138.6-128-150.1V32c0-17.7-14.3-32-32-32zm0 96h8c57.4 0 104 46.6 104 104v33.4c0 47.9 13.9 94.6 39.7 134.6H72.3C98.1 328 112 281.3 112 233.4V200c0-57.4 46.6-104 104-104h8zm64 352H224 160c0 17 6.7 33.3 18.7 45.3s28.3 18.7 45.3 18.7s33.3-6.7 45.3-18.7s18.7-28.3 18.7-45.3z" />
        </svg>
        {unreadCount > 0 && (
          <span aria-hidden="true" className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white ring-2 ring-white dark:ring-slate-900">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Notifications Dropdown Panel */}
      {isOpen && (
        <div className="absolute right-0 mt-3 w-80 max-md:fixed max-md:inset-x-4 max-md:top-[calc(3.75rem+env(safe-area-inset-top))] max-md:mt-0 max-md:w-auto max-h-[450px] bg-white dark:bg-slate-800 dark:ring-1 dark:ring-white/[0.06] rounded-2xl shadow-xl border border-outline-variant/10 dark:border-slate-700 overflow-hidden z-50 flex flex-col animate-feedback">
          {/* Header */}
          <div className="p-4 border-b border-outline-variant/10 dark:border-slate-700 flex justify-between items-center bg-slate-50 dark:bg-slate-800/80">
            <h3 className="font-bold text-sm text-primary dark:text-slate-100 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px]">notifications_active</span>
              Notificaciones
            </h3>
            {unreadCount > 0 && (
              <button
                onClick={markAllAsRead}
                className="text-xs text-primary dark:text-teal-400 font-bold hover:underline bg-transparent border-none cursor-pointer"
              >
                Marcar todas como leídas
              </button>
            )}
          </div>

          {/* List */}
          <div className="flex-1 overflow-y-auto divide-y divide-outline-variant/5 dark:divide-slate-700/50">
            {notifications.length === 0 ? (
              <div className="p-8 text-center flex flex-col items-center justify-center text-muted dark:text-slate-400">
                <span className="material-symbols-outlined text-4xl mb-2">notifications_off</span>
                <p className="text-xs italic">No tienes notificaciones aún.</p>
              </div>
            ) : (
              notifications.map(notif => {
                const iconInfo = getNotificationIcon(notif.type);
                return (
                  <div
                    key={notif.id}
                    onClick={() => handleNotificationClick(notif)}
                    className={`p-3.5 flex gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-750 transition-colors ${
                      !notif.is_read ? 'bg-primary/5 dark:bg-teal-500/5 font-semibold' : ''
                    }`}
                  >
                    {/* Icon Badge */}
                    <div className={`size-9 shrink-0 rounded-full flex items-center justify-center ${iconInfo.bg}`}>
                      <span className="material-symbols-outlined text-[20px]">{iconInfo.name}</span>
                    </div>

                    {/* Content */}
                    <div className="flex-1 space-y-0.5">
                      <div className="flex justify-between items-start gap-1">
                        <h4 className="text-xs text-primary dark:text-slate-100 font-bold leading-tight">{notif.title}</h4>
                        <span className="text-xs text-muted dark:text-slate-400 whitespace-nowrap shrink-0">{formatTime(notif.created_at)}</span>
                      </div>
                      <p className="text-xs text-primary/70 dark:text-slate-350 leading-tight pr-2">{notif.content}</p>
                    </div>

                    {/* Unread indicator dot */}
                    {!notif.is_read && (
                      <div className="size-2 shrink-0 rounded-full bg-red-500 self-center"></div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default NotificationBell;
