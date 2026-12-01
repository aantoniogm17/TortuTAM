namespace TortuTAM.Api.Contracts.Usuarios;

public record PendienteResponse(
    Guid Id,
    string NombreCompleto,
    string Email,
    int? PlayaId,
    string? PlayaNombre,
    DateTime? FechaSolicitud);
