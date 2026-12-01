using System.ComponentModel.DataAnnotations;

namespace TortuTAM.Api.Contracts.Usuarios;

public class AprobarUsuarioRequest
{
    [Required]
    public required string Rol { get; set; }

    public int? PlayaId { get; set; }
}
