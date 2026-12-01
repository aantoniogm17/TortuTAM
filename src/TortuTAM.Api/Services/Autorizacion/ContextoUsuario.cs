using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using TortuTAM.Api.Models;

namespace TortuTAM.Api.Services.Autorizacion;

public class ContextoUsuario(
    IHttpContextAccessor httpContextAccessor,
    UserManager<ApplicationUser> userManager) : IContextoUsuario
{
    private bool _cargado;
    private UsuarioActual? _usuario;

    public async Task<UsuarioActual?> ObtenerAsync(CancellationToken cancellationToken = default)
    {
        if (_cargado)
        {
            return _usuario;
        }

        _usuario = await CargarAsync(cancellationToken);
        _cargado = true;
        return _usuario;
    }

    private async Task<UsuarioActual?> CargarAsync(CancellationToken cancellationToken)
    {
        var principal = httpContextAccessor.HttpContext?.User;
        var idTexto = principal?.FindFirstValue(JwtRegisteredClaimNames.Sub)
            ?? principal?.FindFirstValue(ClaimTypes.NameIdentifier);

        if (!Guid.TryParse(idTexto, out var id))
        {
            return null;
        }

        var usuario = await userManager.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
        if (usuario is null)
        {
            return null;
        }

        var roles = await userManager.GetRolesAsync(usuario);
        var rol = roles
            .OrderByDescending(Permisos.Nivel)
            .FirstOrDefault();

        return rol is null ? null : new UsuarioActual(usuario.Id, rol, usuario.PlayaId, usuario.Estado, usuario.NombreCompleto, usuario.Iniciales);
    }
}
