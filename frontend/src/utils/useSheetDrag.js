import { useRef } from 'react';

// Hoja que sube desde abajo (celular): arrastrarla hacia abajo más de 110 px la cierra; si no, vuelve a su lugar.
// Devuelve la ref del panel y los eventos táctiles para la zona de arrastre (la barrita y lo que esté arriba).
export function useSheetDrag(onClose) {
  const panelRef = useRef(null);
  const startY = useRef(null);

  const onTouchStart = (e) => {
    startY.current = e.touches[0].clientY;
    if (panelRef.current) panelRef.current.style.transition = 'none';
  };
  const onTouchMove = (e) => {
    if (startY.current === null || !panelRef.current) return;
    const dy = Math.max(0, e.touches[0].clientY - startY.current);
    panelRef.current.style.transform = `translateY(${dy}px)`;
  };
  const onTouchEnd = (e) => {
    if (startY.current === null || !panelRef.current) return;
    const dy = Math.max(0, e.changedTouches[0].clientY - startY.current);
    startY.current = null;
    const panel = panelRef.current;
    panel.style.transition = 'transform 0.2s ease-out';
    if (dy > 110) {
      panel.style.transform = 'translateY(100%)';
      setTimeout(onClose, 180);
    } else {
      panel.style.transform = '';
    }
  };

  return { panelRef, dragProps: { onTouchStart, onTouchMove, onTouchEnd } };
}
