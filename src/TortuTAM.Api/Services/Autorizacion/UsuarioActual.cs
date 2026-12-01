using TortuTAM.Api.Models;

namespace TortuTAM.Api.Services.Autorizacion;

public sealed record UsuarioActual(Guid Id, string Rol, int? PlayaId, EstadoCuenta Estado, string NombreCompleto, string Iniciales)
{
    public bool VeTodasLasPlayas => Permisos.VeTodasLasPlayas(Rol);

    public int? PlayaRestringida => VeTodasLasPlayas ? null : PlayaId;

    public bool TryResolverPlaya(int? solicitada, out int? playa)
    {
        if (PlayaRestringida is { } propia)
        {
            playa = solicitada ?? propia;
            return playa == propia;
        }

        playa = solicitada;
        return true;
    }

    public bool PuedeAccederAPlaya(int? playaRegistro) => Permisos.PuedeAccederAPlaya(Rol, PlayaId, playaRegistro);

    public bool PuedeEditarFicha(int? playaFicha) => Permisos.PuedeEditarFicha(Rol, PlayaId, playaFicha);
}
