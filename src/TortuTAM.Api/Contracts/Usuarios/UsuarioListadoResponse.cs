namespace TortuTAM.Api.Contracts.Usuarios;

public record UsuarioListadoResponse(
    Guid Id,
    string NombreCompleto,
    string Email,
    string Rol,
    int? PlayaId,
    string? PlayaNombre,
    string Estado,
    bool PuedeEditar);
