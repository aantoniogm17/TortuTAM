using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using TortuTAM.Api.Data;
using TortuTAM.Api.Models;

namespace TortuTAM.Api.Services.Autorizacion;

public static class SesionValidator
{
    public const string ClaimSello = "stamp";

    public static async Task ValidarAsync(TokenValidatedContext context)
    {
        var principal = context.Principal;
        var idTexto = principal?.FindFirstValue(JwtRegisteredClaimNames.Sub)
            ?? principal?.FindFirstValue(ClaimTypes.NameIdentifier);
        if (principal is null || !Guid.TryParse(idTexto, out var id))
        {
            context.Fail("Token sin identificador de usuario.");
            return;
        }

        var db = context.HttpContext.RequestServices.GetRequiredService<ApplicationDbContext>();
        var usuario = await db.Users.AsNoTracking()
            .Where(u => u.Id == id)
            .Select(u => new { u.SecurityStamp, u.Estado, u.PlayaId })
            .FirstOrDefaultAsync(context.HttpContext.RequestAborted);

        if (usuario is null || usuario.Estado == EstadoCuenta.EnTraslado)
        {
            context.Fail("Sesión no válida.");
            return;
        }

        var sello = principal.FindFirstValue(ClaimSello);
        if (sello is not null)
        {
            if (sello != usuario.SecurityStamp)
            {
                context.Fail("Sesión revocada.");
            }

            return;
        }

        var playaToken = principal.FindFirstValue("playa_id");
        if (playaToken != usuario.PlayaId?.ToString())
        {
            context.Fail("Sesión revocada.");
        }
    }
}
