namespace TortuTAM.Api.Models.Dominio;

public class NecropsiaFoto
{
    public int Id { get; set; }

    public int NecropsiaId { get; set; }

    public required string RutaRelativa { get; set; }

    public bool EsEvidencia { get; set; }

    public DateTime CreadoEn { get; set; }
}
