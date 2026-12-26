# ADR-011 — Native Federation para micro frontends

- **Estado:** Aceptada
- **Fecha:** 2026-12-25
- **Contexto:** US-0.5 (federación Shell + remotos), MVP 0.

## Contexto

El MVP 0 necesita un Shell Angular que cargue de forma independiente dos
remotos (`mfe-dashboard` y `mfe-movimientos`) desplegados por separado, sin
recompilar el Shell cuando cambia un remoto. Angular y RxJS deben compartirse
como singletons compatibles y sin copias duplicadas en los bundles.

Las opciones consideradas fueron:

1. **Native Federation** (`@angular-architects/native-federation`), basada en
   estándares del navegador (import maps y un `remoteEntry.json` propio) y en
   el builder de esbuild de Angular.
2. **Module Federation** (webpack o `@module-federation/enhanced`), que requiere
   mantener webpack o un builder distinto al de Angular 22.

## Decisión

Usar **Native Federation**.

- El Shell y los remotos exponen y consumen módulos mediante import maps y
  `remoteEntry.json`; la URL de cada remoto llega por variable de entorno
  (`FT_REMOTE_DASHBOARD_URL`, `FT_REMOTE_MOVIMIENTOS_URL`) y se materializa en
  un `config.json` servido con el Shell, por lo que cambiarla no requiere
  recompilar el Shell.
- Cada remoto se carga de forma perezosa al navegar a su ruta, con un límite
  de tiempo y un estado de error con botón de reintento en el Shell.
- `@angular/core`, `rxjs` y el cliente HTTP compartido
  (`@finteam/http-client`) se declaran como `shared` singleton con
  `strictVersion: true`; se verifica en el bundle que no haya copias duplicadas.
  El Shell configura `HttpClient` con el interceptor de errores y publica la URL
  de la API en `config.json`; los remotos consumen el mismo `ApiClient`.
- Se usa el builder de Angular 22 (`@angular/build`), por lo que no se añade
  webpack al monorepo.
- Antes de cerrar US-0.5 se comprueba que la versión de
  `@angular-architects/native-federation` soporta Angular 22. Si no lo hiciera,
  se revisa esta ADR antes de adoptar una alternativa.

## Alternativas consideradas

1. **Module Federation con webpack.** Es la opción más extendida, pero obliga a
   usar el builder de webpack en un proyecto Angular 22 basado en esbuild y
   añade configuración y dependencias que el monorepo no necesita.
2. **Carga de remotos con iframes o Web Components.** Descartada porque el
   requisito es compartir Angular y RxJS como singletons y mantener una
   experiencia integrada de navegación y estado.

## Consecuencias

- Los manifiestos de federación (`remoteEntry.json`) son críticos para el
  service worker: deben servirse con estrategia de red primero o revalidación
  para que un despliegue de un remoto se vea sin reinstalar la app (US-0.7).
- Los remotos deben desplegarse de forma independiente y compartir el mismo
  rango de versiones de Angular y RxJS; una incompatibilidad se detecta en
  tiempo de carga y debe quedar cubierta por las pruebas e2e de US-0.5.
- El Shell expone un fallback de remoto caído, de modo que un despliegue o una
  caída de un remoto no rompe el resto de la aplicación.
- Hay que vigilar el tamaño del bundle y el tiempo de carga de cada remoto para
  la línea base de métricas de US-0.10.
