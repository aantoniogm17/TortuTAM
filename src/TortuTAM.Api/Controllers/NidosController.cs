using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TortuTAM.Api.Contracts.Nidos;
using TortuTAM.Api.Data;
using TortuTAM.Api.Services.Autorizacion;

namespace TortuTAM.Api.Controllers;

[ApiController]
[Route("api/nidos")]
[Authorize]
[AccesoDatos]
public class NidosController(
    DominioDbContext dominioDb,
    IContextoUsuario contextoUsuario) : ControllerBase
{
    [HttpGet("mapa")]
    public async Task<ActionResult<IReadOnlyList<NidoMapaResponse>>> Mapa(CancellationToken cancellationToken = default)
    {
        var usuario = (await contextoUsuario.ObtenerAsync(cancellationToken))!;
        var consulta = dominioDb.VwEstatusNidos.AsQueryable();

        if (usuario.PlayaRestringida is { } playaUsuario)
        {
            consulta = consulta.Where(v => dominioDb.Fichas.Any(f => f.Id == v.FichaId && f.PlayaId == playaUsuario));
        }

        var nidos = await consulta
            .Select(v => new NidoMapaResponse(
                v.FichaId,
                v.NumeroFicha,
                v.Corral,
                v.NumeroNido,
                v.Fecha,
                v.Latitud,
                v.Longitud,
                v.HuevosColectados,
                v.FichaLimpiezaId,
                v.CriasVivasTotales,
                v.HuevosTotales,
                v.PorcentajeEclosion,
                v.Estatus))
            .ToListAsync(cancellationToken);

        return Ok(nidos);
    }
}
