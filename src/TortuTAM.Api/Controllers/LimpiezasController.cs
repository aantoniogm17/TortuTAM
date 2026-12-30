using System.Linq.Expressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using TortuTAM.Api.Contracts.Common;
using TortuTAM.Api.Contracts.Limpiezas;
using TortuTAM.Api.Data;
using TortuTAM.Api.Models.Dominio;
using TortuTAM.Api.Services;
using TortuTAM.Api.Services.Autorizacion;

namespace TortuTAM.Api.Controllers;

[ApiController]
[Route("api/limpiezas")]
[Authorize]
[AccesoDatos]
public class LimpiezasController(
    DominioDbContext dominioDb,
    IAlmacenamientoFotos almacenamientoFotos,
    IContextoUsuario contextoUsuario) : ControllerBase
{
    private const string EncabezadoIdempotencia = "Idempotency-Key";

    private static readonly FileExtensionContentTypeProvider ProveedorTipoContenido = new();

    private static readonly string[] SiNoValidos = ["S", "N"];

    private const string MensajeAnidacionConLimpieza = "Esa ficha de anidación ya tiene una limpieza registrada.";

    [HttpPost]
    public async Task<ActionResult<FichaLimpiezaDetalleResponse>> Crear(FichaLimpiezaRequest request, CancellationToken cancellationToken)
    {
        var usuario = (await contextoUsuario.ObtenerAsync(cancellationToken))!;
        if (!usuario.TryResolverPlaya(request.PlayaId, out var playaResuelta))
        {
            return this.Prohibido(ControllerBaseExtensions.MensajeFueraDePlaya);
        }

        request = request with { PlayaId = playaResuelta };

        if (usuario.PlayaRestringida is { } playaUsuario
            && request.FichaAnidacionId is not null
            && await dominioDb.Fichas.AnyAsync(
                f => f.Id == request.FichaAnidacionId && f.PlayaId != playaUsuario, cancellationToken))
        {
            return this.Prohibido(ControllerBaseExtensions.MensajeFueraDePlaya);
        }

        var claveIdempotencia = ObtenerClaveIdempotencia();
        if (!string.IsNullOrWhiteSpace(claveIdempotencia))
        {
            var existente = await CargarDetalleAsync(f => f.IdempotencyKey == claveIdempotencia, cancellationToken);
            if (existente is not null)
            {
                return Ok(existente);
            }
        }

        var errores = await ValidarAsync(request, cancellationToken);
        if (errores.Count > 0)
        {
            return BadRequest(new { errores });
        }

        if (await dominioDb.FichasLimpieza.AnyAsync(f => f.FichaAnidacionId == request.FichaAnidacionId, cancellationToken))
        {
            return Conflict(new { mensaje = MensajeAnidacionConLimpieza });
        }

        // El número de ficha lo asigna el servidor con la fecha de limpieza
        // (issue #106); el que envíe el cliente se ignora.
        var ficha = new FichaLimpieza { NumeroFicha = string.Empty };
        AplicarCambios(ficha, request);
        AgregarConteos(ficha, request.Conteos);

        ficha.IdempotencyKey = string.IsNullOrWhiteSpace(claveIdempotencia) ? null : claveIdempotencia;

        dominioDb.FichasLimpieza.Add(ficha);

        try
        {
            await NumeroFicha.GuardarConNumeroAsync(
                dominioDb, NumeroFicha.Limpieza, ficha.FechaLimpieza, numero => ficha.NumeroFicha = numero, cancellationToken);
        }
        catch (DbUpdateException ex) when (EsViolacionUnica(ex, "uq_fichas_limpieza_idempotency_key"))
        {
            var existenteConcurrente = await CargarDetalleAsync(f => f.IdempotencyKey == claveIdempotencia, cancellationToken);
            if (existenteConcurrente is not null)
            {
                return Ok(existenteConcurrente);
            }

            throw;
        }
        catch (DbUpdateException ex) when (EsViolacionUnica(ex, "uq_fichas_limpieza_ficha_anidacion"))
        {
            return Conflict(new { mensaje = MensajeAnidacionConLimpieza });
        }
        catch (DbUpdateException ex) when (EsViolacionUnica(ex, null))
        {
            return Conflict(new { mensaje = "Ya existe un registro con los mismos datos únicos." });
        }

        var detalle = await CargarDetalleAsync(f => f.Id == ficha.Id, cancellationToken);
        return CreatedAtAction(nameof(Detalle), new { id = ficha.Id }, detalle);
    }

    [HttpGet]
    public async Task<ActionResult<PaginaResponse<FichaLimpiezaResumenResponse>>> Listar(
        [FromQuery] string? numeroFicha,
        [FromQuery] string? corral,
        [FromQuery] string? nido,
        [FromQuery] int? playaId,
        [FromQuery] DateOnly? fechaDesde,
        [FromQuery] DateOnly? fechaHasta,
        [FromQuery] string? especieCodigo,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        page = page < 1 ? 1 : page;
        pageSize = pageSize is < 1 or > 100 ? 20 : pageSize;

        var usuario = (await contextoUsuario.ObtenerAsync(cancellationToken))!;
        var query = dominioDb.FichasLimpieza.AsQueryable();

        if (usuario.PlayaRestringida is { } playaUsuario)
        {
            query = query.Where(f => f.PlayaId == playaUsuario);
        }

        if (!string.IsNullOrWhiteSpace(numeroFicha))
        {
            // Acepta el número con o sin guion, el número original y el
            // número de la ficha de anidación ligada.
            var buscado = NumeroFicha.Normalizar(numeroFicha);
            query = query.Where(f => f.NumeroFicha.Replace("-", "").Contains(buscado)
                || (f.NumeroFichaOriginal != null && f.NumeroFichaOriginal.Replace("-", "").Contains(buscado))
                || dominioDb.Fichas.Any(a => a.Id == f.FichaAnidacionId
                    && (a.NumeroFicha.Replace("-", "").Contains(buscado)
                        || (a.NumeroFichaOriginal != null && a.NumeroFichaOriginal.Replace("-", "").Contains(buscado)))));
        }

        if (!string.IsNullOrWhiteSpace(corral))
        {
            query = query.Where(f => f.Corral == corral);
        }

        if (!string.IsNullOrWhiteSpace(nido))
        {
            query = query.Where(f => f.Nido == nido);
        }

        if (playaId is not null)
        {
            query = query.Where(f => f.PlayaId == playaId);
        }

        if (fechaDesde is not null)
        {
            query = query.Where(f => f.FechaLimpieza >= fechaDesde);
        }

        if (fechaHasta is not null)
        {
            query = query.Where(f => f.FechaLimpieza <= fechaHasta);
        }

        if (!string.IsNullOrWhiteSpace(especieCodigo))
        {
            query = query.Where(f => f.EspecieCodigo == especieCodigo);
        }

        var total = await query.CountAsync(cancellationToken);

        var elementos = await (
            from f in query
            join v in dominioDb.VwExitoEclosion on f.Id equals v.FichaLimpiezaId into vg
            from v in vg.DefaultIfEmpty()
            join a in dominioDb.Fichas on f.FichaAnidacionId equals (int?)a.Id into ag
            from a in ag.DefaultIfEmpty()
            orderby f.FechaLimpieza descending, f.Id descending
            select new FichaLimpiezaResumenResponse(
                f.Id,
                f.NumeroFicha,
                f.NumeroFichaOriginal,
                a != null ? a.NumeroFicha : null,
                f.PlayaId,
                f.Corral,
                f.Nido,
                f.FechaLimpieza,
                f.EspecieCodigo,
                f.UsoNidoCodigo,
                v.CriasVivasTotales,
                v.HuevosTotales,
                v.PorcentajeEclosion,
                f.CreadoEn))
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return Ok(new PaginaResponse<FichaLimpiezaResumenResponse>(total, page, pageSize, elementos));
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<FichaLimpiezaDetalleResponse>> Detalle(int id, CancellationToken cancellationToken)
    {
        var usuario = (await contextoUsuario.ObtenerAsync(cancellationToken))!;
        var detalle = await CargarDetalleAsync(f => f.Id == id, cancellationToken);
        return detalle is null || !usuario.PuedeAccederAPlaya(detalle.PlayaId) ? NotFound() : Ok(detalle);
    }

    [HttpDelete("{id:int}")]
    [Authorize(Policy = Politicas.EliminarFichas)]
    public async Task<IActionResult> Eliminar(int id, CancellationToken cancellationToken)
    {
        var eliminadas = await dominioDb.FichasLimpieza
            .Where(f => f.Id == id)
            .ExecuteDeleteAsync(cancellationToken);

        return eliminadas == 0 ? NotFound() : NoContent();
    }

    private async Task<List<string>> ValidarAsync(FichaLimpiezaRequest request, CancellationToken cancellationToken)
    {
        var errores = new List<string>();

        // Toda limpieza nueva se liga a su ficha de anidación (issue #106).
        if (request.FichaAnidacionId is null)
        {
            errores.Add("ficha_anidacion_id es obligatorio: indica la ficha de anidación del nido.");
        }
        else if (!await dominioDb.Fichas.AnyAsync(f => f.Id == request.FichaAnidacionId, cancellationToken))
        {
            errores.Add($"ficha_anidacion_id {request.FichaAnidacionId} no existe en las fichas de anidación.");
        }

        if (request.PlayaId is not null
            && !await dominioDb.Playas.AnyAsync(p => p.Id == request.PlayaId, cancellationToken))
        {
            errores.Add($"playa_id {request.PlayaId} no existe en el catálogo de playas.");
        }

        if (!string.IsNullOrWhiteSpace(request.EspecieCodigo)
            && !await dominioDb.Especies.AnyAsync(e => e.Codigo == request.EspecieCodigo, cancellationToken))
        {
            errores.Add($"especie_codigo '{request.EspecieCodigo}' no existe en el catálogo de especies.");
        }

        if (request.UsoNidoCodigo is not null
            && !await dominioDb.UsoNido.AnyAsync(u => u.Codigo == request.UsoNidoCodigo, cancellationToken))
        {
            errores.Add($"uso_nido_codigo {request.UsoNidoCodigo} no existe en el catálogo de uso de nido.");
        }

        // GPS es obligatorio en el flujo principal de captura (regla del proyecto),
        // aunque la columna en base de datos permita NULL por flexibilidad de esquema.
        if (request.Latitud is null || request.Longitud is null)
        {
            errores.Add("latitud y longitud son obligatorias.");
        }

        if (request.Latitud is < -90 or > 90)
        {
            errores.Add("latitud debe estar entre -90 y 90.");
        }

        if (request.Longitud is < -180 or > 180)
        {
            errores.Add("longitud debe estar entre -180 y 180.");
        }

        foreach (var (campo, valor) in new (string Campo, string? Valor)[]
        {
            ("hormigas", request.Hormigas),
            ("raices", request.Raices),
            ("larvas", request.Larvas),
            ("piedras", request.Piedras),
            ("huellas", request.Huellas),
            ("otros", request.Otros)
        })
        {
            if (!string.IsNullOrWhiteSpace(valor) && !SiNoValidos.Contains(valor))
            {
                errores.Add($"{campo} debe ser S o N.");
            }
        }

        var codigosVistos = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var conteo in request.Conteos)
        {
            if (string.IsNullOrWhiteSpace(conteo.CategoriaCodigo))
            {
                errores.Add("categoria_codigo es obligatorio en cada conteo.");
                continue;
            }

            if (!codigosVistos.Add(conteo.CategoriaCodigo))
            {
                errores.Add($"La categoría de conteo '{conteo.CategoriaCodigo}' está repetida.");
            }

            if (!await dominioDb.CategoriasConteo.AnyAsync(c => c.Codigo == conteo.CategoriaCodigo, cancellationToken))
            {
                errores.Add($"categoria_codigo '{conteo.CategoriaCodigo}' no existe en el catálogo de categorías de conteo.");
            }

            foreach (var (campo, valor) in new (string Campo, short? Valor)[]
            {
                ("normales", conteo.Normales),
                ("albina", conteo.Albina),
                ("deforme", conteo.Deforme),
                ("albinas_deformes", conteo.AlbinasDeformes),
                ("total", conteo.Total)
            })
            {
                if (valor is < 0)
                {
                    errores.Add($"{campo} de la categoría '{conteo.CategoriaCodigo}' no puede ser negativo.");
                }
            }
        }

        return errores;
    }

    private static void AplicarCambios(FichaLimpieza ficha, FichaLimpiezaRequest request)
    {
        ficha.FichaAnidacionId = request.FichaAnidacionId;
        ficha.PlayaId = request.PlayaId;
        ficha.Corral = request.Corral;
        ficha.Nido = request.Nido;
        ficha.FechaPrimeraEmergencia = request.FechaPrimeraEmergencia;
        ficha.FechaLimpieza = request.FechaLimpieza;
        ficha.EspecieCodigo = request.EspecieCodigo;
        ficha.UsoNidoCodigo = request.UsoNidoCodigo;
        ficha.Formulo = request.Formulo;
        ficha.Latitud = request.Latitud;
        ficha.Longitud = request.Longitud;
        ficha.Hormigas = request.Hormigas;
        ficha.Raices = request.Raices;
        ficha.Larvas = request.Larvas;
        ficha.Piedras = request.Piedras;
        ficha.Huellas = request.Huellas;
        ficha.Otros = request.Otros;
        ficha.OtrosDetalle = request.OtrosDetalle;
    }

    private static void AgregarConteos(FichaLimpieza ficha, IReadOnlyList<LimpiezaConteoRequest> conteos)
    {
        foreach (var conteo in conteos)
        {
            ficha.Conteos.Add(MapearConteoNuevo(conteo));
        }
    }

    private static LimpiezaConteo MapearConteoNuevo(LimpiezaConteoRequest conteo) => new()
    {
        CategoriaCodigo = conteo.CategoriaCodigo,
        Normales = conteo.Normales,
        Albina = conteo.Albina,
        Deforme = conteo.Deforme,
        AlbinasDeformes = conteo.AlbinasDeformes,
        Total = CalcularTotal(conteo)
    };

    // El cliente puede mandar total ya calculado (p. ej. categorías "solo_total"
    // como cascarones, que no tienen desglose) o solo el desglose y dejar que la
    // API sume normales+albina+deforme+albinas_deformes. Si no llega ninguno de
    // los dos, el total queda NULL.
    private static short? CalcularTotal(LimpiezaConteoRequest conteo)
    {
        if (conteo.Total is not null)
        {
            return conteo.Total;
        }

        if (conteo.Normales is null && conteo.Albina is null && conteo.Deforme is null && conteo.AlbinasDeformes is null)
        {
            return null;
        }

        return (short)((conteo.Normales ?? 0) + (conteo.Albina ?? 0) + (conteo.Deforme ?? 0) + (conteo.AlbinasDeformes ?? 0));
    }

    private async Task<FichaLimpiezaDetalleResponse?> CargarDetalleAsync(
        Expression<Func<FichaLimpieza, bool>> predicado, CancellationToken cancellationToken)
    {
        var ficha = await dominioDb.FichasLimpieza
            .Include(f => f.Conteos)
            .AsNoTracking()
            .Where(predicado)
            .FirstOrDefaultAsync(cancellationToken);

        if (ficha is null)
        {
            return null;
        }

        var exito = await dominioDb.VwExitoEclosion
            .AsNoTracking()
            .FirstOrDefaultAsync(v => v.FichaLimpiezaId == ficha.Id, cancellationToken);

        var numeroAnidacion = ficha.FichaAnidacionId is null
            ? null
            : await dominioDb.Fichas
                .Where(a => a.Id == ficha.FichaAnidacionId)
                .Select(a => a.NumeroFicha)
                .FirstOrDefaultAsync(cancellationToken);

        return MapearDetalle(ficha, exito, numeroAnidacion);
    }

    private static FichaLimpiezaDetalleResponse MapearDetalle(FichaLimpieza ficha, VwExitoEclosion? exito, string? numeroAnidacion) => new(
        ficha.Id,
        ficha.NumeroFicha,
        ficha.NumeroFichaOriginal,
        ficha.FichaAnidacionId,
        numeroAnidacion,
        ficha.PlayaId,
        ficha.Corral,
        ficha.Nido,
        ficha.FechaPrimeraEmergencia,
        ficha.FechaLimpieza,
        ficha.EspecieCodigo,
        ficha.UsoNidoCodigo,
        ficha.Formulo,
        ficha.Latitud,
        ficha.Longitud,
        ficha.Hormigas,
        ficha.Raices,
        ficha.Larvas,
        ficha.Piedras,
        ficha.Huellas,
        ficha.Otros,
        ficha.OtrosDetalle,
        exito?.CriasVivasTotales,
        exito?.HuevosTotales,
        exito?.PorcentajeEclosion,
        ficha.CreadoEn,
        ficha.ActualizadoEn,
        ficha.Conteos.Select(MapearConteo).ToList());

    private static LimpiezaConteoResponse MapearConteo(LimpiezaConteo conteo) => new(
        conteo.Id,
        conteo.CategoriaCodigo,
        conteo.Normales,
        conteo.Albina,
        conteo.Deforme,
        conteo.AlbinasDeformes,
        conteo.Total);

    private string? ObtenerClaveIdempotencia() =>
        Request.Headers.TryGetValue(EncabezadoIdempotencia, out var valores) && !string.IsNullOrWhiteSpace(valores)
            ? valores.ToString()
            : null;

    private static bool EsViolacionUnica(DbUpdateException ex, string? indice)
    {
        if (ex.InnerException is not SqlException sqlEx || (sqlEx.Number != 2601 && sqlEx.Number != 2627))
        {
            return false;
        }

        return indice is null || sqlEx.Message.Contains(indice, StringComparison.OrdinalIgnoreCase);
    }

    [HttpPost("{id:int}/fotos")]
    [RequestSizeLimit(50_000_000)]
    public async Task<ActionResult<IReadOnlyList<LimpiezaFotoResponse>>> SubirFotos(
        int id, [FromForm] IFormFileCollection archivos, CancellationToken cancellationToken, [FromQuery] bool evidencia = false)
    {
        if (!await LimpiezaVisibleAsync(id, cancellationToken))
        {
            return NotFound();
        }

        if (archivos is null || archivos.Count == 0)
        {
            return BadRequest(new { mensaje = "Debe adjuntar al menos un archivo." });
        }

        var invalidos = archivos.Where(a => a.Length == 0 || !EsImagen(a)).Select(a => a.FileName).ToList();
        if (invalidos.Count > 0)
        {
            return BadRequest(new
            {
                mensaje = "Los siguientes archivos no son imágenes válidas o están vacíos.",
                archivos = invalidos
            });
        }

        var fotos = new List<LimpiezaFoto>();
        foreach (var archivo in archivos)
        {
            var rutaRelativa = await almacenamientoFotos.GuardarAsync($"limpiezas/{id}", archivo, cancellationToken);
            fotos.Add(new LimpiezaFoto { FichaLimpiezaId = id, RutaRelativa = rutaRelativa, EsEvidencia = evidencia });
        }

        dominioDb.LimpiezaFotos.AddRange(fotos);
        await dominioDb.SaveChangesAsync(cancellationToken);

        return CreatedAtAction(nameof(ListarFotos), new { id }, fotos.Select(MapearFoto).ToList());
    }

    [HttpGet("{id:int}/fotos")]
    public async Task<ActionResult<IReadOnlyList<LimpiezaFotoResponse>>> ListarFotos(int id, CancellationToken cancellationToken)
    {
        if (!await LimpiezaVisibleAsync(id, cancellationToken))
        {
            return NotFound();
        }

        var fotos = await dominioDb.LimpiezaFotos
            .Where(f => f.FichaLimpiezaId == id)
            .OrderBy(f => f.CreadoEn)
            .ToListAsync(cancellationToken);

        return Ok(fotos.Select(MapearFoto).ToList());
    }

    [HttpGet("{id:int}/fotos/{fotoId:int}/archivo")]
    public async Task<IActionResult> DescargarFoto(int id, int fotoId, CancellationToken cancellationToken)
    {
        var foto = await dominioDb.LimpiezaFotos
            .FirstOrDefaultAsync(f => f.Id == fotoId && f.FichaLimpiezaId == id, cancellationToken);
        if (foto is null || !await LimpiezaVisibleAsync(id, cancellationToken))
        {
            return NotFound();
        }

        var rutaFisica = almacenamientoFotos.ObtenerRutaFisica(foto.RutaRelativa);
        if (!System.IO.File.Exists(rutaFisica))
        {
            return NotFound();
        }

        if (!ProveedorTipoContenido.TryGetContentType(rutaFisica, out var tipoContenido))
        {
            tipoContenido = "application/octet-stream";
        }

        var flujo = System.IO.File.OpenRead(rutaFisica);
        return File(flujo, tipoContenido);
    }

    private async Task<bool> LimpiezaVisibleAsync(int id, CancellationToken cancellationToken)
    {
        var usuario = (await contextoUsuario.ObtenerAsync(cancellationToken))!;
        var consulta = dominioDb.FichasLimpieza.Where(x => x.Id == id);
        if (usuario.PlayaRestringida is { } playaUsuario)
        {
            consulta = consulta.Where(x => x.PlayaId == playaUsuario);
        }

        return await consulta.AnyAsync(cancellationToken);
    }

    private LimpiezaFotoResponse MapearFoto(LimpiezaFoto foto) => new(
        foto.Id,
        Url.Action(nameof(DescargarFoto), "Limpiezas", new { id = foto.FichaLimpiezaId, fotoId = foto.Id }) ?? $"/api/limpiezas/{foto.FichaLimpiezaId}/fotos/{foto.Id}/archivo",
        foto.CreadoEn,
        foto.EsEvidencia);

    private static bool EsImagen(IFormFile archivo) =>
        !string.IsNullOrWhiteSpace(archivo.ContentType)
        && archivo.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase);
}
