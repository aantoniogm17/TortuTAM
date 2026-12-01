using System.ComponentModel.DataAnnotations;

namespace TortuTAM.Api.Contracts.Usuarios;

public class EditarUsuarioRequest
{
    [Required]
    [StringLength(150, MinimumLength = 1)]
    public required string NombreCompleto { get; set; }
}
