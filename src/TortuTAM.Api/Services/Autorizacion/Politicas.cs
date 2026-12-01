using Microsoft.AspNetCore.Authorization;
using TortuTAM.Api.Models;

namespace TortuTAM.Api.Services.Autorizacion;

public static class Politicas
{
    public const string CrearNecropsia = nameof(CrearNecropsia);
    public const string EditarFichas = nameof(EditarFichas);
    public const string EliminarFichas = nameof(EliminarFichas);
    public const string VerPanel = nameof(VerPanel);
    public const string GestionarCatalogos = nameof(GestionarCatalogos);
    public const string GestionarUsuarios = nameof(GestionarUsuarios);

    public static void Registrar(AuthorizationOptions options)
    {
        options.AddPolicy(CrearNecropsia, p => p.RequireRole(Roles.Veterinario, Roles.Coordinador, Roles.Jefe, Roles.Superadmin));
        options.AddPolicy(EditarFichas, p => p.RequireRole(Roles.Coordinador, Roles.Jefe, Roles.Superadmin));
        options.AddPolicy(EliminarFichas, p => p.RequireRole(Roles.Jefe, Roles.Superadmin));
        options.AddPolicy(VerPanel, p => p.RequireRole(Roles.Coordinador, Roles.Jefe, Roles.Superadmin));
        options.AddPolicy(GestionarCatalogos, p => p.RequireRole(Roles.Superadmin));
        options.AddPolicy(GestionarUsuarios, p => p.RequireRole(Roles.Coordinador, Roles.Jefe, Roles.Superadmin));
    }
}
