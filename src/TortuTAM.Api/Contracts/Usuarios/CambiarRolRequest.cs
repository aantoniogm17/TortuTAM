using System.ComponentModel.DataAnnotations;

namespace TortuTAM.Api.Contracts.Usuarios;

public class CambiarRolRequest
{
    [Required]
    public required string Rol { get; set; }
}
