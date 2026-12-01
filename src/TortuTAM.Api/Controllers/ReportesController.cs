using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TortuTAM.Api.Contracts.Reportes;
using TortuTAM.Api.Services;
using TortuTAM.Api.Services.Autorizacion;

namespace TortuTAM.Api.Controllers;

[ApiController]
[Route("api/reportes")]
[Authorize]
[AccesoDatos]
public class ReportesController(
    IReporteCorteService reporteCorteService,
    IContextoUsuario contextoUsuario) : ControllerBase
{
    [HttpGet("corte")]
    public async Task<ActionResult<ReporteCorteResponse>> Corte(
        [FromQuery] string? fecha, [FromQuery] int? playaId, CancellationToken cancellationToken)
    {
        var fechaCorte = DateOnly.FromDateTime(DateTime.Today);
        if (!string.IsNullOrWhiteSpace(fecha)
            && !DateOnly.TryParseExact(fecha, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out fechaCorte))
        {
            return BadRequest(new { error = "La fecha debe tener el formato YYYY-MM-DD." });
        }

        var usuario = (await contextoUsuario.ObtenerAsync(cancellationToken))!;
        if (usuario.PlayaRestringida is { } playaUsuario)
        {
            if (playaId is not null && playaId != playaUsuario)
            {
                return this.Prohibido(ControllerBaseExtensions.MensajeFueraDePlaya);
            }

            playaId = playaUsuario;
        }

        var reporte = await reporteCorteService.GenerarAsync(fechaCorte, playaId, cancellationToken);
        if (reporte is null)
        {
            return NotFound(new { error = "La playa indicada no existe." });
        }

        return Ok(reporte);
    }
}
