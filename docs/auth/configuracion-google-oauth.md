# Configuración de Google OAuth y Supabase Auth (US-1.1)

FinTeam solo permite iniciar sesión con Google a través de Supabase Auth. El
registro con correo y contraseña está deshabilitado y cada entorno tiene su
propio cliente OAuth y su propio proyecto Supabase (ADR-014 y ADR-015). Esta
guía es el runbook para configurar y verificar DEV, PROD y el entorno local.

## Resumen de configuración

| Entorno | Proyecto Supabase                                  | Site URL                               | Redirect URLs permitidas                                              | Google                | Correo/contraseña |
| ------- | -------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------- | --------------------- | ----------------- |
| Local   | `supabase/config.jsonc` (`http://127.0.0.1:54321`) | `http://localhost:4200`                | `http://localhost:4200`                                               | Habilitado con `.env` | Deshabilitado     |
| DEV     | `finteam-dev` (`<ref-dev>.supabase.co`)            | `https://finteam-shell-dev.pages.dev`  | `https://finteam-shell-dev.pages.dev/**` y `http://localhost:4200/**` | Habilitado            | Deshabilitado     |
| PROD    | `finteam-prod` (`<ref-prod>.supabase.co`)          | `https://finteam-shell-prod.pages.dev` | `https://finteam-shell-prod.pages.dev/**`                             | Habilitado            | Deshabilitado     |

Reglas de las redirecciones:

- Solo se admiten orígenes del Shell de cada entorno y `localhost:4200` en DEV
  para desarrollo local. PROD no admite `localhost`.
- No se añaden orígenes de la API, de los remotos, de Workers (`*.workers.dev`)
  ni patrones comodín como `*` o `https://**`.
- Las rutas internas del Shell (por ejemplo `/invitar/:token`) quedan cubiertas
  por `/**` sin abrir el origen.

En el stack local, `supabase/config.jsonc` ya tiene `auth.email.enabled: false`,
`auth.external.google` habilitado y las URLs de redirección restringidas a
`http://localhost:4200`.

## 1. Clientes OAuth de Google

Cada entorno tiene su propio cliente para que una fuga o revocación de
credenciales no afecte a los demás. En Google Cloud Console (Google Auth
Platform → Clients / Credentials → Create credentials → OAuth client ID →
**Web application**):

| Cliente                                     | Authorized redirect URI                           |
| ------------------------------------------- | ------------------------------------------------- |
| `FinTeam DEV`                               | `https://<ref-dev>.supabase.co/auth/v1/callback`  |
| `FinTeam PROD`                              | `https://<ref-prod>.supabase.co/auth/v1/callback` |
| `FinTeam Local` (opcional, para desarrollo) | `http://127.0.0.1:54321/auth/v1/callback`         |

- Usa la pantalla de consentimiento externa con los scopes `openid`, `email` y
  `profile`. Mientras la app esté en pruebas, añade las cuentas de prueba que
  vayan a iniciar sesión.
- Guarda el **Client ID** y el **Client secret** de cada cliente en el gestor de
  contraseñas del equipo. Nunca se versionan en el repositorio ni se copian al
  frontend: viven en la configuración de Supabase Auth.

## 2. Supabase Auth en DEV y PROD

En el dashboard de cada proyecto (`finteam-dev` y `finteam-prod`):

1. **Authentication → Providers → Google**: habilita el proveedor e introduce
   el Client ID y el Client secret del cliente OAuth de ese entorno. Deja
   desactivada la opción de omitir la comprobación de nonce en entornos
   alojados.
2. **Authentication → Providers → Email**: deshabilita **Enable Email
   provider**. Esto bloquea registro e inicio de sesión con correo/contraseña,
   enlaces mágicos y códigos OTP por correo.
3. **Authentication → Sign In / Providers**: mantén habilitado **Allow new
   users to sign up** (las cuentas nuevas entran con Google) y desactiva
   proveedores anónimos, teléfono y cualquier otro distinto de Google.
4. **Authentication → URL Configuration**:
   - **Site URL**: el de la tabla de resumen (Shell de DEV o PROD).
   - **Redirect URLs**: solo las de la tabla. Borra las URLs de ejemplo y
     cualquier origen ajeno. En DEV añade también `http://localhost:4200/**`
     para pruebas locales contra el proyecto DEV; en PROD no.
5. **Authentication → Signing Keys / JWT Keys**: confirma que hay una clave
   asimétrica activa (ECC P-256 / ES256). No se usa el secreto JWT heredado para
   verificar tokens en la API (ver [ADR-018](../adr/ADR-018-firma-jwt-supabase-jwks.md)).
   Si Supabase pide rotarla, usa la rotación con clave en espera y no borres la
   anterior hasta que pasen los 60 minutos de vigencia de los tokens.

No hace falta añadir secretos nuevos a GitHub Actions ni a Wrangler: las
credenciales de Google solo se guardan en Supabase Auth.

## 3. Entorno local

1. Copia `.env.example` a `.env` si aún no lo tienes.
2. Rellena `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` y
   `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` con las credenciales del cliente
   `FinTeam Local`. `supabase/config.jsonc` las inyecta con `env(...)`; si no
   están definidas el stack arranca, pero el botón de Google no completará el
   flujo.
3. Ejecuta `pnpm db:start` y abre <http://localhost:4200>. El callback local de
   Supabase es `http://127.0.0.1:54321/auth/v1/callback`. Si
   `FT_SUPABASE_ANON_KEY` no está configurada, la pantalla de login avisa al
   pulsar «Continuar con Google» en lugar de redirigir.

## 4. Verificación

### Automática (perfil público de Auth)

El script lee `supabase/config.jsonc` por defecto y también puede comprobar un
proyecto remoto usando la URL pública y la clave `anon` (nunca imprime la
clave):

```bash
# Configuración local (también corre en CI)
pnpm verify:auth

# Proyecto remoto (DEV o PROD). Copia la URL y la clave anon del entorno
# de GitHub o del dashboard de Supabase.
node scripts/verify-auth-config.mjs --remote \
  --url "https://<project-ref>.supabase.co" \
  --anon-key "<FT_SUPABASE_ANON_KEY>"
```

La comprobación remota falla si Google no está habilitado, si el proveedor de
correo sigue activo, si `disable_signup` está activado o si el JWKS no contiene
una clave ES256 válida. La lista exacta de Redirect URLs y el Site URL no se
exponen por la API pública: revísalos a mano en el dashboard.

### Manual en DEV y PROD (inicio de sesión)

El flujo se prueba desde la pantalla de login del Shell (US-1.3):

1. Abre el Shell del entorno y entra a una ruta protegida (por ejemplo
   `/dashboard`): sin sesión activa el guard redirige a `/login`.
2. Pulsa **Continuar con Google** y completa el flujo. Al volver, el Shell
   canjea el código con PKCE, limpia la URL y te deja en la ruta pedida.
3. Recarga o reabre la PWA: la sesión se recupera sin pedir login.
4. Cierra sesión desde el encabezado: se borra la sesión local y el equipo
   activo guardado, y vuelves a `/login`.

Para depurar el cliente OAuth de un entorno sin la pantalla sigue siendo útil
abrir la URL de autorización directamente:

```text
https://<project-ref>.supabase.co/auth/v1/authorize?provider=google&redirect_to=https%3A%2F%2Ffinteam-shell-<dev|prod>.pages.dev
```

Checklist por entorno:

- [ ] «Continuar con Google» redirige a la pantalla de cuentas de Google del
      cliente OAuth correcto y, tras aceptar, vuelve al Shell del entorno sin
      tokens ni códigos visibles en la URL.
- [ ] Cancelar en Google devuelve a `/login` con un mensaje claro y permite
      reintentar.
- [ ] Con sesión activa, recargar o reabrir la PWA restaura la sesión sin
      pedir login; si la renovación del token falla, vuelve a `/login`.
- [ ] Cerrar sesión borra la sesión local y el equipo activo guardado, y
      vuelve a `/login`.
- [ ] `https://<project-ref>.supabase.co/auth/v1/settings` con la clave `anon`
      devuelve `"google":true` y `"email":false` (lo valida el script).
- [ ] Intentar un registro con correo y contraseña
      (`POST /auth/v1/signup` con correo y contraseña) es rechazado porque el
      proveedor de correo está deshabilitado.
- [ ] En el dashboard, **Redirect URLs** solo contiene las URLs permitidas de
      la tabla y **Site URL** corresponde al Shell del entorno.
- [ ] El JWKS contiene una clave ES256 y la API no tiene configurado ningún
      secreto JWT simétrico.
- [ ] Ningún log del Worker ni del navegador registra el JWT; el Shell limpia
      los parámetros (`code`, `error`) de la URL tras el callback.
