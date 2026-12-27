# FinTeam — MVP 1: Autenticación y equipos — Brief y User Stories

**Versión:** 0.2 | **Fecha:** 2026-12-26 | **Depende de:** PRD v0.3 y MVP 0 completado | **Estado:** Listo para planificar

## 1. Brief

**Objetivo.** Que una persona pueda entrar con Google, crear un equipo, invitar a otras por enlace y administrar integrantes y roles, con el aislamiento entre equipos demostrado con pruebas automáticas. Es la base de seguridad de todo lo que viene después.

**Criterio de aceptación global.** Con dos cuentas de Google distintas, en DEV: la cuenta A crea un equipo, invita a la cuenta B, B acepta con el enlace, A cambia el rol de B, B abandona el equipo y A lo cierra. Ninguna de las dos cuentas puede leer ni modificar datos de un equipo ajeno, ni por la API ni consultando Supabase directamente con su JWT.

**Dentro del alcance**

- Google OAuth con Supabase Auth; sesión persistente en la PWA.
- Validación de JWT en la API y acceso a datos con el JWT del usuario (ADR-005).
- Tablas `Usuarios`, `Equipos`, `IntegrantesEquipo`, `Invitaciones`, con RLS y funciones que protegen las invariantes.
- Crear, listar, renombrar y cerrar equipos; equipo activo en el Shell.
- Invitaciones por enlace: generar, listar, cancelar, consultar, aceptar y rechazar (ADR-008).
- Integrantes: listar, cambiar rol, retirar, abandonar.
- Nuevo remoto `mfe-equipo` (pestaña Equipo), que es el tercer remoto de la prueba de micro frontends.
- Suite automática de aislamiento y seguridad, y Cron Trigger único de latido contra la pausa de Supabase (P-1.5).

**Fuera del alcance:** categorías, movimientos, recurrencias, notificaciones, saldo de apertura, configuración de recordatorios, reapertura de equipos cerrados, eliminación de cuenta.

**Decisiones técnicas que se cierran como ADR en este MVP**

- Modo de firma de JWT del proyecto Supabase (asimétrico con JWKS o secreto compartido) y forma de verificarlo en Workers.
- Funciones SQL (RPC) como único camino de escritura para membresías e invitaciones, para que las invariantes no dependan solo de la API.
- Límites por usuario y por equipo (P-1.2).
- Confirmación de ADR-005 (RLS con el JWT del usuario) y de ADR-008 (invitación por enlace).

**Decisiones tomadas (confirmadas el 2026-12-26)**

| Id | Tema | Decisión |
| --- | --- | --- |
| P-1.1 | Vigencia de la invitación | 7 días |
| P-1.2 | Límites (protegen la capa gratuita y evitan abuso) | 5 equipos activos creados por usuario; 20 integrantes activos más invitaciones pendientes por equipo |
| P-1.3 | Categorías | No se crean en este MVP. El MVP 2 trae las plantillas y completa los equipos ya existentes |
| P-1.4 | Comparación de correos | Exacta, en minúsculas, exigiendo correo verificado por Google. No se normalizan puntos ni alias con `+` |
| P-1.5 | Pausa de Supabase por inactividad | Se crea desde este MVP el Cron Trigger único con una consulta ligera de latido (US-1.18); en el MVP 4 se amplía a las tareas reales |
| P-1.6 | Equipo cerrado | No se puede reabrir en este MVP |

**Riesgos**

- El flujo OAuth de Google dentro de la PWA instalada en Android puede comportarse distinto al del navegador. Probarlo pronto en un dispositivo real.
- La verificación del JWT en cada petición consume CPU, que en el plan gratuito de Workers es muy limitada. Medirlo desde la primera story.
- Funciones `SECURITY DEFINER` mal escritas pueden saltarse RLS. Se mitigan con una regla estándar y una prueba que las audita.
- Condiciones de carrera al degradar o retirar administradores (el equipo no puede quedar sin administrador).
- El token de invitación puede filtrarse por logs o cabeceras de referencia.
- El proyecto DEV de Supabase puede pausarse por inactividad; se mitiga con el cron de latido (P-1.5, US-1.18).

**Métricas de aprendizaje (MVP 0 + esta iteración).** Tamaño de bundle, tiempo de build y de carga con tres remotos, dependencias compartidas, fricción al compartir sesión y equipo activo entre remotos. Además, CPU por petición (p50 y p95) de los endpoints de este MVP, medida en Workers Logs; sirve de línea base para la decisión sobre Durable Objects del MVP 5.

## 2. Definición de terminado

Se aplica la del MVP 0, más:

- Casos de la suite de aislamiento (US-1.17) añadidos para cada tabla, función o endpoint nuevo.
- Toda función SQL nueva cumple la regla de la sección 3.2.
- Ningún log contiene JWT ni tokens de invitación.
- Cada endpoint nuevo tiene medida de CPU registrada.

## 3. Modelo de datos y seguridad

### 3.1. Tablas

Convenciones del PRD: `Id` UUID, fechas de auditoría en todas las tablas, restricciones por `CHECK` y claves foráneas.

**Usuarios**: Id (= `auth.users.id`), Nombre, Email, Avatar.

**Equipos**: Id, Nombre, CreadoPor, Estado (`ACTIVO`/`CERRADO`). Las columnas de saldo de apertura y de recordatorios se añaden en los MVP 3 y 5.

**IntegrantesEquipo**: Id, EquipoId, UsuarioId, Rol (`ADMIN`/`INTEGRANTE`), Estado (`ACTIVO`/`RETIRADO`), FechaIngreso, FechaRetiro (nulo). `UNIQUE (EquipoId, UsuarioId)`: al volver a entrar se reactiva la fila, no se duplica.

**Invitaciones**: Id, EquipoId, Email (minúsculas), InvitadoPor, TokenHash (único, SHA-256), Estado (`PENDIENTE`/`ACEPTADA`/`RECHAZADA`/`EXPIRADA`/`CANCELADA`), FechaExpiracion, FechaRespuesta (nulo). Índice único parcial `(EquipoId, Email) WHERE Estado = 'PENDIENTE'`.

### 3.2. Funciones SQL (RPC)

Todas son `SECURITY DEFINER`, con `search_path` vacío y nombres calificados, `EXECUTE` revocado a `PUBLIC` y concedido solo a `authenticated` (salvo `consultar_invitacion`, que también se concede a `anon`). Todas leen la identidad de `auth.uid()` y nunca de un parámetro.

| Función | Qué hace |
| --- | --- |
| `crear_equipo(nombre)` | Crea el equipo y la membresía ADMIN en una transacción; valida límites |
| `renombrar_equipo`, `cerrar_equipo` | Solo ADMIN; cerrar cancela las invitaciones pendientes |
| `crear_invitacion(equipo, email, token_hash, expira)` | Solo ADMIN; marca como EXPIRADA las pendientes vencidas del mismo correo antes de insertar |
| `cancelar_invitacion(id)` | Solo ADMIN; solo desde PENDIENTE |
| `consultar_invitacion(token_hash)` | Devuelve solo datos mínimos (equipo, invitador, correo enmascarado, estado) |
| `aceptar_invitacion(token_hash)`, `rechazar_invitacion(token_hash)` | Comparan el correo del JWT (verificado) con el de la invitación; idempotentes |
| `cambiar_rol`, `retirar_integrante`, `abandonar_equipo` | Respetan la invariante de abajo |

**Invariante:** todo equipo ACTIVO tiene al menos un ADMIN activo. Cada función que puede romperla bloquea la fila del equipo (`FOR UPDATE`) antes de comprobarla, para que dos operaciones simultáneas no la violen.

### 3.3. RLS

Todas las tablas tienen RLS activo. Se usan funciones auxiliares `es_integrante(equipo)` y `es_admin(equipo)` (`STABLE`, `SECURITY DEFINER`) para evitar políticas recursivas, y las políticas usan `(select auth.uid())` para que se evalúe una sola vez por consulta.

| Tabla | Lectura | Escritura directa |
| --- | --- | --- |
| Usuarios | Su propio perfil y el de quienes comparten equipo con él | Solo su nombre y avatar; el alta es por trigger |
| Equipos | Integrantes activos | Ninguna (solo funciones) |
| IntegrantesEquipo | Integrantes activos del mismo equipo | Ninguna (solo funciones) |
| Invitaciones | Administradores del equipo | Ninguna (solo funciones) |

El rol `anon` no tiene acceso a ninguna tabla. Las reglas críticas viven en la base de datos, no solo en la API, de modo que una llamada directa a PostgREST con un JWT válido tampoco puede saltárselas.

## 4. Contratos de API

Se mantienen las rutas del PRD v0.3. Errores en `application/problem+json` con `requestId` y un código de dominio. Un usuario que no es integrante recibe 404, no 403, para no revelar que el equipo existe.

| Método y ruta | Quién | Respuestas |
| --- | --- | --- |
| `GET /me` | Autenticado | 200, 401 |
| `GET /me/teams` | Autenticado | 200 (equipos ACTIVOS con mi rol) |
| `POST /teams` | Autenticado | 201, 400, 409 `limite_equipos` |
| `GET /teams/:id` | Integrante | 200, 404 |
| `PATCH /teams/:id` (nombre o estado `CERRADO`) | Admin | 200, 400, 403, 409 `equipo_cerrado` |
| `GET /teams/:id/members` | Integrante | 200, 404 |
| `PATCH /teams/:id/members/:userId` (rol) | Admin | 200, 400, 403, 404, 409 `ultimo_administrador` |
| `DELETE /teams/:id/members/:userId` | Admin (retirar) o el propio usuario (abandonar) | 204, 403, 404, 409 `ultimo_administrador` |
| `GET /teams/:id/invitations` | Admin | 200, 403, 404 |
| `POST /teams/:id/invitations` | Admin | 201 (incluye el enlace, una sola vez), 400, 403, 409 `ya_es_integrante` / `invitacion_pendiente` / `limite_integrantes` |
| `DELETE /teams/:id/invitations/:invId` | Admin | 204, 403, 404, 409 |
| `GET /invitations/:token` | Público | 200, 404, 410 |
| `POST /invitations/:token/accept` | Autenticado | 200, 403 `correo_no_coincide`, 404, 409, 410 |
| `POST /invitations/:token/reject` | Autenticado | 200, 404, 410 |

## 5. User stories

### US-1.1 Configurar Google OAuth y Supabase Auth

**Como** desarrollador **quiero** Google OAuth configurado en DEV y PROD **para** poder autenticar usuarios.

- **Dado** DEV y PROD, **entonces** cada uno tiene su cliente OAuth de Google y su proveedor Google habilitado en Supabase Auth.
- **Dado** la lista de URLs de redirección, **entonces** solo contiene los orígenes del Shell de cada entorno y `localhost` para desarrollo.
- **Dado** el registro con correo y contraseña, **entonces** está deshabilitado.
- **Dado** el modo de firma de JWT del proyecto, **entonces** queda documentado y decidido en un ADR.

**Pruebas:** inicio de sesión manual en DEV y PROD. **Depende de:** MVP 0 (US-0.2, US-0.8).

### US-1.2 Perfil de usuario

**Como** usuario **quiero** que mi nombre y foto de Google aparezcan en la app **para** que los demás integrantes me reconozcan.

Migración: tabla `Usuarios`, trigger sobre `auth.users`, RLS.

- **Dado** un usuario que entra por primera vez, **entonces** se crea su fila con nombre, correo y avatar de Google.
- **Dado** un usuario existente, **cuando** inicia sesión, **entonces** nombre y avatar se actualizan si cambiaron en Google.
- **Dado** RLS, **entonces** un usuario solo lee su perfil y los de quienes comparten equipo con él, y no puede modificar el de otros ni insertar filas directamente.

**Pruebas:** SQL (trigger y políticas). **Depende de:** US-1.1.

### US-1.3 Iniciar y cerrar sesión (Shell)

**Como** usuario **quiero** entrar con mi cuenta de Google **para** acceder a mis equipos.

- **Dado** un visitante sin sesión, **cuando** abre una ruta protegida, **entonces** va al login y, tras entrar, vuelve a esa ruta.
- **Dado** el login, **cuando** pulsa «Continuar con Google» y completa el flujo, **entonces** queda con sesión iniciada.
- **Dado** que cancela en Google o falla el flujo, **entonces** ve un mensaje claro y puede reintentar.
- **Dado** una sesión activa, **cuando** recarga o reabre la PWA, **entonces** la sesión se recupera sin pedir login.
- **Dado** el cierre de sesión, **entonces** se borra la sesión local y el equipo activo guardado, y vuelve al login.
- **Dado** un token por vencer, **entonces** se renueva en segundo plano; si no es posible, vuelve al login.

**Validaciones:** estados de carga; sin tokens visibles en la URL tras el login. **Pruebas:** e2e con sesión simulada; manual en la PWA instalada en Android. **Depende de:** US-1.1, MVP 0 (Shell).

### US-1.4 Validación de JWT y `GET /me`

**Como** desarrollador **quiero** que la API identifique al usuario en cada petición **para** proteger todos los endpoints.

- **Dado** una petición sin token o con firma inválida, **entonces** responde 401 con `requestId`.
- **Dado** un token expirado, **entonces** responde 401 con código `token_expirado`.
- **Dado** un token válido, **cuando** llamo `GET /me`, **entonces** recibo 200 con id, nombre, correo y avatar (`MeResponse` en `packages/contracts`).
- **Dado** la clave de verificación, **entonces** se obtiene una vez, se cachea en el aislado y se recarga si llega un `kid` desconocido.
- **Dado** cada petición autenticada, **entonces** el CPU de la autenticación se mide en Workers Logs y se registra (meta: 3 ms o menos).
- **Dado** un 401 en el Shell, **entonces** renueva el token una vez y reintenta; si persiste, cierra sesión.
- **Dado** los logs, **entonces** nunca contienen el token.

**Pruebas:** unitarias (token válido, expirado, firma alterada, audiencia incorrecta, `kid` desconocido, sin `sub`). **Depende de:** US-1.2, MVP 0 (US-0.3, US-0.6).

### US-1.5 Acceso a datos con el JWT del usuario

**Como** desarrollador **quiero** que la API consulte la base de datos con el JWT del usuario **para** que RLS sea una segunda capa real (ADR-005).

- **Dado** la API, **entonces** cada petición crea un cliente de datos con el JWT del usuario; el entorno del módulo HTTP no contiene la clave de service role.
- **Dado** una consulta sin JWT válido a una tabla con RLS, **entonces** no devuelve datos.
- **Dado** el repositorio, **entonces** una regla de lint o de prueba impide usar el cliente con service role fuera del módulo del cron.
- **Dado** el límite gratuito de subrequests, **entonces** cada endpoint de este MVP hace como máximo 3 llamadas a Supabase.

**Pruebas:** integración contra Supabase local. **Depende de:** US-1.4.

### US-1.6 Crear equipo

**Como** usuario **quiero** crear un equipo **para** gestionar finanzas con otras personas.

Migración: `Equipos`, `IntegrantesEquipo`, funciones auxiliares, RLS, `crear_equipo`.

- **Dado** un usuario autenticado, **cuando** crea un equipo con nombre válido, **entonces** se crean el equipo y su membresía ADMIN en una sola transacción y recibe 201.
- **Dado** un nombre vacío o fuera de 3 a 60 caracteres (tras recortar espacios), **entonces** recibe 400 indicando el campo.
- **Dado** que ya creó 5 equipos activos (P-1.2), **entonces** recibe 409 `limite_equipos`.
- **Dado** un fallo a mitad de la operación, **entonces** no queda ningún equipo sin administrador.
- **Dado** un usuario sin equipos, **entonces** el Shell muestra el onboarding con «Crear equipo» y, tras crear, el equipo queda activo.

**Pruebas:** SQL (atomicidad y límite), API, e2e de onboarding. **Depende de:** US-1.5.

### US-1.7 Mis equipos y equipo activo

**Como** usuario **quiero** elegir con qué equipo trabajo **para** ver solo su información.

- **Dado** `GET /me/teams`, **entonces** devuelve solo equipos ACTIVOS donde soy integrante ACTIVO, con mi rol.
- **Dado** el Shell, **entonces** muestra un selector de equipo y el cambio actualiza todos los remotos sin recargar la página.
- **Dado** el equipo activo, **entonces** se recuerda en el dispositivo (almacenamiento local protegido con try/catch); si ya no es válido, se usa el primero de la lista.
- **Dado** que no tengo equipos, **entonces** veo el onboarding, con opción de pegar un enlace de invitación.
- **Dado** un equipo cerrado o del que fui retirado, **entonces** desaparece del selector en la siguiente carga.

**Pruebas:** e2e de cambio de equipo; unitarias de la selección de respaldo. **Depende de:** US-1.6.

### US-1.8 Ver integrantes (crea `mfe-equipo`)

**Como** integrante **quiero** ver quién forma parte del equipo **para** saber con quién comparto la información.

- **Dado** el nuevo remoto `mfe-equipo`, **entonces** se despliega de forma independiente y lo carga la pestaña Equipo.
- **Dado** `GET /teams/:id/members`, **entonces** un integrante activo recibe nombre, correo, avatar, rol y fecha de ingreso, con los administradores primero.
- **Dado** un usuario que no es integrante, **entonces** recibe 404.
- **Dado** un integrante retirado, **entonces** no aparece en la lista.
- **Dado** la lista, **entonces** muestra estados de carga y error y es legible en portrait y landscape.

**Pruebas:** RLS (no integrante), e2e. **Depende de:** US-1.7, MVP 0 (US-0.5).

### US-1.9 Generar invitación por enlace

**Como** administrador **quiero** invitar a una persona con un enlace **para** que se una sin depender del correo electrónico.

Migración: `Invitaciones`, `crear_invitacion`.

- **Dado** un administrador, **cuando** indica el correo del invitado, **entonces** se crea una invitación PENDIENTE con vencimiento a 7 días (P-1.1) y se muestra el enlace con botón «Copiar» una sola vez.
- **Dado** el token, **entonces** es aleatorio de 256 bits, se genera en el servidor y en la base de datos solo se guarda su hash SHA-256; el enlace no se puede recuperar después.
- **Dado** un correo con formato inválido o de más de 254 caracteres, **entonces** recibe 400; el correo se guarda recortado y en minúsculas.
- **Dado** el correo de alguien que ya es integrante activo, **entonces** recibe 409 `ya_es_integrante`.
- **Dado** una invitación pendiente y vigente para ese correo, **entonces** recibe 409 `invitacion_pendiente`; si estaba vencida, se marca EXPIRADA y se crea la nueva.
- **Dado** el límite de 20 integrantes más pendientes (P-1.2), **entonces** recibe 409 `limite_integrantes`.
- **Dado** un integrante no administrador, **entonces** recibe 403 (por API y por llamada directa a la función).
- **Dado** la pantalla, **entonces** avisa que el enlace solo funciona con la cuenta de Google de ese correo.

**Pruebas:** unitarias del hash; API; RLS; e2e de copiado. **Depende de:** US-1.8.

### US-1.10 Listar y cancelar invitaciones

**Como** administrador **quiero** ver y anular invitaciones **para** controlar quién puede entrar.

- **Dado** `GET /teams/:id/invitations`, **entonces** un administrador ve correo, estado, quién invitó, fecha y vencimiento; las vencidas se muestran como EXPIRADA.
- **Dado** una invitación PENDIENTE, **cuando** se cancela, **entonces** pasa a CANCELADA y su enlace deja de funcionar de inmediato.
- **Dado** una invitación ya aceptada, rechazada o cancelada, **entonces** cancelar devuelve 409.
- **Dado** un no administrador, **entonces** recibe 403 o 404 y no ve la lista.

**Pruebas:** API, RLS, e2e. **Depende de:** US-1.9.

### US-1.11 Consultar una invitación por enlace

**Como** persona invitada **quiero** ver a qué equipo me invitan antes de aceptar **para** decidir con información.

- **Dado** `GET /invitations/:token` sin sesión, **entonces** devuelve nombre del equipo, nombre de quien invita, correo enmascarado (por ejemplo `a***@gmail.com`) y estado.
- **Dado** un token inexistente, **entonces** 404; **dado** una invitación vencida, cancelada, aceptada o rechazada, **entonces** 410 con el estado.
- **Dado** la respuesta, **entonces** no incluye integrantes, datos financieros ni el correo completo.
- **Dado** los logs y las cabeceras, **entonces** el token no se registra y la página no lo envía como referencia a terceros.
- **Dado** el Shell, **entonces** la ruta `/invitar/:token` muestra el resumen y, sin sesión, ofrece iniciar con Google y volver a esa misma pantalla.

**Pruebas:** API, e2e, prueba de redacción de logs. **Depende de:** US-1.9, US-1.3.

### US-1.12 Aceptar o rechazar una invitación

**Como** persona invitada **quiero** aceptar o rechazar **para** unirme o descartar la invitación.

- **Dado** un usuario autenticado cuyo correo (verificado por Google) coincide con el invitado (comparación exacta, en minúsculas, sin normalizar puntos ni alias con +), **cuando** acepta, **entonces** la invitación queda ACEPTADA, su membresía ACTIVA con rol INTEGRANTE y el equipo pasa a ser el equipo activo.
- **Dado** un correo autenticado distinto, **entonces** recibe 403 `correo_no_coincide`, con el correo enmascarado esperado y la opción de cerrar sesión.
- **Dado** un usuario que fue retirado antes de ese equipo, **entonces** se reactiva su membresía con nueva fecha de ingreso, sin duplicar filas.
- **Dado** un doble clic o un reintento, **entonces** la operación es idempotente.
- **Dado** dos aceptaciones simultáneas, **entonces** solo se crea una membresía.
- **Dado** una invitación vencida o cancelada, **entonces** 410; **dado** un equipo cerrado, **entonces** 409 `equipo_cerrado`; **dado** el límite de integrantes, **entonces** 409.
- **Dado** que rechaza, **entonces** queda RECHAZADA y no se crea membresía.

**Pruebas:** concurrencia en SQL; e2e con dos cuentas de Google. **Depende de:** US-1.11.

### US-1.13 Cambiar el rol de un integrante

**Como** administrador **quiero** promover o degradar integrantes **para** repartir la gestión del equipo.

- **Dado** un administrador, **cuando** cambia el rol de un integrante activo (incluido el suyo), **entonces** el cambio se aplica y se refleja en la lista.
- **Dado** que el cambio dejaría al equipo sin administradores, **entonces** recibe 409 `ultimo_administrador`.
- **Dado** dos administradores que se degradan a la vez, **entonces** nunca queda el equipo sin administrador.
- **Dado** un rol no válido, **entonces** 400; **dado** un no administrador, **entonces** 403; **dado** un usuario que no es integrante, **entonces** 404.

**Pruebas:** concurrencia en SQL; API; e2e. **Depende de:** US-1.8.

### US-1.14 Retirar a un integrante

**Como** administrador **quiero** retirar a un integrante **para** quitarle el acceso al equipo.

- **Dado** un administrador, **cuando** retira a otro integrante y confirma, **entonces** su membresía pasa a RETIRADO con fecha de retiro y pierde el acceso de inmediato.
- **Dado** el usuario retirado con sesión abierta, **entonces** su siguiente petición al equipo recibe 404 y el Shell lo quita del selector.
- **Dado** que el objetivo es el último administrador, **entonces** 409 `ultimo_administrador`.
- **Dado** un no administrador, **entonces** 403.
- **Dado** el historial del integrante, **entonces** se conserva para los MVP siguientes (sus movimientos no se borran).

**Pruebas:** RLS tras el retiro; e2e con dos cuentas. **Depende de:** US-1.8.

### US-1.15 Abandonar un equipo

**Como** integrante **quiero** salir de un equipo **para** dejar de formar parte de él.

- **Dado** `DELETE /teams/:id/members/:userId` con mi propio id, **entonces** mi membresía pasa a RETIRADO.
- **Dado** que soy el último administrador, **entonces** recibe 409 `ultimo_administrador` y el mensaje sugiere nombrar a otro administrador o cerrar el equipo.
- **Dado** que soy el único integrante, **entonces** la app me indica que debo cerrar el equipo.
- **Dado** que abandoné, **entonces** el equipo sale del selector y se activa el siguiente o el onboarding.

**Pruebas:** SQL, API, e2e. **Depende de:** US-1.13.

### US-1.16 Renombrar y cerrar el equipo

**Como** administrador **quiero** renombrar o cerrar el equipo **para** mantener ordenada la lista de equipos.

- **Dado** un administrador, **cuando** renombra con un nombre de 3 a 60 caracteres, **entonces** el nombre se actualiza para todos.
- **Dado** un administrador, **cuando** cierra el equipo escribiendo su nombre para confirmar, **entonces** pasa a CERRADO, desaparece de `GET /me/teams` para todos y sus datos se conservan.
- **Dado** el cierre, **entonces** las invitaciones pendientes pasan a CANCELADAS.
- **Dado** un equipo cerrado, **entonces** cualquier operación sobre él devuelve 409 `equipo_cerrado`; no se puede reabrir en este MVP (P-1.6).
- **Dado** un no administrador, **entonces** 403.

**Pruebas:** SQL, API, e2e. **Depende de:** US-1.13.

### US-1.17 Suite de aislamiento y seguridad

**Como** desarrollador **quiero** pruebas automáticas de seguridad **para** garantizar que un equipo nunca ve datos de otro.

- **Dado** dos usuarios en equipos distintos sobre un Supabase local, **entonces** ninguna ruta de la API ni consulta directa a PostgREST con el JWT de uno lee o modifica datos del otro (matriz por tabla y operación).
- **Dado** la clave `anon` sin sesión, **entonces** no lee ninguna tabla; solo puede llamar a `consultar_invitacion`.
- **Dado** un integrante sin rol de administrador, **entonces** cada operación de administración falla por API y también llamando directamente a la función.
- **Dado** un JWT alterado, de otro proyecto, expirado o sin `sub`, **entonces** 401.
- **Dado** el conjunto de funciones `SECURITY DEFINER`, **entonces** una prueba falla si alguna no tiene `search_path` fijo, `EXECUTE` revocado a `PUBLIC` y verificación de `auth.uid()`.
- **Dado** los logs del Worker, **entonces** no contienen JWT ni tokens de invitación.
- **Dado** un PR, **entonces** CI ejecuta la suite completa.

La suite se construye de forma incremental: cada story anterior añade sus casos. **Depende de:** US-1.5 y, progresivamente, todas las demás.

### US-1.18 Cron único de latido

**Como** desarrollador **quiero** un Cron Trigger diario con una consulta ligera a Supabase **para** que el proyecto no se pause por inactividad y dejar creado el cron único del PRD (P-1.5).

- **Dado** el Worker de la API, **entonces** declara un único Cron Trigger diario por entorno (06:00 America/Bogota, es decir 11:00 UTC), de los pocos que permite el plan gratuito.
- **Dado** cada ejecución, **entonces** hace una consulta ligera de solo lectura a Supabase desde el módulo del cron, el único que puede usar la clave de service role (ADR-005), y registra resultado y CPU en Workers Logs.
- **Dado** que la consulta falla, **entonces** el error queda registrado y no afecta a los endpoints de la API.
- **Dado** el límite gratuito de CPU, **entonces** la ejecución consume menos de 10 ms.
- **Dado** el MVP 4, **entonces** la tarea se amplía con las recurrencias sin crear otro Cron Trigger.

**Pruebas:** ejecución manual del evento programado en local y verificación en los logs de DEV. **Depende de:** US-1.5.

### US-1.19 Cierre del MVP: ADR, métricas y demostración

**Como** desarrollador **quiero** dejar documentado lo decidido y medido **para** preparar el MVP 2.

- **Dado** el cierre, **entonces** existen los ADR de este MVP (firma de JWT, funciones RPC como camino de escritura, límites) y 005 y 008 quedan confirmados.
- **Dado** los cambios que afectan al PRD, **entonces** se registran en una sección «Cambios propuestos al PRD» de este brief; el PRD no se edita hasta aprobarlos.
- **Dado** el nuevo remoto, **entonces** se registran las métricas de micro frontends con tres remotos y la CPU por petición (p50 y p95) de cada endpoint.
- **Dado** el criterio de aceptación global, **entonces** se hace una demostración completa con dos cuentas de Google en DEV y se repite en PROD antes de cerrar.

**Depende de:** todas.

## 6. Dependencias y orden sugerido

| Story | Depende de |
| --- | --- |
| US-1.1 | MVP 0 |
| US-1.2 | US-1.1 |
| US-1.3 | US-1.1 |
| US-1.4 | US-1.2 |
| US-1.5 | US-1.4 |
| US-1.6 | US-1.5 |
| US-1.7 | US-1.6 |
| US-1.8 | US-1.7 |
| US-1.9 | US-1.8 |
| US-1.10, US-1.13, US-1.14 | US-1.9 / US-1.8 |
| US-1.11 | US-1.9, US-1.3 |
| US-1.12 | US-1.11 |
| US-1.15, US-1.16 | US-1.13 |
| US-1.17 | incremental desde US-1.5 |
| US-1.18 | US-1.5 |
| US-1.19 | todas |

US-1.2 y US-1.3 pueden hacerse en paralelo. Probar US-1.3 en un Android real cuanto antes, por el riesgo del flujo OAuth dentro de la PWA instalada.

## 7. Notas de consistencia

Este documento no modifica ningún documento existente. El PRD v0.3 y el brief del MVP 0 mencionan Cloudflare Pages para el despliegue del Shell y los remotos; aquí se habla solo de «Workers» y de «desplegar de forma independiente», sin fijar la plataforma, para no contradecirlos mientras no se decida si se migra a Workers con static assets. Las rutas de API son las del PRD: abandonar equipo, renombrar y cerrar se resuelven con las rutas ya definidas (`DELETE .../members/:userId` y `PATCH /teams/:id`).
