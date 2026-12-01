namespace TortuTAM.Api.Models;

public static class Roles
{
    public const string Tecnico = "Tecnico";
    public const string Veterinario = "Veterinario";
    public const string Coordinador = "Coordinador";
    public const string Jefe = "Jefe";
    public const string Superadmin = "Superadmin";

    public const string VeterinarioOSuperior = $"{Veterinario},{Coordinador},{Jefe},{Superadmin}";
    public const string CoordinadorOSuperior = $"{Coordinador},{Jefe},{Superadmin}";
    public const string JefeOSuperior = $"{Jefe},{Superadmin}";

    public static readonly IReadOnlyList<string> Todos =
    [
        Tecnico,
        Veterinario,
        Coordinador,
        Jefe,
        Superadmin
    ];
}
