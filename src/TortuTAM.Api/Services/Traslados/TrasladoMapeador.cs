using Microsoft.EntityFrameworkCore;
using TortuTAM.Api.Contracts.Traslados;
using TortuTAM.Api.Data;
using TortuTAM.Api.Models;
using TortuTAM.Api.Services.Autorizacion;

namespace TortuTAM.Api.Services.Traslados;

public class TrasladoMapeador(ApplicationDbContext identityDb, DominioDbContext dominioDb)
{
    public static bool PuedeResolver(UsuarioActual actor, int playaDestinoId) =>
        actor.Rol is Roles.Jefe or Roles.Superadmin
        || (actor.Rol == Roles.Coordinador && actor.PlayaId == playaDestinoId);

    public async Task<IReadOnlyList<TrasladoResponse>> MapearAsync(
        IReadOnlyList<SolicitudTraslado> solicitudes, UsuarioActual actor, CancellationToken cancellationToken)
    {
        if (solicitudes.Count == 0)
        {
            return [];
        }

        var usuarioIds = solicitudes.Select(s => s.UsuarioId).Concat(solicitudes.Select(s => s.SolicitanteId)).Distinct().ToList();
        var usuarios = await identityDb.Users.AsNoTracking()
            .Where(u => usuarioIds.Contains(u.Id))
            .Select(u => new { u.Id, u.NombreCompleto, u.Email })
            .ToDictionaryAsync(u => u.Id, cancellationToken);

        var roles = (await (
                from ur in identityDb.UserRoles.AsNoTracking()
                join r in identityDb.Roles.AsNoTracking() on ur.RoleId equals r.Id
                where usuarioIds.Contains(ur.UserId)
                select new { ur.UserId, r.Name })
            .ToListAsync(cancellationToken))
            .GroupBy(x => x.UserId)
            .ToDictionary(g => g.Key, g => g.Select(x => x.Name!).OrderByDescending(Permisos.Nivel).First());

        var playaIds = solicitudes.Select(s => s.PlayaDestinoId)
            .Concat(solicitudes.Where(s => s.PlayaOrigenId is not null).Select(s => s.PlayaOrigenId!.Value))
            .Distinct().ToList();
        var playas = await dominioDb.Playas.AsNoTracking()
            .Where(p => playaIds.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, p => p.Nombre ?? p.Codigo, cancellationToken);

        string? NombrePlaya(int? id) => id is { } pid && playas.TryGetValue(pid, out var n) ? n : null;

        return solicitudes.Select(s =>
        {
            usuarios.TryGetValue(s.UsuarioId, out var usuario);
            usuarios.TryGetValue(s.SolicitanteId, out var solicitante);
            roles.TryGetValue(s.UsuarioId, out var rol);
            return new TrasladoResponse(
                s.Id,
                s.UsuarioId,
                usuario?.NombreCompleto ?? string.Empty,
                usuario?.Email ?? string.Empty,
                rol,
                s.PlayaOrigenId,
                NombrePlaya(s.PlayaOrigenId),
                s.PlayaDestinoId,
                NombrePlaya(s.PlayaDestinoId),
                solicitante?.NombreCompleto ?? string.Empty,
                s.Comentario,
                s.Estado,
                s.FechaSolicitud,
                s.FechaResolucion,
                s.Estado == SolicitudTraslado.Pendiente && PuedeResolver(actor, s.PlayaDestinoId));
        }).ToList();
    }
}
