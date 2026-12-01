# TortuTAM.Api

Proyecto ASP.NET Core Web API (net10.0, controladores) que expone la autenticación y gestión básica de usuarios/roles de TortuTAM mediante ASP.NET Core Identity.

## Requisitos previos

- .NET SDK 10.0.
- SQL Server accesible (local o remoto).
- Herramienta `dotnet-ef`, ya declarada en el manifiesto de herramientas del repo (`.config/dotnet-tools.json`). Se instala con:

  ```bash
  dotnet tool restore
  ```

## Configuración local (cadena de conexión, JWT y contraseña semilla)

`appsettings.json` (versionado, público en el repo) solo trae claves vacías/placeholder para todo lo que sea un secreto real: `ConnectionStrings:DefaultConnection`, `Jwt:SigningKey` e `IdentitySeed:SuperadminPassword`. Ninguna de las tres lleva un valor por defecto funcional en el código ni en el repo — si falta cualquiera, la API falla al iniciar con un mensaje explícito en vez de arrancar con un valor inseguro conocido públicamente.

`appsettings.Development.json` está en `.gitignore` a propósito, así que cada quien crea el suyo localmente. Ejemplo mínimo para desarrollo:

```json
{
  "ConnectionStrings": {
    "DefaultConnection": "Server=localhost;Database=TortuTAM;Trusted_Connection=True;TrustServerCertificate=True;"
  },
  "Jwt": {
    "SigningKey": "clave-de-desarrollo-local-solo-para-pruebas-cambiar-en-produccion"
  }
}
```

La contraseña del Superadmin semilla es más sensible que la clave de firma de desarrollo (es una credencial de login real, no solo una clave de prueba), así que **no** se recomienda ponerla en `appsettings.Development.json` aunque esté en `.gitignore`; mejor usar [user-secrets](https://learn.microsoft.com/aspnet/core/security/app-secrets), que ASP.NET Core carga automáticamente en `Development` y vive fuera del repo por completo:

```bash
dotnet user-secrets init --project src/TortuTAM.Api
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Server=localhost;Database=TortuTAM;Trusted_Connection=True;TrustServerCertificate=True;" --project src/TortuTAM.Api
dotnet user-secrets set "Jwt:SigningKey" "clave-de-desarrollo-local-solo-para-pruebas" --project src/TortuTAM.Api
dotnet user-secrets set "IdentitySeed:SuperadminPassword" "EligeUnaClaveSoloParaTuMaquina123!" --project src/TortuTAM.Api
```

En cualquier ambiente que no sea `Development`, las tres claves deben llegar por variables de entorno o el mecanismo de secretos del hosting (todavía sin definir, ver `docs/planteamiento.md`).

## Migraciones de Identity (EF Core)

Este proyecto usa **dos mecanismos de migración independientes, sin mezclarse**:

- Las tablas de dominio (`fichas`, `cat_playas`, etc.) viven en `database/migrations/` y las aplica DbUp (issue #16), no EF Core.
- Las tablas de ASP.NET Core Identity (`identity_usuarios`, `identity_roles`, etc.) se manejan solo con migraciones de EF Core, generadas y versionadas dentro de este proyecto en `src/TortuTAM.Api/Migrations/`.

### Generar una nueva migración de Identity

Después de modificar `ApplicationUser`, `ApplicationDbContext` o la configuración de Identity:

```bash
dotnet tool run dotnet-ef migrations add NombreDescriptivoDelCambio --project src/TortuTAM.Api --startup-project src/TortuTAM.Api
```

Esto agrega archivos nuevos en `src/TortuTAM.Api/Migrations/` (no se editan migraciones ya aplicadas; un cambio adicional es una migración nueva).

### Aplicar migraciones pendientes

En desarrollo, de forma manual:

```bash
dotnet tool run dotnet-ef database update --project src/TortuTAM.Api --startup-project src/TortuTAM.Api
```

Además, `Program.cs` llama a `Database.MigrateAsync()` al iniciar la aplicación, así que cualquier migración de Identity pendiente se aplica automáticamente al arrancar la API (igual que DbUp hará con los scripts T-SQL, pero por una vía separada). No se requiere un paso manual en un ambiente ya desplegado; el paso manual de arriba es solo para desarrollo/depuración.

## Migraciones de dominio (DbUp)

Las tablas de dominio (`fichas`, `cat_playas`, `marcas`, etc.) viven como scripts T-SQL numerados en `database/migrations/` y las aplica **DbUp**, no EF Core (ver sección anterior sobre por qué son dos mecanismos separados).

Los scripts se embeben en el ensamblado en tiempo de compilación (`EmbeddedResource` en `TortuTAM.Api.csproj`), así que no dependen de que el árbol del repositorio esté presente donde corra la API. Al iniciar, `Program.cs` llama a `DatabaseMigrator.ApplyPendingMigrations` (`Services/DatabaseMigrator.cs`), que:

- Aplica, contra `ConnectionStrings:DefaultConnection`, cualquier script de `database/migrations/` que todavía no se haya corrido en esa base de datos, en el orden numérico del prefijo `NNNN_`.
- Registra cada script aplicado en una tabla propia, `dbo.SchemaVersions`, que DbUp crea automáticamente en la base de datos destino la primera vez que corre. Para ver qué migraciones ya se aplicaron en un ambiente:

  ```sql
  SELECT ScriptName, Applied FROM dbo.SchemaVersions ORDER BY Id;
  ```

- Si algún script falla, la API no llega a arrancar: la excepción se propaga sin capturarse, con el nombre del script y el error de SQL Server en el mensaje, para que la falla sea imposible de pasar por alto en los logs de arranque.

No hace falta ningún paso manual para aplicar estos scripts en un ambiente ya desplegado; el paso relevante en desarrollo es solo tener `ConnectionStrings:DefaultConnection` configurado (ver la sección de configuración local arriba) y arrancar la API normalmente. Agregar un script nuevo a `database/migrations/` sigue la convención descrita en `database/migrations/README.md` (archivo `NNNN_verbo_objeto.sql`, no se editan scripts ya aplicados).

## Roles y cuenta semilla

Al iniciar, `IdentitySeeder` (`Services/IdentitySeeder.cs`) garantiza que existan los cinco roles (`Tecnico`, `Veterinario`, `Coordinador`, `Jefe`, `Superadmin`) y, si no hay ninguna cuenta con el correo configurado en `IdentitySeed:SuperadminEmail`, crea una cuenta Superadmin con esas credenciales.

`appsettings.json` solo trae un valor de ejemplo para el correo (`superadmin@tortutam.local`, no es sensible); la contraseña (`IdentitySeed:SuperadminPassword`) llega vacía a propósito. Si toca crear la cuenta semilla (primer arranque contra una base de datos sin usuarios) y esa clave no está configurada por fuera del repo (user-secrets, variable de entorno, o el mecanismo de secretos del hosting), `IdentitySeeder` lanza una excepción clara al iniciar en vez de crear una cuenta con una contraseña que quedaría pública en el historial de git. Ver la sección anterior para configurarla localmente con user-secrets.

Con esa cuenta, un Superadmin puede dar de alta cuentas de cualquier rol vía `POST /api/usuarios`; un Jefe puede crear hasta Coordinador y un Coordinador solo Técnico y Veterinario de su playa (ver más abajo).

## Endpoints incluidos

- `POST /api/auth/login`: recibe `email`/`password`, valida contra Identity (con bloqueo tras intentos fallidos) y devuelve un JWT junto con roles y datos básicos del usuario.
- `POST /api/auth/registro`: crea una cuenta Técnico en estado Pendiente (202); no devuelve token. El login de una cuenta Pendiente responde "Cuenta en revisión" y el de una Desactivada, el rechazo genérico. La respuesta de login incluye `playaId` y `estado`, y el JWT lleva los claims `playa_id` y `estado`.
- `GET /api/usuarios?playaId=&rol=&texto=`: lista cuentas Activas y Desactivadas (las Pendientes van en la bandeja) como `[{ id, nombreCompleto, email, rol, playaId, playaNombre, estado, puedeEditar }]`, con `estado` en texto (`Activa` o `Desactivada`). Coordinador ve solo Técnicos y Veterinarios de su playa (ignora `playaId`); Jefe y Superadmin ven todas. `texto` busca en nombre y correo. `puedeEditar` es `false` para la propia cuenta y para las que el actor no puede gestionar.
- `PUT /api/usuarios/{id}` con `{ nombreCompleto }`: edita el nombre (obligatorio, máximo 150 caracteres) y recalcula `iniciales` (primera letra de la primera y de la última palabra). No modifica `playaId` (los traslados van por su propio flujo). 403 si el actor no puede gestionar la cuenta o es la propia.
- `POST /api/usuarios`: crea un usuario (campo opcional `playaId`; un Coordinador siempre crea en su playa). Roles asignables: Coordinador, Técnico y Veterinario; Jefe, hasta Coordinador; Superadmin, todos.
- `PUT /api/usuarios/{id}/rol`, `POST /api/usuarios/{id}/desactivar`, `POST /api/usuarios/{id}/reactivar`: cambian rol y estado con las mismas reglas de alcance (reactivar también aprueba cuentas Pendientes). Nadie modifica su propia cuenta por estos endpoints.
- `GET /api/usuarios/pendientes`: bandeja de altas pendientes (`id`, `nombreCompleto`, `email`, `playaId`, `playaNombre`, `fechaSolicitud`). Coordinador ve solo las de su playa; Jefe y Superadmin, todas. `fechaSolicitud` siempre es `null` porque `identity_usuarios` no guarda fecha de creación.
- `POST /api/usuarios/{id}/aprobar` con `{ rol, playaId? }`: pasa la cuenta a Activa con el rol indicado. Coordinador: solo cuentas pendientes de su playa y roles Técnico o Veterinario, sin cambiar la playa. Jefe y Superadmin: Técnico, Veterinario o Coordinador, y pueden asignar o corregir `playaId` (debe existir). Responde 409 si la cuenta no está Pendiente.
- `POST /api/usuarios/{id}/rechazar`: elimina por completo una cuenta Pendiente (roles, claims, logins, tokens y filas de `solicitudes_traslado`), liberando el correo. Mismas reglas de alcance; 409 si no está Pendiente; responde 204. Ambas operaciones son atómicas.
- `PUT /api/usuarios/{id}/playa` con `{ playaDestinoId, comentario }` (comentario obligatorio, máximo 500): solicita el traslado de una cuenta Activa a otra playa. Crea una solicitud `pendiente` (origen = playa actual de la cuenta, solicitante = quien consulta) y pone la cuenta en estado `EnTraslado`. Coordinador: Técnicos y Veterinarios de su playa; Jefe y Superadmin: las cuentas que ya pueden gestionar. 400 si la playa no existe o es la actual; 409 si la cuenta no está Activa o ya está en traslado; 403 si es la propia cuenta o no tiene alcance. Responde 201 con la solicitud. Una cuenta `EnTraslado` no se puede editar, desactivar ni cambiar de rol (409) y aparece en `GET /api/usuarios` con `estado` `EnTraslado` y `puedeEditar` en `false`; no aparece en la bandeja de altas pendientes.
- `GET /api/traslados?tipo=recibidas|enviadas&estado=pendiente|aceptada|rechazada|todas` (por defecto `recibidas` y `pendiente`): `[{ id, usuarioId, usuarioNombre, usuarioEmail, rol, playaOrigenId, playaOrigenNombre, playaDestinoId, playaDestinoNombre, solicitanteNombre, comentario, estado, fechaSolicitud, fechaResolucion, puedeResolver }]`. `recibidas`: el Coordinador ve las de su playa destino; Jefe y Superadmin, todas. `enviadas`: las que el consultante creó y, para el Coordinador, las de cuentas de su playa de origen; Jefe y Superadmin, todas.
- `POST /api/traslados/{id}/aceptar` y `POST /api/traslados/{id}/rechazar`: los resuelven el Coordinador de la playa destino, el Jefe y el Superadmin (el Coordinador de origen no puede resolver la suya). Aceptar, en una transacción, asigna la playa destino, devuelve la cuenta a Activa, marca la solicitud `aceptada` (con `fechaResolucion` y quién la resolvió) y renueva el `SecurityStamp` de la cuenta para cerrar sus sesiones; rechazar la devuelve a Activa en su playa original y marca la solicitud `rechazada`. Responden 200 con la solicitud; 404 si no existe, 403 sin permiso, 409 si ya no está pendiente.
- Idempotencia: `POST /api/fichas`, `/api/varamientos`, `/api/limpiezas` y `/api/necropsias` aceptan la cabecera opcional `Idempotency-Key` (hasta 100 caracteres, generada por el cliente). Si ya existe un registro con esa clave, la API responde `200 OK` con el detalle ya creado (mismo `id`) en lugar de duplicarlo, de modo que el cliente offline puede reintentar sin perder el id que necesita para subir fotos o evidencia. Limpiezas y necropsias guardan la clave en `idempotency_key` con índice único filtrado (migración 0033).
- Fotos de las cuatro fichas (`/api/fichas`, `/api/limpiezas`, `/api/varamientos`, `/api/necropsias`): `POST {id}/fotos` (multipart, campo `archivos`, solo `image/*`, máximo 50 MB por petición), `GET {id}/fotos` y `GET {id}/fotos/{fotoId}/archivo`. Con `?evidencia=true` todas las imágenes de la llamada se guardan como evidencia de la ficha física (`esEvidencia: true`); sin el parámetro, `false`. Cada foto responde `{ id, url, creadoEn, esEvidencia }`; una ficha admite varias imágenes de evidencia y el servidor no la exige (la obligatoriedad la impone el cliente). La evidencia se consulta en `GET {id}/fotos` filtrando por `esEvidencia` (el detalle de varamiento ya incluye `fotos` con el campo). Limpiezas y necropsias guardan en `limpiezas/{id}` y `necropsias/{id}` (tablas `limpieza_fotos` y `necropsia_fotos`, migración 0033); subir fotos exige el mismo permiso que crear la ficha (necropsia: Veterinario o superior) y alcance de playa.
- Una cuenta `EnTraslado` no puede iniciar sesión (login responde "Cuenta en revisión", igual que una Pendiente) y sus sesiones abiertas reciben 401 en cualquier endpoint.
- Fichas, limpiezas, varamientos, necropsias, nidos, panel y reportes aplican las reglas por rol y playa (`Services/Autorizacion`): las cuentas Técnico, Veterinario y Coordinador sin playa reciben 403; `PUT` de fichas, varamientos y necropsias requiere Coordinador o superior (Coordinador solo en su playa); `DELETE` requiere Jefe o Superadmin; crear necropsia requiere Veterinario o superior; el panel requiere Coordinador o superior.

## Decisión de diseño: sesión offline con JWT

El login requiere conexión, pero el resto de la captura en campo no. Se eligió un **JWT firmado (HMAC-SHA256), sin estado en el servidor**, en vez de cookies de sesión de ASP.NET Core Identity, porque:

- Un JWT se valida por firma y expiración localmente en el cliente/API, sin necesitar consultar al servidor en cada request — compatible con operar sin señal.
- El cliente (PWA) puede guardar el token en el dispositivo (p. ej. IndexedDB/localStorage) y seguir adjuntándolo a las fichas capturadas offline; al recuperar señal, sincroniza usando ese mismo token si sigue vigente.
- La expiración es configurable (`Jwt:ExpirationDays`, 30 días por defecto) pensando en brigadistas que pueden pasar varios días en campo sin conexión entre que hacen login y logran sincronizar.

Cierre de sesión forzado (traslados): el JWT lleva el claim `stamp` con el `SecurityStamp` de la cuenta, y el evento `OnTokenValidated` (`Services/Autorizacion/SesionValidator.cs`) consulta por request Id, SecurityStamp, Estado y PlayaId de la cuenta. Se responde 401 si la cuenta no existe, está `EnTraslado` o el stamp ya no coincide (aceptar un traslado lo renueva; cambiar la contraseña también). Compatibilidad con sesiones previas a este cambio: un token sin claim `stamp` se sigue aceptando mientras el `playa_id` del token coincida con el de la cuenta, de modo que los usuarios no trasladados no deben volver a iniciar sesión y los trasladados sí; esos tokens se extinguen solos al vencer `Jwt:ExpirationDays`. Un token válido solo se usa offline para capturar; al sincronizar, la API revalida contra la base. Rechazar un traslado no cambia el stamp, así que la sesión de la cuenta vuelve a funcionar sin nuevo login.

Trade-off aceptado conscientemente: no hay refresh token ni lista de revocación individual — un token robado es válido hasta que expira, salvo cambio de stamp o de estado de la cuenta. Para el alcance de este issue (base de autenticación y roles) se prioriza que la sesión siga siendo utilizable sin conexión; revocación/rotación de tokens queda como mejora futura a evaluar en un issue aparte si se vuelve necesaria.
