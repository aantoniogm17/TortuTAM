using Microsoft.AspNetCore.Mvc;

namespace TortuTAM.Api.Services.Autorizacion;

public static class ControllerBaseExtensions
{
    public const string MensajeFueraDePlaya = "No tienes permiso para operar sobre registros de otra playa.";

    public static ObjectResult Prohibido(this ControllerBase controller, string mensaje) =>
        controller.StatusCode(StatusCodes.Status403Forbidden, new { mensaje });
}
