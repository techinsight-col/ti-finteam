/**
 * Tokens de diseño compartidos por el Shell y los remotos.
 *
 * Se exportan como constantes TypeScript para poder usarlos en lógica (por
 * ejemplo, breakpoints de navegación) y como variables CSS en `tokens.css`.
 */

export const breakpoints = {
  mobile: 0,
  tablet: 768,
  desktop: 1024,
} as const;

export const designTokens = {
  color: {
    primary: '#0f766e',
    primaryContrast: '#ffffff',
    income: '#15803d',
    expense: '#b91c1c',
    surface: '#ffffff',
    background: '#f8fafc',
    text: '#0f172a',
    textMuted: '#475569',
  },
  spacing: {
    xs: '0.25rem',
    sm: '0.5rem',
    md: '1rem',
    lg: '1.5rem',
    xl: '2rem',
  },
  radius: {
    sm: '0.25rem',
    md: '0.5rem',
    lg: '1rem',
  },
} as const;

export type DesignTokens = typeof designTokens;
