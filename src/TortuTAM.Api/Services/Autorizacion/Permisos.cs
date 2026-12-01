using TortuTAM.Api.Models;

namespace TortuTAM.Api.Services.Autorizacion;

public static class Permisos
{
    public static int Nivel(string? rol) => rol switch
    {
        Roles.Tecnico => 1,
        Roles.Veterinario => 2,
        Roles.Coordinador => 3,
        Roles.Jefe => 4,
        Roles.Superadmin => 5,
        _ => 0
    };

    public static bool RequierePlaya(string? rol) => Nivel(rol) is >= 1 and <= 3;

    public static bool VeTodasLasPlayas(string? rol) => Nivel(rol) >= 4;

    public static bool PuedeCrearNecropsia(string? rol) => Nivel(rol) >= 2;

    public static bool PuedeVerPanel(string? rol) => Nivel(rol) >= 3;

    public static bool PuedeEliminarFichas(string? rol) => Nivel(rol) >= 4;

    public static bool PuedeGestionarCatalogos(string? rol) => rol == Roles.Superadmin;

    public static bool PuedeAccederAPlaya(string? rol, int? playaUsuario, int? playaRegistro)
    {
        if (VeTodasLasPlayas(rol))
        {
            return Nivel(rol) > 0;
        }

        return Nivel(rol) > 0 && playaUsuario is not null && playaRegistro == playaUsuario;
    }

    public static bool PuedeEditarFicha(string? rol, int? playaUsuario, int? playaFicha)
    {
        if (Nivel(rol) >= 4)
        {
            return true;
        }

        return rol == Roles.Coordinador && playaUsuario is not null && playaFicha == playaUsuario;
    }

    public static IReadOnlyList<string> RolesAsignables(string? rolActor) => rolActor switch
    {
        Roles.Superadmin => Roles.Todos,
        Roles.Jefe => [Roles.Tecnico, Roles.Veterinario, Roles.Coordinador],
        Roles.Coordinador => [Roles.Tecnico, Roles.Veterinario],
        _ => []
    };

    public static bool PuedeAsignarRol(string? rolActor, string rolNuevo) =>
        RolesAsignables(rolActor).Contains(rolNuevo);

    public static bool PuedeGestionarUsuario(
        string? rolActor, int? playaActor, string? rolObjetivo, int? playaObjetivo)
    {
        if (rolObjetivo is null || !PuedeAsignarRol(rolActor, rolObjetivo))
        {
            return false;
        }

        if (rolActor == Roles.Coordinador)
        {
            return playaActor is not null && playaObjetivo == playaActor;
        }

        return true;
    }
}
