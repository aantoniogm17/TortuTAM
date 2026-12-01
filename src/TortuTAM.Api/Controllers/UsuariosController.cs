using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TortuTAM.Api.Contracts.Traslados;
using TortuTAM.Api.Contracts.Usuarios;
using TortuTAM.Api.Data;
using TortuTAM.Api.Models;
using TortuTAM.Api.Services.Autorizacion;
using TortuTAM.Api.Services.Traslados;

namespace TortuTAM.Api.Controllers;

[ApiController]
[Route("api/usuarios")]
[Authorize(Policy = Politicas.GestionarUsuarios)]
public class UsuariosController(
    UserManager<ApplicationUser> userManager,
    ApplicationDbContext identityDb,
    DominioDbContext dominioDb,
    IContextoUsuario contextoUsuario,
    TrasladoMapeador trasladoMapeador) : ControllerBase
{
    private static readonly string[] RolesAprobables = [Roles.Tecnico, Roles.Veterinario, Roles.Coordinador];

    [HttpGet("pendientes")]
    public async Task<ActionResult<IReadOnlyList<PendienteResponse>>> ListarPendientes(
        CancellationToken cancellationToken)
    {
        var actor = await ObtenerActorAsync(cancellationToken);
        if (actor is null)
        {
            return Unauthorized();
        }

        if (ActorSinPlaya(actor))
        {
            return Forbidden(AccesoDatosAttribute.MensajeSinPlaya);
        }

        var consulta = userManager.Users.AsNoTracking().Where(u => u.Estado == EstadoCuenta.Pendiente);
        if (actor.Rol == Roles.Coordinador)
        {
            consulta = consulta.Where(u => u.PlayaId == actor.PlayaId);
        }

        var pendientes = await consulta.OrderBy(u => u.NombreCompleto).ToListAsync(cancellationToken);
        var playaIds = pendientes.Where(u => u.PlayaId is not null).Select(u => u.PlayaId!.Value).Distinct().ToList();
        var nombres = await dominioDb.Playas.AsNoTracking()
            .Where(p => playaIds.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, p => p.Nombre, cancellationToken);

        return Ok(pendientes.Select(u => new PendienteResponse(
            u.Id,
            u.NombreCompleto,
            u.Email!,
            u.PlayaId,
            u.PlayaId is { } pid && nombres.TryGetValue(pid, out var nombre) ? nombre : null,
            null)).ToList());
    }

    [HttpPost("{id:guid}/aprobar")]
    public async Task<ActionResult<UsuarioResponse>> Aprobar(
        Guid id, AprobarUsuarioRequest request, CancellationToken cancellationToken)
    {
        var (actor, error) = await ValidarActorPendientesAsync(cancellationToken);
        if (error is not null)
        {
            return error;
        }

        if (!RolesAprobables.Contains(request.Rol))
        {
            return BadRequest(new { mensaje = "Rol inválido." });
        }

        if (!Permisos.PuedeAsignarRol(actor!.Rol, request.Rol))
        {
            return Forbidden("No tienes permiso para asignar ese rol.");
        }

        if (actor.Rol == Roles.Coordinador && request.PlayaId is not null && request.PlayaId != actor.PlayaId)
        {
            return Forbidden("No puedes cambiar la playa de la cuenta.");
        }

        if (actor.Rol != Roles.Coordinador && request.PlayaId is not null
            && !await dominioDb.Playas.AnyAsync(p => p.Id == request.PlayaId, cancellationToken))
        {
            return BadRequest(new { mensaje = $"playa_id {request.PlayaId} no existe en el catálogo de playas." });
        }

        var estrategia = identityDb.Database.CreateExecutionStrategy();
        return await estrategia.ExecuteAsync(async Task<ActionResult<UsuarioResponse>> () =>
        {
            identityDb.ChangeTracker.Clear();
            await using var transaccion = await identityDb.Database.BeginTransactionAsync(cancellationToken);

            var objetivo = await userManager.FindByIdAsync(id.ToString());
            var denegado = ValidarObjetivoPendiente(actor, objetivo);
            if (denegado is not null)
            {
                return denegado;
            }

            var playaId = actor.Rol == Roles.Coordinador ? actor.PlayaId : request.PlayaId ?? objetivo!.PlayaId;
            if (playaId is null)
            {
                return BadRequest(new { mensaje = "La cuenta requiere una playa asignada." });
            }

            var rolesActuales = await userManager.GetRolesAsync(objetivo!);
            if (rolesActuales.Count > 0)
            {
                var quitar = await userManager.RemoveFromRolesAsync(objetivo!, rolesActuales);
                if (!quitar.Succeeded)
                {
                    return BadRequest(new { errores = quitar.Errors.Select(e => e.Description) });
                }
            }

            var agregar = await userManager.AddToRoleAsync(objetivo!, request.Rol);
            if (!agregar.Succeeded)
            {
                return BadRequest(new { errores = agregar.Errors.Select(e => e.Description) });
            }

            objetivo!.PlayaId = playaId;
            objetivo.Estado = EstadoCuenta.Activa;
            objetivo.Activo = true;

            var actualizar = await userManager.UpdateAsync(objetivo);
            if (!actualizar.Succeeded)
            {
                return Conflict(new { mensaje = "La cuenta cambió mientras se procesaba; intenta de nuevo." });
            }

            await transaccion.CommitAsync(cancellationToken);
            return Ok(Mapear(objetivo, [request.Rol]));
        });
    }

    [HttpPost("{id:guid}/rechazar")]
    public async Task<IActionResult> Rechazar(Guid id, CancellationToken cancellationToken)
    {
        var (actor, error) = await ValidarActorPendientesAsync(cancellationToken);
        if (error is not null)
        {
            return error;
        }

        var estrategia = identityDb.Database.CreateExecutionStrategy();
        return await estrategia.ExecuteAsync(async Task<IActionResult> () =>
        {
            identityDb.ChangeTracker.Clear();
            await using var transaccion = await identityDb.Database.BeginTransactionAsync(cancellationToken);

            var objetivo = await userManager.FindByIdAsync(id.ToString());
            var denegado = ValidarObjetivoPendiente(actor!, objetivo);
            if (denegado is not null)
            {
                return denegado;
            }

            await identityDb.UserRoles.Where(x => x.UserId == id).ExecuteDeleteAsync(cancellationToken);
            await identityDb.UserClaims.Where(x => x.UserId == id).ExecuteDeleteAsync(cancellationToken);
            await identityDb.UserLogins.Where(x => x.UserId == id).ExecuteDeleteAsync(cancellationToken);
            await identityDb.UserTokens.Where(x => x.UserId == id).ExecuteDeleteAsync(cancellationToken);
            await identityDb.Database.ExecuteSqlInterpolatedAsync(
                $"""
                DELETE FROM solicitudes_traslado
                WHERE usuario_id = {id} OR solicitante_id = {id} OR resuelta_por_id = {id}
                """,
                cancellationToken);

            var eliminadas = await identityDb.Users
                .Where(u => u.Id == id && u.Estado == EstadoCuenta.Pendiente)
                .ExecuteDeleteAsync(cancellationToken);
            if (eliminadas == 0)
            {
                return Conflict(new { mensaje = "La cuenta ya no está pendiente." });
            }

            await transaccion.CommitAsync(cancellationToken);
            return NoContent();
        });
    }

    private async Task<(UsuarioActual? Actor, ActionResult? Error)> ValidarActorPendientesAsync(
        CancellationToken cancellationToken)
    {
        var actor = await ObtenerActorAsync(cancellationToken);
        if (actor is null)
        {
            return (null, Unauthorized());
        }

        if (ActorSinPlaya(actor))
        {
            return (actor, Forbidden(AccesoDatosAttribute.MensajeSinPlaya));
        }

        return (actor, null);
    }

    private ActionResult? ValidarObjetivoPendiente(UsuarioActual actor, ApplicationUser? objetivo)
    {
        if (objetivo is null)
        {
            return NotFound();
        }

        if (actor.Rol == Roles.Coordinador && objetivo.PlayaId != actor.PlayaId)
        {
            return Forbidden("No tienes permiso para modificar esta cuenta.");
        }

        if (objetivo.Estado != EstadoCuenta.Pendiente)
        {
            return Conflict(new { mensaje = "La cuenta no está pendiente de aprobación." });
        }

        return null;
    }

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<UsuarioListadoResponse>>> Listar(
        [FromQuery] int? playaId,
        [FromQuery] string? rol,
        [FromQuery] string? texto,
        CancellationToken cancellationToken)
    {
        var actor = await ObtenerActorAsync(cancellationToken);
        if (actor is null)
        {
            return Unauthorized();
        }

        if (ActorSinPlaya(actor))
        {
            return Forbidden(AccesoDatosAttribute.MensajeSinPlaya);
        }

        var consulta = userManager.Users.AsNoTracking().Where(u => u.Estado != EstadoCuenta.Pendiente);
        if (actor.Rol == Roles.Coordinador)
        {
            consulta = consulta.Where(u => u.PlayaId == actor.PlayaId);
        }
        else if (playaId is not null)
        {
            consulta = consulta.Where(u => u.PlayaId == playaId);
        }

        if (!string.IsNullOrWhiteSpace(texto))
        {
            var patron = texto.Trim();
            consulta = consulta.Where(u => u.NombreCompleto.Contains(patron) || u.Email!.Contains(patron));
        }

        var usuarios = await consulta.OrderBy(u => u.NombreCompleto).ToListAsync(cancellationToken);
        var ids = usuarios.Select(u => u.Id).ToList();

        var rolesPorUsuario = (await (
                from ur in identityDb.UserRoles.AsNoTracking()
                join r in identityDb.Roles.AsNoTracking() on ur.RoleId equals r.Id
                where ids.Contains(ur.UserId)
                select new { ur.UserId, r.Name })
            .ToListAsync(cancellationToken))
            .GroupBy(x => x.UserId)
            .ToDictionary(g => g.Key, g => RolPrincipal(g.Select(x => x.Name!)));

        var playaIds = usuarios.Where(u => u.PlayaId is not null).Select(u => u.PlayaId!.Value).Distinct().ToList();
        var nombresPlaya = await dominioDb.Playas.AsNoTracking()
            .Where(p => playaIds.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, p => p.Nombre, cancellationToken);

        var respuesta = new List<UsuarioListadoResponse>(usuarios.Count);
        foreach (var usuario in usuarios)
        {
            rolesPorUsuario.TryGetValue(usuario.Id, out var rolUsuario);
            if (rolUsuario is null)
            {
                continue;
            }

            var gestionable = usuario.Id != actor.Id
                && Permisos.PuedeGestionarUsuario(actor.Rol, actor.PlayaId, rolUsuario, usuario.PlayaId);
            if (actor.Rol == Roles.Coordinador && !gestionable)
            {
                continue;
            }

            var puedeEditar = gestionable && usuario.Estado != EstadoCuenta.EnTraslado;

            if (!string.IsNullOrWhiteSpace(rol) && rolUsuario != rol)
            {
                continue;
            }

            respuesta.Add(new UsuarioListadoResponse(
                usuario.Id,
                usuario.NombreCompleto,
                usuario.Email!,
                rolUsuario,
                usuario.PlayaId,
                usuario.PlayaId is { } pid && nombresPlaya.TryGetValue(pid, out var nombre) ? nombre : null,
                usuario.Estado.ToString(),
                puedeEditar));
        }

        return Ok(respuesta);
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult<UsuarioListadoResponse>> Editar(
        Guid id, EditarUsuarioRequest request, CancellationToken cancellationToken)
    {
        var (_, objetivo, roles, error) = await CargarObjetivoAsync(id, cancellationToken);
        if (error is not null)
        {
            return error;
        }

        var nombre = string.Join(' ', request.NombreCompleto.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (nombre.Length == 0)
        {
            return BadRequest(new { mensaje = "El nombre no puede estar vacío." });
        }

        if (nombre.Length > 150)
        {
            return BadRequest(new { mensaje = "El nombre no puede superar 150 caracteres." });
        }

        objetivo!.NombreCompleto = nombre;
        objetivo.Iniciales = ObtenerIniciales(nombre);

        var resultado = await userManager.UpdateAsync(objetivo);
        if (!resultado.Succeeded)
        {
            return BadRequest(new { errores = resultado.Errors.Select(e => e.Description) });
        }

        var nombrePlaya = objetivo.PlayaId is { } pid
            ? await dominioDb.Playas.AsNoTracking().Where(p => p.Id == pid).Select(p => p.Nombre).FirstOrDefaultAsync(cancellationToken)
            : null;

        return Ok(new UsuarioListadoResponse(
            objetivo.Id,
            objetivo.NombreCompleto,
            objetivo.Email!,
            RolPrincipal(roles!)!,
            objetivo.PlayaId,
            nombrePlaya,
            objetivo.Estado.ToString(),
            true));
    }

    private static string ObtenerIniciales(string nombreCompleto)
    {
        var partes = nombreCompleto.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        var iniciales = partes.Length == 1
            ? partes[0][..1]
            : $"{partes[0][0]}{partes[^1][0]}";
        return iniciales.ToUpperInvariant();
    }

    [HttpPost]
    public async Task<ActionResult<UsuarioResponse>> Crear(CrearUsuarioRequest request, CancellationToken cancellationToken)
    {
        var actor = await ObtenerActorAsync(cancellationToken);
        if (actor is null)
        {
            return Unauthorized();
        }

        if (ActorSinPlaya(actor))
        {
            return Forbidden(AccesoDatosAttribute.MensajeSinPlaya);
        }

        if (!Roles.Todos.Contains(request.Rol))
        {
            return BadRequest(new { mensaje = "Rol inválido." });
        }

        if (!Permisos.PuedeAsignarRol(actor.Rol, request.Rol))
        {
            return Forbidden("No tienes permiso para crear cuentas con ese rol.");
        }

        var playaId = actor.Rol == Roles.Coordinador ? actor.PlayaId : request.PlayaId;
        if (playaId is not null && !await dominioDb.Playas.AnyAsync(p => p.Id == playaId, cancellationToken))
        {
            return BadRequest(new { mensaje = $"playa_id {playaId} no existe en el catálogo de playas." });
        }

        var usuario = new ApplicationUser
        {
            UserName = request.Email,
            Email = request.Email,
            EmailConfirmed = true,
            NombreCompleto = request.NombreCompleto,
            Codigo = request.Codigo,
            Iniciales = request.Iniciales,
            PlayaId = playaId,
            Estado = EstadoCuenta.Activa,
            Activo = true
        };

        var resultado = await userManager.CreateAsync(usuario, request.Password);
        if (!resultado.Succeeded)
        {
            return BadRequest(new { errores = resultado.Errors.Select(e => e.Description) });
        }

        await userManager.AddToRoleAsync(usuario, request.Rol);

        return CreatedAtAction(nameof(Listar), Mapear(usuario, [request.Rol]));
    }

    [HttpPut("{id:guid}/rol")]
    public async Task<ActionResult<UsuarioResponse>> CambiarRol(
        Guid id, CambiarRolRequest request, CancellationToken cancellationToken)
    {
        var (actor, objetivo, rolesObjetivo, error) = await CargarObjetivoAsync(id, cancellationToken);
        if (error is not null)
        {
            return error;
        }

        if (!Roles.Todos.Contains(request.Rol))
        {
            return BadRequest(new { mensaje = "Rol inválido." });
        }

        if (!Permisos.PuedeAsignarRol(actor!.Rol, request.Rol))
        {
            return Forbidden("No tienes permiso para asignar ese rol.");
        }

        var rolesNuevos = new List<string> { request.Rol };
        if (!rolesObjetivo!.SequenceEqual(rolesNuevos))
        {
            var quitar = await userManager.RemoveFromRolesAsync(objetivo!, rolesObjetivo!);
            if (!quitar.Succeeded)
            {
                return BadRequest(new { errores = quitar.Errors.Select(e => e.Description) });
            }

            var agregar = await userManager.AddToRoleAsync(objetivo!, request.Rol);
            if (!agregar.Succeeded)
            {
                return BadRequest(new { errores = agregar.Errors.Select(e => e.Description) });
            }
        }

        return Ok(Mapear(objetivo!, rolesNuevos));
    }

    [HttpPut("{id:guid}/playa")]
    public async Task<ActionResult<TrasladoResponse>> SolicitarTraslado(
        Guid id, TrasladarUsuarioRequest request, CancellationToken cancellationToken)
    {
        var comentario = request.Comentario.Trim();
        if (comentario.Length == 0)
        {
            return BadRequest(new { mensaje = "El comentario es obligatorio." });
        }

        var (actor, objetivo, _, error) = await CargarObjetivoAsync(id, cancellationToken);
        if (error is not null)
        {
            return error;
        }

        if (objetivo!.Estado != EstadoCuenta.Activa)
        {
            return Conflict(new { mensaje = "Solo se puede trasladar una cuenta Activa." });
        }

        var destinoId = request.PlayaDestinoId!.Value;
        if (!await dominioDb.Playas.AnyAsync(p => p.Id == destinoId, cancellationToken))
        {
            return BadRequest(new { mensaje = $"playa_id {destinoId} no existe en el catálogo de playas." });
        }

        if (objetivo.PlayaId == destinoId)
        {
            return BadRequest(new { mensaje = "La playa destino debe ser distinta de la actual." });
        }

        var estrategia = identityDb.Database.CreateExecutionStrategy();
        return await estrategia.ExecuteAsync(async Task<ActionResult<TrasladoResponse>> () =>
        {
            identityDb.ChangeTracker.Clear();
            await using var transaccion = await identityDb.Database.BeginTransactionAsync(cancellationToken);

            var actualizadas = await identityDb.Users
                .Where(u => u.Id == id && u.Estado == EstadoCuenta.Activa)
                .ExecuteUpdateAsync(s => s.SetProperty(u => u.Estado, EstadoCuenta.EnTraslado), cancellationToken);
            if (actualizadas == 0)
            {
                return Conflict(new { mensaje = "La cuenta ya no está Activa." });
            }

            var solicitud = new SolicitudTraslado
            {
                UsuarioId = id,
                PlayaOrigenId = objetivo.PlayaId,
                PlayaDestinoId = destinoId,
                SolicitanteId = actor!.Id,
                Comentario = comentario,
                Estado = SolicitudTraslado.Pendiente,
                FechaSolicitud = DateTime.UtcNow
            };
            identityDb.SolicitudesTraslado.Add(solicitud);
            await identityDb.SaveChangesAsync(cancellationToken);
            await transaccion.CommitAsync(cancellationToken);

            var respuesta = (await trasladoMapeador.MapearAsync([solicitud], actor, cancellationToken))[0];
            return StatusCode(StatusCodes.Status201Created, respuesta);
        });
    }

    [HttpPost("{id:guid}/desactivar")]
    public Task<ActionResult<UsuarioResponse>> Desactivar(Guid id, CancellationToken cancellationToken) =>
        CambiarEstadoAsync(id, EstadoCuenta.Desactivada, cancellationToken);

    [HttpPost("{id:guid}/reactivar")]
    public Task<ActionResult<UsuarioResponse>> Reactivar(Guid id, CancellationToken cancellationToken) =>
        CambiarEstadoAsync(id, EstadoCuenta.Activa, cancellationToken);

    private async Task<ActionResult<UsuarioResponse>> CambiarEstadoAsync(
        Guid id, EstadoCuenta estado, CancellationToken cancellationToken)
    {
        var (_, objetivo, roles, error) = await CargarObjetivoAsync(id, cancellationToken);
        if (error is not null)
        {
            return error;
        }

        objetivo!.Estado = estado;
        objetivo.Activo = estado == EstadoCuenta.Activa;

        var resultado = await userManager.UpdateAsync(objetivo);
        if (!resultado.Succeeded)
        {
            return BadRequest(new { errores = resultado.Errors.Select(e => e.Description) });
        }

        return Ok(Mapear(objetivo, roles!));
    }

    private async Task<(UsuarioActual? Actor, ApplicationUser? Objetivo, IList<string>? Roles, ActionResult? Error)>
        CargarObjetivoAsync(Guid id, CancellationToken cancellationToken)
    {
        var actor = await ObtenerActorAsync(cancellationToken);
        if (actor is null)
        {
            return (null, null, null, Unauthorized());
        }

        if (ActorSinPlaya(actor))
        {
            return (actor, null, null, Forbidden(AccesoDatosAttribute.MensajeSinPlaya));
        }

        if (actor.Id == id)
        {
            return (actor, null, null, Forbidden("No puedes modificar tu propia cuenta."));
        }

        var objetivo = await userManager.FindByIdAsync(id.ToString());
        if (objetivo is null)
        {
            return (actor, null, null, NotFound());
        }

        var roles = await userManager.GetRolesAsync(objetivo);
        if (!Permisos.PuedeGestionarUsuario(actor.Rol, actor.PlayaId, RolPrincipal(roles), objetivo.PlayaId))
        {
            return (actor, objetivo, roles, Forbidden("No tienes permiso para modificar esta cuenta."));
        }

        if (objetivo.Estado == EstadoCuenta.EnTraslado)
        {
            return (actor, objetivo, roles, Conflict(new { mensaje = "La cuenta está en traslado." }));
        }

        return (actor, objetivo, roles, null);
    }

    private async Task<UsuarioActual?> ObtenerActorAsync(CancellationToken cancellationToken)
    {
        var actor = await contextoUsuario.ObtenerAsync(cancellationToken);
        return actor is { Estado: EstadoCuenta.Activa } ? actor : null;
    }

    private static bool ActorSinPlaya(UsuarioActual actor) =>
        actor.Rol == Roles.Coordinador && actor.PlayaId is null;

    private static string? RolPrincipal(IEnumerable<string> roles) =>
        roles.OrderByDescending(Permisos.Nivel).FirstOrDefault();

    private ObjectResult Forbidden(string mensaje) =>
        StatusCode(StatusCodes.Status403Forbidden, new { mensaje });

    private static UsuarioResponse Mapear(ApplicationUser usuario, IEnumerable<string> roles) => new(
        usuario.Id,
        usuario.Email!,
        usuario.NombreCompleto,
        usuario.Codigo,
        usuario.Iniciales,
        usuario.Activo,
        [.. roles],
        usuario.PlayaId,
        usuario.Estado);
}
