namespace TortuTAM.Api.Contracts.Traslados;

public record TrasladoResponse(
    int Id,
    Guid UsuarioId,
    string UsuarioNombre,
    string UsuarioEmail,
    string? Rol,
    int? PlayaOrigenId,
    string? PlayaOrigenNombre,
    int PlayaDestinoId,
    string? PlayaDestinoNombre,
    string SolicitanteNombre,
    string? Comentario,
    string Estado,
    DateTime FechaSolicitud,
    DateTime? FechaResolucion,
    bool PuedeResolver);
