namespace TortuTAM.Api.Services.Autorizacion;

public interface IContextoUsuario
{
    Task<UsuarioActual?> ObtenerAsync(CancellationToken cancellationToken = default);
}
