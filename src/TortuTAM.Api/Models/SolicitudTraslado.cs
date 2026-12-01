namespace TortuTAM.Api.Models;

public class SolicitudTraslado
{
    public const string Pendiente = "pendiente";
    public const string Aceptada = "aceptada";
    public const string Rechazada = "rechazada";

    public int Id { get; set; }

    public Guid UsuarioId { get; set; }

    public int? PlayaOrigenId { get; set; }

    public int PlayaDestinoId { get; set; }

    public Guid SolicitanteId { get; set; }

    public string? Comentario { get; set; }

    public string Estado { get; set; } = Pendiente;

    public DateTime FechaSolicitud { get; set; } = DateTime.UtcNow;

    public DateTime? FechaResolucion { get; set; }

    public Guid? ResueltaPorId { get; set; }
}
