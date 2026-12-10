// Verde monte (matiz del logo) en lugar del teal neón; también cubre los "informativos" (sky, blue, indigo)
const teal = {
  50: "#F2FCFB", 100: "#D4F8F4", 200: "#ACF1E9", 300: "#82E4DA", 350: "#72D9CF",
  400: "#63CEC4", 450: "#54C1B7", 455: "#54C1B7", 500: "#51B2AA", 600: "#418F88",
  700: "#35726D", 750: "#306662", 800: "#2B5B57", 900: "#254C48", 950: "#122E2B",
};
// Éxito: verde "disponible" #1A7F4B. 400 = texto en oscuro (7:1), 500 = fondo con texto blanco (4,6:1)
const green = {
  50: "#EEF8F2", 100: "#D5EFDF", 200: "#B2E2C4", 300: "#8FD1A9", 400: "#4FB37A", 500: "#1E8550",
  600: "#1A7F4B", 700: "#146A3E", 800: "#0F5530", 900: "#0B4025", 950: "#062616",
};
// Error: #BA1A1A. 400 = texto en oscuro (6,7:1), 500 = fondo con texto blanco (5,3:1)
const red = {
  50: "#FDF0EF", 100: "#FADBD8", 200: "#F6BDB7", 300: "#F2A29B", 400: "#F07A70", 500: "#CC2B25",
  600: "#BA1A1A", 650: "#A81616", 700: "#93000A", 800: "#7A0009", 900: "#5C0207", 950: "#3B0204",
};
// Aviso: amarillo casco #F2B33D. 600 en adelante sirven como texto sobre fondo claro
const casco = {
  50: "#FEF8EB", 100: "#FDEFCF", 200: "#FAE0A8", 300: "#F7D184", 400: "#F4C25F", 500: "#F2B33D",
  600: "#96650A", 700: "#8A5A05", 800: "#6B4705", 900: "#4A3104", 950: "#2B1C02",
};

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        // Paleta SENN "credencial de oficio": Monte (marca), Superficie mineral, Casco (acento)
        "primary": "#043F3B",
        "on-primary": "#ffffff",
        "primary-container": "#2F6E63",
        "on-primary-container": "#F4F6F3",
        "inverse-primary": "#53A599",
        
        "secondary": "#2F6E63",
        "on-secondary": "#ffffff",
        "secondary-container": "#53A599",
        "on-secondary-container": "#043F3B",
        
        "tertiary": "#3c2300",
        "on-tertiary": "#ffffff",
        "tertiary-container": "#5a3700",
        "on-tertiary-container": "#ec9700",
        
        "background": "#F4F6F3",
        "on-background": "#17201D",
        
        "surface": "#F4F6F3",
        "surface-dim": "#97A29C",
        "surface-bright": "#F4F6F3",
        "surface-container-lowest": "#ffffff",
        "surface-container-low": "#EEF2EF",
        "surface-container": "#E8EDE9",
        "surface-container-high": "#E1E7E3",
        "surface-container-highest": "#DAE1DC",
        "on-surface": "#17201D",
        // Texto secundario sólido: 6.0:1 sobre la superficie (antes #97A29C, 2.6:1)
        "on-surface-variant": "#52615C",
        "inverse-surface": "#1F2C26",
        "inverse-on-surface": "#E8EEEB",
        
        "outline": "#97A29C",
        "outline-variant": "#97A29C",
        "surface-tint": "#53A599",
        
        "error": "#ba1a1a",
        "on-error": "#ffffff",
        "error-container": "#ffdad6",
        "on-error-container": "#93000a",
        
        // Legacy background colors mapped to the new SENN Design System colors
        "background-light": "#F4F6F3",
        "background-dark": "#0F1614",

        // Texto principal y secundario. "muted" cambia sola en modo oscuro (variable en index.css)
        "ink": "#17201D",
        "muted": "rgb(var(--color-muted) / <alpha-value>)",
        // Amarillo casco: único acento, solo para "disponible ahora" y la acción principal (texto Monte encima: 6.4:1)
        "casco": "#F2B33D",
        "available": "#1A7F4B",

        // Grises con matiz mineral (verdoso) en lugar del slate azulado: misma luminosidad, mismos contrastes.
        // Incluye 350/450/455/650/750/850, que el código ya usaba y antes no existían.
        "slate": {
          50: "#F8FBF9", 100: "#F1F6F3", 200: "#E0EAE5", 300: "#C9D8D1", 350: "#AFBFB7",
          400: "#96A69E", 450: "#7B8982", 455: "#7B8982", 500: "#616D67", 600: "#495851",
          650: "#3F4E47", 700: "#36443D", 750: "#2A3831", 800: "#1F2C26", 850: "#16231D",
          900: "#0E1B15", 950: "#010A05",
        },
        // Verde monte (matiz del logo) en lugar del teal neón
        "teal": teal,
        // green-600 por defecto da 3.3:1 en blanco (fallaba en los requisitos de contraseña)
        // Estados con colores de la marca: las familias estándar de Tailwind se reemplazan para que
        // ningún componente use un verde, amarillo o azul ajeno a SENN Fix.
        "green": green, "emerald": teal,
        "red": red, "rose": red,
        "amber": casco, "yellow": casco,
        "sky": teal, "blue": teal, "indigo": teal,
      },
      fontFamily: {
        // Archivo (sans de rótulo) solo para titulares; Inter para todo lo demás
        "display": ["Archivo", "Inter", "system-ui", "sans-serif"],
        "sans": ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"]
      },
      borderRadius: {
        "sm": "0.25rem",
        "DEFAULT": "0.5rem",
        "md": "0.75rem",
        "lg": "1rem",
        "xl": "1.5rem",
        "full": "9999px"
      },
      spacing: {
        "gutter": "16px",
        "section-gap": "48px",
      }
    },
  },
  plugins: [],
}
