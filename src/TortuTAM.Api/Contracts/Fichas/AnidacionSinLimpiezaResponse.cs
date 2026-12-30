namespace TortuTAM.Api.Contracts.Fichas;

// Datos mínimos de una ficha de anidación que todavía no tiene limpieza, para
// que el celular los guarde y la búsqueda de "Ficha de anidación" en Limpieza
// funcione sin conexión (issue #106).
public record AnidacionSinLimpiezaResponse(
    int Id,
    string NumeroFicha,
    string? NumeroFichaOriginal,
    int PlayaId,
    DateOnly Fecha,
    string? Corral,
    string? NumeroNido,
    string? EspecieCodigo,
    byte? UsoNidoCodigo,
    decimal? Latitud,
    decimal? Longitud);
