# FinTeam — PRD / Especificación v0.3

**Versión:** 0.3.0 | **Fecha:** 2026-11-29 | **Estado:** Consolidada. Reemplaza `initial_spec.md` (0.1.0) y `decisiones_diseno_finteam.md` (0.2.0).

**Tipo:** PWA | **Moneda:** COP | **Zona horaria:** `America/Bogota` (UTC-5, sin horario de verano)

Este es el documento de producto único y vigente. Las decisiones se registran como ADR (sección 13). Cada MVP tiene su propio brief con user stories, que se escribe justo antes de empezarlo.

## 1. Descripción y objetivos

FinTeam es una PWA para administrar de forma colaborativa los ingresos, gastos y obligaciones recurrentes de equipos (familias, hogares, grupos pequeños). Ofrece una visión consolidada de cuánto entra, cuánto sale, quién aporta y qué vence pronto. Funciona en escritorio y Android, en portrait y landscape.

Objetivos principales:

- Autenticación con Google.
- Creación y administración de equipos; invitación por enlace.
- Registro de ingresos y gastos con categorías y subcategorías.
- Movimientos recurrentes.
- Dashboard con gráficas de gastos, ingresos y saldo.
- Agenda de obligaciones.
- Notificaciones Web Push y bandeja interna.
- Imagen de soporte opcional en los gastos.
- Consulta conjunta e individual.

Objetivo secundario: servir de ejercicio de aprendizaje de micro frontends para un proyecto posterior más complejo (ADR-006).

## 2. Restricciones de diseño

- Todo el proyecto y su tooling operan dentro de las capas gratuitas (Cloudflare, Supabase, GitHub). Si algo no es viable gratis, se documenta en un ADR y no se sustituye por un plan de pago.
- El frontend nunca accede a tablas financieras con credenciales privilegiadas.
- Ninguna tarea programada depende del navegador.
- Los importes usan `NUMERIC`, nunca tipos de punto flotante.
- Ningún movimiento financiero se elimina físicamente.

## 3. Stack y arquitectura

| Componente | Tecnología |
| --- | --- |
| Frontend | Angular, micro frontends (Shell + remotos) |
| Distribución | Cloudflare Pages |
| Formato | PWA (manifest y service worker desde MVP 0) |
| Backend | TypeScript + Hono en Cloudflare Workers |
| Base de datos | Supabase PostgreSQL |
| Autenticación | Supabase Auth con Google OAuth |
| Imágenes | Cloudflare R2 (bucket privado) |
| Notificaciones | Web Push (VAPID) + bandeja interna |
| Tareas programadas | Un único Cron Trigger de Workers |
| Control de versiones | GitHub (monorepo) |

### 3.1. Principios de arquitectura

- Todas las operaciones de negocio pasan por la API. El frontend solo usa Supabase Auth para la sesión.
- La API valida el JWT de Supabase (JWKS) y consulta la base de datos **con el JWT del usuario**, de modo que RLS actúe como segunda capa real. El service role se usa únicamente en el módulo del cron, aislado del resto.
- El cron es único y diario (06:00 America/Bogota). En cada ejecución, en este orden: (1) genera las ocurrencias recurrentes dentro del horizonte, (2) calcula los recordatorios debidos, (3) envía en lotes pequeños, (4) desactiva suscripciones inválidas (respuestas 404/410). Todo es idempotente mediante restricciones UNIQUE.
- Los adjuntos se sirven mediante la API, que valida permisos y lee de R2 por binding. Alternativa: URLs prefirmadas.

### 3.2. Límites de la capa gratuita a vigilar

Verificar las cifras vigentes en la documentación de cada proveedor.

- **Workers:** límite bajo de CPU por invocación. El cifrado de Web Push debe hacerse con WebCrypto (las librerías de Node no corren en Workers) y enviar en lotes pequeños.
- **Cron Triggers:** pocos disponibles; por eso un solo cron.
- **Supabase:** el proyecto se pausa tras inactividad (el cron diario lo evita) y la capa gratuita no ofrece backups descargables. Se programa un volcado periódico a R2.
- **R2 y Pages:** almacenamiento y número de builds limitados; se compila en GitHub Actions y se despliega por subida directa.

## 4. Módulos funcionales

### 4.1. Autenticación

Login y cierre de sesión con Google, sesión persistente, recuperación del estado al abrir la PWA, perfil de usuario ligado a Supabase Auth, y suscripciones push por dispositivo.

### 4.2. Equipos e invitaciones

- Un usuario crea un equipo y queda como administrador. Puede haber varios administradores. Un usuario puede pertenecer a varios equipos, con **un solo equipo activo** en la navegación; se recuerda el último usado.
- **Invitación por enlace copiable:** el administrador indica el correo del invitado, el sistema genera un enlace con token (se guarda solo su hash) y el administrador lo comparte por el medio que prefiera. Al abrirlo, el invitado inicia sesión con Google y se valida que el correo autenticado coincida con el invitado.
- Estados de invitación: `PENDIENTE`, `ACEPTADA`, `RECHAZADA`, `EXPIRADA`, `CANCELADA`.

### 4.3. Movimientos

- Entidad única para ingresos (`I`) y gastos (`G`) **reales**. Las programaciones recurrentes viven en su propia tabla.
- Estados: `PENDIENTE`, `PAGADO`, `ANULADO`. No hay borrado físico; se anula con motivo y queda auditoría.
- Dos fechas: `FechaVencimiento` (cuándo vence o se espera) y `FechaPago` (cuándo se pagó o recibió realmente).
- `ResponsableId`: a quién corresponde. Obligatorio en ingresos; opcional en gastos. `EjecutadoPor`: quién registró el pago o la recepción.
- **Gastos:** cualquier integrante puede pagarlos. **Ingresos:** solo su responsable puede registrar la recepción. Se aplica en el front (botón deshabilitado), en la API y en RLS.
- Sin pagos parciales ni distribución entre integrantes.
- Un gasto puede tener una imagen de soporte opcional.
- Se pueden crear movimientos desde cualquier pestaña.

### 4.4. Recurrencias

Las recurrencias tienen su propia pestaña. Frecuencias: `DIARIA`, `SEMANAL`, `QUINCENAL`, `MENSUAL`, `SEMESTRAL`, `ANUAL`, `CUSTOM` (intervalo de 2 a 365 días).

**Cálculo de fechas (ADR-003).** Cada ocurrencia se calcula desde el ancla, nunca encadenando la anterior:

```text
Ocurrencia(n) = Ancla + n × Periodo
DIARIA: +n días | SEMANAL: +7n | QUINCENAL: +15n | CUSTOM: +Intervalo×n
MENSUAL / SEMESTRAL / ANUAL: sumar n×(1 | 6 | 12) meses conservando DiaAncla.
Si el día no existe en el mes destino → día 1 del mes siguiente.
```

Ejemplo: ancla 31 de enero, mensual → 31 ene, 1 mar, 31 mar, 1 may, 31 may. El retraso en un pago nunca desplaza la cadencia, porque `FechaProgramada` (original) y `FechaPago` (real) se guardan por separado.

- Cada ocurrencia generada es un `Movimiento` con `RecurrenciaId` y `FechaProgramada`. Restricción `UNIQUE (RecurrenciaId, FechaProgramada)` para idempotencia.
- Se pueden pausar, reanudar y cancelar sin perder historial. Las ocurrencias pagadas nunca se modifican retroactivamente.
- Los ingresos recurrentes se tratan igual que los gastos recurrentes; solo cambia `Tipo`.
- Editar una ocurrencia pendiente la marca `EsPersonalizada` para que una edición futura de la programación no la sobrescriba.

### 4.5. Dashboard

Los indicadores y gráficas incluyen **solo movimientos en estado PAGADO**, agrupados por mes de `FechaPago` en America/Bogota. Los pendientes se muestran en agenda y obligaciones.

- **Gastos:** gráfica circular o dona por categoría, con detalle por subcategoría y luego por movimientos.
- **Ingresos:** barras de seis meses, segmentadas por integrante, con una línea de saldo. Un radio button alterna entre **saldo neto mensual** (ingresos menos gastos del mes) y **saldo acumulado** (desde el inicio del historial del equipo más un saldo de apertura opcional). Solo se muestra una línea a la vez y se distinguen positivos y negativos.
- **Resumen:** ingresos, gastos, saldo, gastos pendientes, próximas obligaciones, aporte por integrante.
- Los filtros de periodo e integrante afectan a todo el dashboard. El filtro por integrante usa `EjecutadoPor` (equivale a `ResponsableId` en ingresos).
- Periodos de calendario natural. Sin periodos personalizados en la primera versión.

### 4.6. Agenda

Vistas mensual, semanal y lista de próximos eventos. Muestra pendientes y pagados, ingresos y gastos, vencimiento, valor y responsable. Filtra por `FechaVencimiento` y `ResponsableId`. Al seleccionar un evento se abre su detalle.

### 4.7. Notificaciones

- Web Push a todos los dispositivos activos de los integrantes del equipo, más una bandeja interna con historial.
- Configuración **general del equipo**; cualquier integrante puede cambiarla. Anticipaciones configurables con mínimo de un día (por defecto 3 y 1 días antes), recordatorio el día del vencimiento y, si sigue pendiente, uno diario hasta un máximo de 7 (configurable).
- Notificación al registrar un evento nuevo, cuando corresponda. Acceso directo al evento desde la notificación.
- La notificación del sistema operativo no garantiza permanencia; por eso existe la bandeja interna.
- Se registran los intentos, se controlan duplicados y se desactivan suscripciones inválidas.
- La tabla de envíos incluye `Canal` para poder añadir otros canales (por ejemplo Telegram) sin rediseñar.

### 4.8. Categorías

- Categorías y subcategorías tienen `Tipo` (`I` o `G`). Un movimiento referencia solo la subcategoría; la categoría se obtiene por relación.
- Existe un catálogo de plantillas predeterminadas, que se **copia al crear el equipo**. Después el equipo es dueño de su catálogo y puede crear nuevas.
- Cada categoría debe tener al menos una subcategoría (se valida en la API, de forma transaccional).
- No se eliminan categorías con histórico; se desactivan.

## 5. Modelo de datos

Convenciones: `Id` UUID; fechas de auditoría `FechaCreacion` y `FechaActualizacion` TIMESTAMPTZ en todas las tablas; importes `NUMERIC(15,2)`.

**Usuarios**: Id (= id de Supabase Auth), Nombre, Email, Avatar.

**Equipos**: Nombre, CreadoPor, Estado (`ACTIVO`/`CERRADO`), SaldoApertura (default 0), AnticipacionesDias (int\[\], default 3,1), RepeticionMaxDias (default 7).

**IntegrantesEquipo**: EquipoId, UsuarioId, Rol (`ADMIN`/`INTEGRANTE`), FechaIngreso, Estado (`ACTIVO`/`RETIRADO`). UNIQUE (EquipoId, UsuarioId).

**Invitaciones**: EquipoId, Email, InvitadoPor, TokenHash, Estado, FechaExpiracion.

**PlantillaCategorias y PlantillaSubcategorias**: catálogo global de solo lectura.

**Categorias**: EquipoId, Tipo (`I`/`G`), Nombre, Estado. **Subcategorias**: CategoriaId, Nombre, Estado.

**Recurrencias**

| Campo | Notas |
| --- | --- |
| EquipoId, Nombre, Tipo | I o G |
| SubcategoriaId, Valor | Valor > 0 |
| ResponsableId | Obligatorio si Tipo = I |
| Frecuencia, Intervalo | Intervalo 2–365 solo si CUSTOM |
| FechaAncla, DiaAncla | Base del cálculo |
| FechaFin | Opcional |
| UltimaProgramada | Última FechaProgramada generada |
| Estado | `ACTIVA`, `PAUSADA`, `CANCELADA` |
| CreadoPor |  |

**Movimientos**

| Campo | Notas |
| --- | --- |
| EquipoId, Nombre, Tipo | I o G |
| SubcategoriaId | La categoría se deriva |
| Valor | `NUMERIC(15,2)`, > 0 |
| RecurrenciaId, FechaProgramada | NULL si no es recurrente |
| EsPersonalizada | Default false |
| FechaVencimiento | DATE |
| FechaPago | TIMESTAMPTZ, NULL hasta pagarse |
| Estado | `PENDIENTE`, `PAGADO`, `ANULADO` |
| ResponsableId | Obligatorio si Tipo = I |
| EjecutadoPor | NULL hasta pagarse |
| CreadoPor, MotivoAnulacion |  |

Restricciones: `PAGADO` exige `FechaPago` y `EjecutadoPor`; si `Tipo = I` y `PAGADO`, `EjecutadoPor = ResponsableId`; `UNIQUE (RecurrenciaId, FechaProgramada)` cuando `RecurrenciaId` no es nulo.

**AuditoriaMovimientos**: MovimientoId, Accion, ValorAnterior (JSONB), ValorNuevo (JSONB), UsuarioId, Fecha.

**ArchivosAdjuntos**: MovimientoId, ObjectKey (R2), NombreArchivo, ContentType, TamanoBytes.

**SuscripcionesPush**: UsuarioId, Endpoint (único), P256dh, Auth, UltimaActividad, Estado. Se elimina `EquipoId`: la suscripción es del usuario y del dispositivo, no del equipo.

**Notificaciones** (bandeja y deduplicación): EquipoId, UsuarioId, MovimientoId, Tipo (`ANTICIPACION`/`VENCIMIENTO`/`VENCIDO`/`NUEVO_EVENTO`), Canal, FechaReferencia, Estado, LeidaEn. UNIQUE (MovimientoId, UsuarioId, Tipo, Canal, FechaReferencia).

**EnviosPush**: NotificacionId, SuscripcionId, Estado, Intentos, Error, Fecha.

## 6. Reglas de negocio

```text
TotalIngresos = SUM(Valor) WHERE Tipo = I AND Estado = PAGADO
TotalGastos   = SUM(Valor) WHERE Tipo = G AND Estado = PAGADO
SaldoMensual  = TotalIngresos(mes) - TotalGastos(mes)      -- mes de FechaPago
SaldoAcumulado(mes) = SaldoApertura + SUM(SaldoMensual hasta mes)
```

- Los pendientes y anulados nunca entran en totales.
- Todo movimiento pertenece a un único equipo.
- El valor es mayor que cero.
- La generación de recurrencias es idempotente y no depende del navegador.
- Cambios sobre una recurrencia afectan a las ocurrencias futuras, incluidas las ya generadas y pendientes (excepto las `EsPersonalizada`); nunca a las pagadas.

## 7. Roles y permisos

| Acción | Administrador | Integrante |
| --- | --- | --- |
| Ver información del equipo | Sí | Sí |
| Crear movimientos y recurrencias | Sí | Sí |
| Editar o anular movimientos | Cualquiera | Solo los creados por él |
| Editar, pausar o cancelar recurrencias | Cualquiera | Solo las creadas por él |
| Pagar un gasto | Sí | Sí |
| Registrar la recepción de un ingreso | Solo si es el responsable | Solo si es el responsable |
| Configurar recordatorios | Sí | Sí |
| Crear categorías y subcategorías | Sí | Sí |
| Desactivar categorías | Sí | No |
| Invitar, cancelar invitaciones, retirar integrantes, nombrar administradores | Sí | No |
| Cerrar el equipo | Sí | No |
| Abandonar el equipo | Sí, si queda otro administrador | Sí |

## 8. API REST (`/api/v1`)

```text
GET    /me
GET    /me/teams
GET    /me/notifications            PATCH /me/notifications/:id/read    POST /me/notifications/read-all
POST   /push/subscribe              DELETE /push/subscribe/:id

POST   /teams                       GET /teams/:teamId                  PATCH /teams/:teamId
GET    /teams/:teamId/reminder-settings    PATCH /teams/:teamId/reminder-settings
GET    /teams/:teamId/members       DELETE /teams/:teamId/members/:userId    PATCH /teams/:teamId/members/:userId
GET    /teams/:teamId/invitations   POST /teams/:teamId/invitations     DELETE /teams/:teamId/invitations/:id
GET    /invitations/:token          POST /invitations/:token/accept     POST /invitations/:token/reject

GET    /teams/:teamId/movements     POST /teams/:teamId/movements
GET    /teams/:teamId/movements/:id PATCH /teams/:teamId/movements/:id
POST   /teams/:teamId/movements/:id/pay      POST /teams/:teamId/movements/:id/void
POST   /teams/:teamId/movements/:id/attachments    GET /teams/:teamId/attachments/:id

GET    /teams/:teamId/recurrences   POST /teams/:teamId/recurrences     PATCH /teams/:teamId/recurrences/:id
POST   /teams/:teamId/recurrences/:id/pause | resume | cancel

GET    /teams/:teamId/categories    POST /teams/:teamId/categories      PATCH /teams/:teamId/categories/:id
POST   /categories/:categoryId/subcategories    PATCH /subcategories/:id

GET    /teams/:teamId/dashboard | /dashboard/expenses | /dashboard/incomes | /dashboard/balance?mode=monthly|cumulative
GET    /teams/:teamId/calendar?from=&to=&view=
```

No existe `DELETE` de movimientos: se usa `void`. Los contratos se definen con esquemas Zod compartidos y se publica un `openapi.yaml`.

## 9. UX y micro frontends

- Pestañas: Dashboard, Movimientos, Recurrentes, Calendario, Equipo, Configuración. El botón de agregar movimiento está disponible en todas.
- Escritorio: navegación lateral y dashboard en varias columnas. Android portrait: navegación inferior y gráficas al ancho. Landscape: reorganización sin scroll horizontal innecesario.
- Micro frontends: Shell más remotos (Dashboard, Movimientos, Recurrentes, Calendario, Equipo, Configuración). En MVP 0 se prueban el Shell y dos remotos; los demás se crean en el MVP que los necesita.
- El Shell posee la autenticación, el equipo activo y el cliente HTTP. Los remotos los consumen como singletons compartidos y comparten el paquete de contratos.
- Los remotos fallan de forma aislada (fallback visual si no cargan).
- Métricas de aprendizaje a registrar en cada MVP: tamaño de bundle, tiempo de build, fricción de dependencias compartidas, despliegue independiente.

## 10. Plan de MVP

Cada MVP se detalla en su brief y se divide en user stories (cada una un corte vertical: migración, API, UI, pruebas).

| MVP | Objetivo | Cambios respecto a v0.1 |
| --- | --- | --- |
| 0 | Infraestructura, shell, PWA base | Incluye manifest y service worker; Shell más dos remotos |
| 1 | Autenticación y equipos | Invitación por enlace; pruebas de RLS y aislamiento entre equipos desde aquí |
| 2 | Movimientos | Tabla Movimientos sin campos de recurrencia; dos fechas; pago y anulación; adjuntos en R2; categorías con tipo |
| 3 | Dashboard | Solo pagados; selector de saldo mensual o acumulado |
| 4 | Recurrencias | Tabla Recurrencias; cálculo por ancla; cron único; idempotencia |
| 5 | Agenda y notificaciones | Web Push con WebCrypto; bandeja interna; recordatorios repetidos |
| 6 | Optimización | Rendimiento, landscape, pruebas en Android, volcado de respaldo a R2 |

## 11. Requisitos no funcionales

- **Rendimiento:** consultas paginadas, índices, agregaciones en SQL, carga diferida de remotos.
- **Seguridad:** JWT validado, RLS con el JWT del usuario, aislamiento por equipo, validación de archivos, token de invitación guardado como hash, sin credenciales privilegiadas en el front.
- **Mantenibilidad:** TypeScript, contratos Zod/OpenAPI, migraciones versionadas, pruebas unitarias e de integración, API versionada.
- **Datos:** auditoría de movimientos, respaldo periódico, formato colombiano de importes.
- **Privacidad:** son datos financieros personales; considerar la normativa colombiana de protección de datos (Ley 1581 de 2012) antes de abrir el servicio más allá del uso propio, incluida la eliminación de cuenta.

## 12. Fuera del alcance inicial

Integración bancaria, importación de extractos, múltiples monedas, contabilidad formal, tributación, app nativa, iOS como requisito, operación offline con sincronización.

## 13. Registro de decisiones

| D | Decisión | Estado |
| --- | --- | --- |
| D01 | Tabla `Recurrencias` propia; `Movimientos` solo hechos (ADR-001) | Resuelta |
| D02 | Ancla más regla del día 1 (ADR-003) | Resuelta |
| D03 | Solo movimientos pagados en indicadores | Resuelta |
| D04 | Gastos los paga cualquiera; ingresos solo su responsable; sin pagos parciales | Resuelta |
| D05 | Usuarios N:M equipos; un equipo por movimiento | Resuelta |
| D06 | Cloudflare R2 privado (ADR-009) | Resuelta |
| D07 | Notificación persistente y recordatorios repetidos; Web Push se mantiene (ADR-007) | Resuelta |
| D08 | Radio: saldo mensual o acumulado | Resuelta |
| D09 | Ingreso atribuido a un único usuario | Resuelta |
| D10 | Predeterminadas más personalizadas | Resuelta |
| D11 | Calendario natural | Resuelta |
| D12 | Configuración general del equipo; anticipación mínima de 1 día | Resuelta |
| D13 | Permisos de la sección 7 | Resuelta |
| D14 | Anulación lógica con auditoría (ADR-004) | Resuelta |
| D15 | Dos fechas (ADR-002) | Resuelta |
| D16 | Generación de ocurrencias | Por confirmar |
| D17 | `America/Bogota` | Resuelta |
| D18 | 3 y 1 días antes, el día, y diario hasta 7 | Resuelta |
| D19 | Bandeja interna | Por confirmar |
| D20 | Copia inicial de plantillas | Resuelta |
| D21 | COP con `NUMERIC(15,2)` | Resuelta |
| D22 | Límites de imágenes | Por confirmar |
| D23 | Invitaciones y abandono | Por confirmar |
| D24 | Acumulado desde el inicio con saldo de apertura | Resuelta |
| D25 | Filtros globales en el dashboard | Resuelta |
| D26 | Alcance de cambios en recurrencias | Por confirmar |
| D27 | Pausa y cancelación | Por confirmar |
| D28 | Un equipo activo | Resuelta |

ADR previstos: 001 Recurrencias en tabla propia · 002 Dos fechas · 003 Ancla de recurrencia · 004 Estado unificado y anulación lógica · 005 RLS con JWT de usuario · 006 Micro frontends como ejercicio · 007 Web Push más bandeja interna · 008 Invitación por enlace · 009 R2 para imágenes · 010 Cron único · 011 Tecnología de federación (se decide en MVP 0).

## 14. Decisiones por confirmar (con propuesta)

- **D16:** el cron genera ocurrencias hasta 30 días hacia adelante. Si estuvo inactivo, la siguiente ejecución recupera todas las faltantes (catch-up) y las crea como pendientes o vencidas.
- **D19:** bandeja interna en la app. El estado de lectura es **por usuario**, no por dispositivo.
- **D22:** una imagen por gasto; JPEG, PNG o WebP; máximo 5 MB tras compresión en el cliente; el objeto se conserva al anular el movimiento y se elimina solo si se reemplaza.
- **D23:** una invitación pendiente por correo y equipo; se puede reinvitar tras expirar; un usuario puede abandonar el equipo y sus movimientos se conservan; el último administrador no puede salir sin nombrar a otro.
- **D26:** editar la programación afecta a las ocurrencias futuras pendientes (excepto las personalizadas). «Solo la siguiente» se resuelve editando la ocurrencia pendiente.
- **D27:** pausar conserva las ocurrencias ya generadas; cancelar pregunta al usuario y, por defecto, anula las pendientes futuras.
