import React from 'react';
import { Link } from 'react-router-dom';

// Botón "Ver mapa" con un mapa que se despliega detrás del texto (estilos en index.css: .mapbtn*)
function MapButton({ to = '/map', children }) {
  return (
    <div className="mapbtn-wrap">
      {/* Filtro que dibuja el relieve de la tierra en el mapa */}
      <svg height="0" width="0" aria-hidden="true" focusable="false" className="absolute">
        <filter id="senn-map-land">
          <feTurbulence result="turb" numOctaves="7" baseFrequency="0.006" type="fractalNoise" />
          <feDisplacementMap yChannelSelector="G" xChannelSelector="R" scale="700" in="SourceGraphic" in2="turb" />
        </filter>
      </svg>
      <Link to={to} className="mapbtn">{children}</Link>
      <div className="mapbtn-pin" aria-hidden="true" />
      <div className="mapbtn-map" aria-hidden="true">
        <div className="mapbtn-fold" />
        <div className="mapbtn-fold" />
        <div className="mapbtn-fold" />
        <div className="mapbtn-fold" />
      </div>
    </div>
  );
}

export default MapButton;
