namespace TortuTAM.Api.Contracts.Necropsias;

public record NecropsiaResumenResponse(
    int Id,
    string NumeroFicha,
    int VaramientoId,
    DateOnly FechaVaramiento,
    short NumeroTortugaDia,
    int? PlayaId,
    string EspecieCodigo,
    DateOnly? FechaNecropsia,
    string? Sexo,
    DateTime CreadoEn);
