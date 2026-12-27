# ADR-018 — Firma asimétrica de JWT de Supabase y verificación con JWKS en Workers

- **Estado:** Aceptada
- **Fecha:** 2026-12-27
- **Contexto:** US-1.1 (firma de JWT del proyecto), US-1.4 (validación de JWT en la API) y US-1.17 (suite de aislamiento y seguridad), MVP 1.

## Contexto

Supabase Auth emite un JWT de acceso en cada inicio de sesión con Google. La API
de FinTeam debe validar ese token en Cloudflare Workers sin consultar Supabase
en cada petición y sin depender de un secreto compartido que pueda filtrarse o
quedar obsoleto.

Supabase permite dos modos de firma:

1. **Secreto compartido heredado (HS256).** Todos los tokens se firman y
   verifican con el `JWT Secret` del proyecto. Para verificarlos en Workers
   habría que distribuir ese secreto como variable de la API y rotarlo a mano
   coordinando todos los despliegues.
2. **Claves de firma asimétricas (JWKS).** Supabase firma con una clave privada
   (ECC P-256 / ES256 o RSA) y publica las claves públicas en
   `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`. La API
   solo necesita la clave pública y puede rotar claves sin compartir secretos.

La verificación del JWT en Workers consume CPU del plan gratuito (meta de
US-1.4: 3 ms o menos por petición autenticada) y el plan gratuito de Supabase
limita los subrequests, por lo que el diseño no puede depender de una llamada
de red por petición.

## Decisión

- **Usar el modo asimétrico con JWKS en DEV y PROD**, con algoritmo **ES256
  (ECDSA P-256)** como clave activa. El `JWT Secret` heredado no se usa para
  verificar tokens de la API ni se configura en el Worker (`SUPABASE_JWT_SECRET`
  no existe en el entorno de la API).
- La API verificará los tokens de forma **stateless** con la Web Crypto API de
  Workers (US-1.4):
  - Descargar el JWKS una vez por aislado desde
    `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` y
    cachearlo en memoria con TTL.
  - Resolver la clave pública por el `kid` de la cabecera del JWT.
  - Si llega un `kid` desconocido, recargar el JWKS una sola vez con un
    enfriamiento para evitar abuso; si sigue sin existir, responder 401.
  - Aceptar solo `alg: ES256` con `kty: EC` y `crv: P-256`; rechazar `alg:
none`, HS256/HS384/HS512 y claves simétricas (`kty: oct`).
  - Validar `iss` igual a `${SUPABASE_URL}/auth/v1`, `aud` igual a
    `authenticated`, `exp`, `nbf` (si existe), `sub` no vacío y `kid`
    presente. El correo verificado de Google (`email_verified`) se exige en
    las operaciones de invitación (US-1.12) y no se asume por el mero hecho de
    tener un JWT válido.
  - Nunca registrar el JWT ni la cabecera `Authorization` en logs, errores o
    trazas.
- **Rotación de claves:** se usa la rotación de claves de firma de Supabase
  (clave nueva como activa y la anterior en espera hasta que expiren los tokens
  ya emitidos). La API descubre la clave nueva por su `kid` sin recompilar ni
  redesplegar. No se borra una clave anterior antes de `jwt_expiry` (1 hora).
- **Entorno local:** el stack local de Supabase CLI emite por defecto una clave
  ES256 publicada en `http://127.0.0.1:54321/auth/v1/.well-known/jwks.json`, de
  modo que las pruebas locales usan el mismo camino de verificación que DEV y
  PROD (se comprobó el 2026-12-27).
- **Verificación del modo contratado:** ambos proyectos en DEV y PROD exponen
  una clave pública ES256 en `/auth/v1/.well-known/jwks.json` (comprobado el
  2026-12-27). El script `pnpm verify:auth --remote ...` (ver
  `docs/auth/configuracion-google-oauth.md`) falla si el JWKS no contiene una
  clave ES256 válida.

## Alternativas consideradas

1. **Secreto compartido HS256.** Es más simple de implementar, pero obliga a
   guardar el `JWT Secret` en Wrangler y en cada entorno, a rotarlo de forma
   coordinada y a asumir que una fuga del secreto permite falsificar cualquier
   token. Además, Supabase lo considera el modo heredado.
2. **Validar el token llamando a `GET /auth/v1/user` en cada petición.** Añade
   una llamada de red por petición (subrequest y latencia), agota el límite
   gratuito de subrequests y hace inviable la meta de CPU.
3. **Decodificar el JWT sin verificar la firma.** No cumple el requisito de
   seguridad: cualquiera podría fabricar un token con otro `sub`.

## Consecuencias

- La API no guarda ningún secreto de firma de Supabase; solo necesita
  `SUPABASE_URL` y `SUPABASE_JWT_ISSUER` (públicos) para verificar tokens.
- La primera petición de cada aislado descarga el JWKS; las siguientes lo
  resuelven desde memoria. El coste de CPU de la verificación se medirá en
  Workers Logs desde US-1.4 y se registrará en la línea base del MVP.
- La rotación de claves en Supabase es un procedimiento del dashboard; si se
  elimina una clave antes de que expiren los tokens emitidos, esas sesiones
  reciben 401 y deben volver a iniciar sesión.
- Las pruebas unitarias de US-1.4 deben cubrir token válido, expirado, firma
  alterada, `aud` incorrecta, `kid` desconocido, `alg` no permitido y `sub`
  ausente usando un JWKS de prueba con ES256.
- El script de verificación de US-1.1 (`scripts/verify-auth-config.mjs`)
  comprueba que el JWKS remoto use ES256; si en el futuro se necesita otro
  algoritmo, se actualiza esta ADR y el verificador a la vez.
