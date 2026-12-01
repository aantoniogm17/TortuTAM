using System.ComponentModel.DataAnnotations;

namespace TortuTAM.Api.Contracts.Usuarios;

public class TrasladarUsuarioRequest
{
    [Required]
    public int? PlayaDestinoId { get; set; }

    [Required]
    [StringLength(500, MinimumLength = 1)]
    public required string Comentario { get; set; }
}
