import { Hono } from 'hono';

/**
 * Punto de entrada de la API de FinTeam.
 *
 * En US-0.1 solo se valida el esqueleto y el pipeline de build. Las rutas de
 * negocio, la validación Zod, CORS y el manejo uniforme de errores llegan en
 * US-0.3.
 */
const app = new Hono();

app.get('/', (c) => c.json({ name: 'FinTeam API', version: '0.1.0' }));

export default app;
