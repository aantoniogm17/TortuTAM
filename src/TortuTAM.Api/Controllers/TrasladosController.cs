using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TortuTAM.Api.Contracts.Traslados;
using TortuTAM.Api.Data;
using TortuTAM.Api.Models;
using TortuTAM.Api.Services.Autorizacion;
using TortuTAM.Api.Services.Traslados;

namespace TortuTAM.Api.Controllers;

[ApiController]
[Route("api/traslados")]
[Authorize(Policy = Politicas.GestionarUsuarios)]
public class TrasladosController(
    ApplicationDbContext identityDb,
    IContextoUsuario contextoUsuario,
    TrasladoMapeador trasladoMapeador) : ControllerBase
{
    private static readonly string[] EstadosFiltro =
        [SolicitudTraslado.Pendiente, SolicitudTraslado.Aceptada, SolicitudTraslado.Rechazada, "todas"];

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<TrasladoResponse>>> Listar(
        [FromQuery] string tipo = "recibidas",
        [FromQuery] string estado = SolicitudTraslado.Pendiente,
        CancellationToken cancellationToken = default)
    {
        tipo = tipo.Trim().ToLowerInvariant();
        estado = estado.Trim().ToLowerInvariant();
        if (tipo is not ("recibidas" or "enviadas") || !EstadosFiltro.Contains(estado))
        {
            return BadRequest(new { mensaje = "Parámetros tipo o estado inválidos." });
        }

        var actor = await ObtenerActorAsync(cancellationToken);
        if (actor is null)
        {
            return Unauthorized();
        }

        if (SinPlaya(actor))
        {
            return this.Prohibido(AccesoDatosAttribute.MensajeSinPlaya);
        }

        var consulta = identityDb.SolicitudesTraslado.AsNoTracking().AsQueryable();
        var todas = actor.Rol is Roles.Jefe or Roles.Superadmin;
        if (tipo == "recibidas")
        {
            if (!todas)
            {
                consulta = consulta.Where(s => s.PlayaDestinoId == actor.PlayaId);
            }
        }
        else if (!todas)
        {
            consulta = consulta.Where(s => s.SolicitanteId == actor.Id || s.PlayaOrigenId == actor.PlayaId);
        }

        if (estado != "todas")
        {
            consulta = consulta.Where(s => s.Estado == estado);
        }

        var solicitudes = await consulta
            .OrderByDescending(s => s.FechaSolicitud)
            .ThenByDescending(s => s.Id)
            .ToListAsync(cancellationToken);

        return Ok(await trasladoMapeador.MapearAsync(solicitudes, actor, cancellationToken));
    }

    [HttpPost("{id:int}/aceptar")]
    public Task<ActionResult<TrasladoResponse>> Aceptar(int id, CancellationToken cancellationToken) =>
        ResolverAsync(id, aceptar: true, cancellationToken);

    [HttpPost("{id:int}/rechazar")]
    public Task<ActionResult<TrasladoResponse>> Rechazar(int id, CancellationToken cancellationToken) =>
        ResolverAsync(id, aceptar: false, cancellationToken);

    private async Task<ActionResult<TrasladoResponse>> ResolverAsync(
        int id, bool aceptar, CancellationToken cancellationToken)
    {
        var actor = await ObtenerActorAsync(cancellationToken);
        if (actor is null)
        {
            return Unauthorized();
        }

        if (SinPlaya(actor))
        {
            return this.Prohibido(AccesoDatosAttribute.MensajeSinPlaya);
        }

        var estrategia = identityDb.Database.CreateExecutionStrategy();
        return await estrategia.ExecuteAsync(async Task<ActionResult<TrasladoResponse>> () =>
        {
            identityDb.ChangeTracker.Clear();
            await using var transaccion = await identityDb.Database.BeginTransactionAsync(cancellationToken);

            var solicitud = await identityDb.SolicitudesTraslado.FirstOrDefaultAsync(s => s.Id == id, cancellationToken);
            if (solicitud is null)
            {
                return NotFound();
            }

            if (!TrasladoMapeador.PuedeResolver(actor, solicitud.PlayaDestinoId))
            {
                return this.Prohibido("No tienes permiso para resolver esta solicitud.");
            }

            if (solicitud.Estado != SolicitudTraslado.Pendiente)
            {
                return Conflict(new { mensaje = "La solicitud ya no está pendiente." });
            }

            var ahora = DateTime.UtcNow;
            var cuentas = identityDb.Users.Where(u => u.Id == solicitud.UsuarioId && u.Estado == EstadoCuenta.EnTraslado);
            var actualizadas = aceptar
                ? await cuentas.ExecuteUpdateAsync(
                    s => s.SetProperty(u => u.PlayaId, solicitud.PlayaDestinoId)
                        .SetProperty(u => u.Estado, EstadoCuenta.Activa)
                        .SetProperty(u => u.SecurityStamp, Guid.NewGuid().ToString("N").ToUpperInvariant())
                        .SetProperty(u => u.ConcurrencyStamp, Guid.NewGuid().ToString()),
                    cancellationToken)
                : await cuentas.ExecuteUpdateAsync(
                    s => s.SetProperty(u => u.Estado, EstadoCuenta.Activa)
                        .SetProperty(u => u.ConcurrencyStamp, Guid.NewGuid().ToString()),
                    cancellationToken);
            if (actualizadas == 0)
            {
                return Conflict(new { mensaje = "La cuenta ya no está en traslado." });
            }

            solicitud.Estado = aceptar ? SolicitudTraslado.Aceptada : SolicitudTraslado.Rechazada;
            solicitud.FechaResolucion = ahora;
            solicitud.ResueltaPorId = actor.Id;
            await identityDb.SaveChangesAsync(cancellationToken);
            await transaccion.CommitAsync(cancellationToken);

            var respuesta = (await trasladoMapeador.MapearAsync([solicitud], actor, cancellationToken))[0];
            return Ok(respuesta);
        });
    }

    private async Task<UsuarioActual?> ObtenerActorAsync(CancellationToken cancellationToken)
    {
        var actor = await contextoUsuario.ObtenerAsync(cancellationToken);
        return actor is { Estado: EstadoCuenta.Activa } ? actor : null;
    }

    private static bool SinPlaya(UsuarioActual actor) =>
        actor.Rol == Roles.Coordinador && actor.PlayaId is null;
}
