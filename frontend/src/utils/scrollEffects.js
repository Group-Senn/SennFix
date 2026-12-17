// Efectos ligados al scroll, con un listener pasivo y un solo IntersectionObserver para toda la app:
// - <html data-scrolled> cuando se bajó más de 8 px (la cabecera se vuelve más sólida y gana sombra)
// - [data-reveal]: el elemento aparece con un fundido al entrar en pantalla (ver index.css)
export function installScrollEffects() {
  const root = document.documentElement;
  const onScroll = () => root.toggleAttribute('data-scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Sin observer o con "reducir movimiento" no se oculta nada: todo queda visible desde el inicio
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.classList.add('reveal-on');

  // data-revealed es un atributo que React no maneja: sobrevive a los re-renders (una clase se borraría)
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.setAttribute('data-revealed', '');
      io.unobserve(e.target);
    }
  }, { rootMargin: '0px 0px -8% 0px' });

  let queued = false;
  const scan = () => {
    queued = false;
    document.querySelectorAll('[data-reveal]:not([data-revealed])').forEach((el) => io.observe(el));
  };
  // Las pantallas se montan al navegar: se buscan elementos nuevos a lo sumo una vez por frame
  new MutationObserver(() => {
    if (!queued) { queued = true; requestAnimationFrame(scan); }
  }).observe(document.body, { childList: true, subtree: true });
  scan();
}
