namespace TortuTAM.Api.Models.Dominio;

public class LimpiezaFoto
{
    public int Id { get; set; }

    public int FichaLimpiezaId { get; set; }

    public required string RutaRelativa { get; set; }

    public bool EsEvidencia { get; set; }

    public DateTime CreadoEn { get; set; }
}
