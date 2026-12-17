import React from 'react';
import { useCountUp } from '../utils/useCountUp';
import { getAbsoluteImageUrl, handleImageError } from '../utils/imageHelper';

// Pantalla de inicio del panel de administración: tarjetas suaves con lo importante primero
// (qué revisar y qué atender) y las métricas debajo. El mapa llega armado desde la página (children).
const card = 'rounded-3xl bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.06)] ring-1 ring-slate-200/70 dark:bg-background-dark dark:ring-slate-800';
const pill = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer border-none';

function Kpi({ icon, tone, value, label, hint }) {
  const shown = Math.round(useCountUp(Number(value) || 0));
  return (
    <div className={card}>
      <span className={`flex size-10 items-center justify-center rounded-2xl ${tone}`} aria-hidden="true">
        <span className="material-symbols-outlined text-xl">{icon}</span>
      </span>
      <p className="mt-3 font-display text-3xl font-extrabold tabular-nums text-ink dark:text-white" aria-hidden="true">{shown}</p>
      <p className="sr-only">{value}</p>
      <p className="text-sm font-semibold text-ink dark:text-slate-200">{label}</p>
      {hint && <p className="text-xs text-muted dark:text-slate-400">{hint}</p>}
    </div>
  );
}

function CardTitle({ children, action }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h3 className="font-display text-xl font-extrabold text-ink dark:text-white">{children}</h3>
      {action}
    </div>
  );
}

function ViewAll({ onClick, children = 'Ver todo' }) {
  return (
    <button type="button" onClick={onClick} className={`${pill} bg-slate-100 text-ink hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700`}>
      <span className="material-symbols-outlined text-sm" aria-hidden="true">north_east</span>
      {children}
    </button>
  );
}

const ALERT_LABEL = {
  three_complaints: 'Acumuló 3 o más denuncias',
  low_rating: 'Calificación por debajo de 3,0',
};

function AdminStats({
  userName, stats, pendingProfessionals, pendingClients, complaints, securityAlerts, jobs,
  pendingPortfolio, pendingExplorePosts, onNavigate, onReview, children,
}) {
  const openComplaints = complaints.filter(c => c.status === 'open');
  const openAlerts = securityAlerts.filter(a => a.status === 'open');
  // Lo urgente primero: alertas de seguridad y luego reclamos abiertos
  const attention = [
    ...openAlerts.map(a => ({ id: `a-${a.id}`, title: ALERT_LABEL[a.alert_type] || 'Alerta de seguridad', text: a.user_name || a.details, tab: 'security-alerts', icon: 'gpp_maybe' })),
    ...openComplaints.map(c => ({ id: `c-${c.id}`, title: c.reason || 'Reclamo', text: c.reported_name ? `Sobre ${c.reported_name}` : c.details, tab: 'complaints', icon: 'report' })),
  ];
  const today = new Date().toLocaleDateString('es-BO', { weekday: 'long', day: 'numeric', month: 'long' });
  const maxSpecialty = Math.max(1, ...(stats.specialtyStats || []).map(s => Number(s.count) || 0));

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Saludo y fecha */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl font-extrabold tracking-tight text-ink dark:text-white">
            Hola, {(userName || 'admin').split(' ')[0]}
          </h2>
          <p className="text-sm text-muted dark:text-slate-400">Así está SENN Fix hoy.</p>
        </div>
        <span className={`${pill} cursor-default bg-white text-ink ring-1 ring-slate-200 dark:bg-background-dark dark:text-slate-200 dark:ring-slate-800`}>
          <span className="material-symbols-outlined text-base" aria-hidden="true">calendar_today</span>
          <span className="first-letter:uppercase">{today}</span>
        </span>
      </div>

      {/* Números principales */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi icon="engineering" tone="bg-primary/10 text-primary dark:bg-teal-400/10 dark:text-teal-400" value={stats.userCounts?.professionals} label="Profesionales" hint={`${pendingProfessionals.length} por revisar`} />
        <Kpi icon="group" tone="bg-sky-100 text-sky-700 dark:bg-sky-400/10 dark:text-sky-300" value={stats.userCounts?.clients} label="Clientes" hint={pendingClients.length ? `${pendingClients.length} ${pendingClients.length === 1 ? 'menor' : 'menores'} por revisar` : 'Registrados'} />
        <Kpi icon="task_alt" tone="bg-emerald-100 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300" value={jobs.length} label="Trabajos" hint="Registrados en la plataforma" />
        <Kpi icon="report" tone="bg-rose-100 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300" value={openComplaints.length} label="Reclamos abiertos" hint={openAlerts.length ? `${openAlerts.length} ${openAlerts.length === 1 ? 'alerta' : 'alertas'} de seguridad` : 'Sin alertas'} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Profesionales por revisar */}
        <section className={`${card} lg:col-span-2`} aria-labelledby="por-revisar">
          <CardTitle action={pendingProfessionals.length > 0 && <ViewAll onClick={() => onNavigate('verifications')}>Ver todas ({pendingProfessionals.length})</ViewAll>}>
            <span id="por-revisar">Por revisar</span>
          </CardTitle>
          {pendingProfessionals.length === 0 ? (
            <p className="flex items-center gap-2 rounded-2xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-300">
              <span className="material-symbols-outlined" aria-hidden="true">verified</span>
              Todo al día: no hay profesionales esperando verificación.
            </p>
          ) : (
            <ul className="space-y-2">
              {pendingProfessionals.slice(0, 5).map(pro => (
                <li key={pro.id} className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/60">
                  <img loading="lazy" decoding="async" src={getAbsoluteImageUrl(pro.imageUrl)} onError={handleImageError} alt="" className="size-11 shrink-0 rounded-full object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-ink dark:text-slate-100">{pro.name}</p>
                    <p className="truncate text-sm text-muted dark:text-slate-400">{pro.specialty}</p>
                  </div>
                  <div className="hidden flex-wrap justify-end gap-1.5 sm:flex">
                    {pro.is_minor && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">Menor de edad</span>}
                    {pro.felcc_rejap_url && <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300">Antecedentes</span>}
                    {pro.has_store && <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-800 dark:bg-sky-400/15 dark:text-sky-300">Local físico</span>}
                  </div>
                  <button type="button" onClick={() => onReview(pro.id)} className={`${pill} shrink-0 bg-primary text-white hover:opacity-90 dark:bg-teal-400 dark:text-slate-900`}>
                    Revisar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Lo que necesita atención */}
        <section className={card} aria-labelledby="atencion">
          <CardTitle><span id="atencion">Atención inmediata</span></CardTitle>
          {attention.length === 0 ? (
            <p className="text-sm text-muted dark:text-slate-400">No hay alertas ni reclamos abiertos.</p>
          ) : (
            <ul className="space-y-2">
              {attention.slice(0, 4).map((item, i) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.tab)}
                    className={`flex w-full cursor-pointer items-start gap-3 rounded-2xl border-none p-3 text-left ${i === 0 ? 'bg-casco text-ink' : 'bg-slate-50 text-ink hover:bg-slate-100 dark:bg-slate-800/60 dark:text-slate-100 dark:hover:bg-slate-800'}`}
                  >
                    <span className="material-symbols-outlined mt-0.5 text-xl" aria-hidden="true">{item.icon}</span>
                    <span className="min-w-0">
                      <span className="block font-bold">{item.title}</span>
                      {item.text && <span className={`block truncate text-sm ${i === 0 ? 'text-ink/80' : 'text-muted dark:text-slate-400'}`}>{item.text}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Accesos rápidos a lo que espera una decisión */}
      <section className={card} aria-labelledby="acciones">
        <CardTitle><span id="acciones">Acciones rápidas</span></CardTitle>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { tab: 'portfolio-verifications', icon: 'photo_library', text: 'Fotos de trabajos', count: pendingPortfolio.length },
            { tab: 'explore-verifications', icon: 'explore', text: 'Publicaciones', count: pendingExplorePosts.length },
            { tab: 'complaints', icon: 'support_agent', text: 'Reclamos', count: openComplaints.length },
            { tab: 'chat', icon: 'forum', text: 'Mensajería' },
          ].map(action => (
            <button key={action.tab} type="button" onClick={() => onNavigate(action.tab)} className="flex cursor-pointer items-center gap-3 rounded-2xl border-none bg-slate-50 p-3 text-left text-ink transition-colors hover:bg-slate-100 dark:bg-slate-800/60 dark:text-slate-100 dark:hover:bg-slate-800">
              <span className="material-symbols-outlined text-primary dark:text-teal-400" aria-hidden="true">{action.icon}</span>
              <span className="flex-1 text-sm font-bold">{action.text}</span>
              {action.count > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-white dark:bg-teal-400 dark:text-slate-900">{action.count}</span>}
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Oficios con más profesionales */}
        <section className={card} aria-labelledby="oficios-stats">
          <CardTitle><span id="oficios-stats">Oficios</span></CardTitle>
          {!stats.specialtyStats?.length ? (
            <p className="text-sm text-muted dark:text-slate-400">Aún no hay profesionales registrados.</p>
          ) : (
            <ul className="max-h-72 space-y-3 overflow-y-auto pr-1">
              {stats.specialtyStats.map(spec => (
                <li key={spec.specialty}>
                  <div className="mb-1 flex justify-between gap-2 text-sm">
                    <span className="truncate font-semibold text-ink dark:text-slate-200">{spec.specialty || 'Sin especialidad'}</span>
                    <span className="font-bold tabular-nums text-muted dark:text-slate-400">{spec.count}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full rounded-full bg-primary dark:bg-teal-400" style={{ width: `${(Number(spec.count) / maxSpecialty) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Zonas donde más se pide */}
        <section className={card} aria-labelledby="zonas-busqueda">
          <CardTitle><span id="zonas-busqueda">Zonas más pedidas</span></CardTitle>
          {!stats.zoneSearchStats?.length ? (
            <p className="text-sm text-muted dark:text-slate-400">Aún no hay suficientes trabajos para mostrar zonas.</p>
          ) : (
            <ol className="space-y-3">
              {stats.zoneSearchStats.map((item, idx) => (
                <li key={item.zone} className="flex items-center gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary dark:bg-teal-400/10 dark:text-teal-400">{idx + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink dark:text-slate-200">{item.zone}</span>
                    <span className="block text-xs text-muted dark:text-slate-400">{item.count} {Number(item.count) === 1 ? 'pedido' : 'pedidos'}</span>
                  </span>
                  <span className="text-sm font-bold text-primary dark:text-teal-400">{item.percentage}%</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* Dónde están los profesionales */}
        <section className={card} aria-labelledby="zonas-pros">
          <CardTitle><span id="zonas-pros">Profesionales por zona</span></CardTitle>
          {!stats.clientZoneStats?.length ? (
            <p className="text-sm text-muted dark:text-slate-400">Aún no hay suficientes direcciones registradas.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {stats.clientZoneStats.map(item => (
                <li key={item.zone} className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1.5 text-sm dark:bg-slate-800/60">
                  <span className="material-symbols-outlined text-base text-primary dark:text-teal-400" aria-hidden="true">pin_drop</span>
                  <span className="font-semibold text-ink dark:text-slate-200">{item.zone}</span>
                  <span className="font-bold tabular-nums text-muted dark:text-slate-400">{item.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Mapa de profesionales (lo arma la página, que tiene los íconos de Leaflet) */}
      <section className={card} aria-labelledby="mapa-pros">
        <CardTitle><span id="mapa-pros">Dónde están los profesionales</span></CardTitle>
        <p className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted dark:text-slate-400">
          <span><span className="mr-1 inline-block size-2.5 rounded-full bg-green-600 align-middle" />En línea</span>
          <span><span className="mr-1 inline-block size-2.5 rounded-full bg-blue-600 align-middle" />Local o ubicación fija</span>
          <span><span className="mr-1 inline-block size-2.5 rounded-full bg-yellow-500 align-middle" />Sello de oro</span>
        </p>
        <div className="relative z-10 h-[400px] w-full overflow-hidden rounded-2xl">{children}</div>
      </section>
    </div>
  );
}

export default AdminStats;
