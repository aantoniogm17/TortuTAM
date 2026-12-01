using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TortuTAM.Api.Contracts.Usuarios;
using TortuTAM.Api.Data;
using TortuTAM.Api.Models;
using TortuTAM.Api.Services.Autorizacion;

namespace TortuTAM.Api.Controllers;

[ApiController]
[Route("api/usuarios")]
[Authorize(Policy = Politicas.GestionarUsuarios)]
public class UsuariosController(
    UserManager<ApplicationUser> userManager,
    DominioDbContext dominioDb,
    IContextoUsuario contextoUsuario) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<UsuarioResponse>>> Listar(CancellationToken cancellationToken)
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

        var consulta = userManager.Users.AsNoTracking();
        if (actor.Rol == Roles.Coordinador)
        {
            consulta = consulta.Where(u => u.PlayaId == actor.PlayaId);
        }

        var usuarios = await consulta.OrderBy(u => u.NombreCompleto).ToListAsync(cancellationToken);
        var respuesta = new List<UsuarioResponse>(usuarios.Count);

        foreach (var usuario in usuarios)
        {
            var roles = await userManager.GetRolesAsync(usuario);
            if (actor.Rol == Roles.Coordinador
                && !Permisos.PuedeGestionarUsuario(actor.Rol, actor.PlayaId, RolPrincipal(roles), usuario.PlayaId))
            {
                continue;
            }

            respuesta.Add(Mapear(usuario, roles));
        }

        return Ok(respuesta);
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
