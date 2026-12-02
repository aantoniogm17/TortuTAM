using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using TortuTAM.Api.Data;
using TortuTAM.Api.Models;
using TortuTAM.Api.Services;
using TortuTAM.Api.Services.Autorizacion;
using TortuTAM.Api.Services.Traslados;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddOpenApi();

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
if (string.IsNullOrWhiteSpace(connectionString))
{
    throw new InvalidOperationException(
        "Falta configurar ConnectionStrings:DefaultConnection (appsettings, user-secrets o variable de entorno).");
}

// EnableRetryOnFailure: absorbe cortes momentaneos de conexion a SQL Server
// (mas probables en un VPS compartiendo recursos con la propia base de
// datos) reintentando unas cuantas veces antes de fallar, en vez de que
// cualquier bache de red se convierta de inmediato en un 500 para el
// cliente. Ver docs/auditoria-produccion.md.
static void ConfigurarSqlServerConReintentos(Microsoft.EntityFrameworkCore.Infrastructure.SqlServerDbContextOptionsBuilder sqlOptions) =>
    sqlOptions.EnableRetryOnFailure(maxRetryCount: 5, maxRetryDelay: TimeSpan.FromSeconds(10), errorNumbersToAdd: null);

// PlayaId, Estado y solicitudes_traslado los crea DbUp (migraciones 0031 y 0032),
// no una migracion de EF: el snapshot de Identity no los incluye a proposito.
// Sin ignorar este aviso, MigrateAsync aborta el arranque.
builder.Services.AddDbContext<ApplicationDbContext>(options =>
    options.UseSqlServer(connectionString, ConfigurarSqlServerConReintentos)
        .ConfigureWarnings(w => w.Ignore(Microsoft.EntityFrameworkCore.Diagnostics.RelationalEventId.PendingModelChangesWarning)));

builder.Services.AddDbContext<DominioDbContext>(options =>
    options.UseSqlServer(connectionString, ConfigurarSqlServerConReintentos));

builder.Services
    .AddIdentityCore<ApplicationUser>(options =>
    {
        options.Password.RequiredLength = 8;
        options.Password.RequireNonAlphanumeric = false;
        options.Password.RequireUppercase = true;
        options.Password.RequireLowercase = true;
        options.Password.RequireDigit = true;
        options.User.RequireUniqueEmail = true;
        options.Lockout.MaxFailedAccessAttempts = 5;
        options.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
    })
    .AddRoles<IdentityRole<Guid>>()
    .AddEntityFrameworkStores<ApplicationDbContext>()
    .AddSignInManager()
    .AddDefaultTokenProviders();

builder.Services.AddOptions<JwtOptions>()
    .Bind(builder.Configuration.GetSection(JwtOptions.SectionName))
    .ValidateOnStart();

builder.Services.AddOptions<IdentitySeedOptions>()
    .Bind(builder.Configuration.GetSection(IdentitySeedOptions.SectionName));

var fichasFotosPath = builder.Configuration[$"{StorageOptions.SectionName}:FichasFotosPath"];
if (string.IsNullOrWhiteSpace(fichasFotosPath))
{
    throw new InvalidOperationException(
        "Falta configurar Storage:FichasFotosPath (appsettings, user-secrets o variable de entorno).");
}

builder.Services.AddOptions<StorageOptions>()
    .Bind(builder.Configuration.GetSection(StorageOptions.SectionName));

builder.Services.AddSingleton<IAlmacenamientoFotos, AlmacenamientoFotosLocal>();

builder.Services.AddSingleton<IJwtTokenService, JwtTokenService>();
builder.Services.AddScoped<IReporteCorteService, ReporteCorteService>();
builder.Services.AddScoped<TrasladoMapeador>();

var jwtSection = builder.Configuration.GetSection(JwtOptions.SectionName);
var signingKey = jwtSection["SigningKey"];
if (string.IsNullOrWhiteSpace(signingKey) || Encoding.UTF8.GetByteCount(signingKey) < 32)
{
    throw new InvalidOperationException(
        "Falta configurar Jwt:SigningKey (mínimo 32 caracteres) vía user-secrets o variable de entorno. No usar un secreto real en appsettings.json versionado.");
}

builder.Services
    .AddAuthentication(options =>
    {
        options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
        options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
    })
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwtSection["Issuer"],
            ValidAudience = jwtSection["Audience"],
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)),
            ClockSkew = TimeSpan.FromMinutes(2)
        };
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = SesionValidator.ValidarAsync
        };
    });

builder.Services.AddAuthorization(Politicas.Registrar);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("publico", httpContext =>
        System.Threading.RateLimiting.RateLimitPartition.GetFixedWindowLimiter(
            httpContext.Connection.RemoteIpAddress?.ToString() ?? "desconocido",
            _ => new System.Threading.RateLimiting.FixedWindowRateLimiterOptions
            {
                PermitLimit = 30,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));
});
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<IContextoUsuario, ContextoUsuario>();

const string PoliticaCorsDesarrollo = "PoliticaCorsDesarrollo";

if (builder.Environment.IsDevelopment())
{
    var origenesCorsDesarrollo = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
        ?? ["http://localhost:8080", "http://localhost:5500"];

    builder.Services.AddCors(options =>
    {
        options.AddPolicy(PoliticaCorsDesarrollo, policy =>
        {
            policy.WithOrigins(origenesCorsDesarrollo)
                .AllowAnyHeader()
                .AllowAnyMethod();
        });
    });
}

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseCors(PoliticaCorsDesarrollo);
}

app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/", () => Results.Text("Backend funcionando", "text/plain"));

app.MapControllers();

var dbUpLogger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("TortuTAM.Api.DatabaseMigrator");
DatabaseMigrator.ApplyPendingMigrations(connectionString, dbUpLogger);

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    await db.Database.MigrateAsync();
    await IdentitySeeder.SeedAsync(scope.ServiceProvider);
}

app.Run();
