using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using TortuTAM.Api.Models;

namespace TortuTAM.Api.Services.Autorizacion;

[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class AccesoDatosAttribute() : TypeFilterAttribute(typeof(AccesoDatosFilter))
{
    public const string MensajeSinPlaya =
        "Tu cuenta aún no tiene una playa asignada. Pide a un Coordinador o Jefe que te asigne una para registrar o consultar datos.";
}

public sealed class AccesoDatosFilter(IContextoUsuario contextoUsuario) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var usuario = await contextoUsuario.ObtenerAsync(context.HttpContext.RequestAborted);

        if (usuario is null || usuario.Estado != EstadoCuenta.Activa)
        {
            context.Result = new UnauthorizedResult();
            return;
        }

        if (Permisos.RequierePlaya(usuario.Rol) && usuario.PlayaId is null)
        {
            context.Result = new ObjectResult(new { mensaje = AccesoDatosAttribute.MensajeSinPlaya })
            {
                StatusCode = StatusCodes.Status403Forbidden
            };
            return;
        }

        await next();
    }
}
