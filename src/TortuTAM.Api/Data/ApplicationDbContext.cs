using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using TortuTAM.Api.Models;

namespace TortuTAM.Api.Data;

public class ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
    : IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>(options)
{
    public DbSet<SolicitudTraslado> SolicitudesTraslado => Set<SolicitudTraslado>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);

        builder.Entity<ApplicationUser>(entity =>
        {
            entity.ToTable("identity_usuarios");
            entity.Property(u => u.NombreCompleto).HasMaxLength(150).IsRequired();
            entity.Property(u => u.Codigo).HasMaxLength(20).IsRequired();
            entity.Property(u => u.Iniciales).HasMaxLength(10).IsRequired();
            entity.HasIndex(u => u.Codigo).IsUnique();
            entity.Property(u => u.PlayaId);
            entity.Property(u => u.Estado).HasConversion<byte>();
        });

        builder.Entity<SolicitudTraslado>(entity =>
        {
            entity.ToTable("solicitudes_traslado", t => t.ExcludeFromMigrations());
            entity.HasKey(s => s.Id);
            entity.Property(s => s.Id).HasColumnName("id");
            entity.Property(s => s.UsuarioId).HasColumnName("usuario_id");
            entity.Property(s => s.PlayaOrigenId).HasColumnName("playa_origen_id");
            entity.Property(s => s.PlayaDestinoId).HasColumnName("playa_destino_id");
            entity.Property(s => s.SolicitanteId).HasColumnName("solicitante_id");
            entity.Property(s => s.Comentario).HasColumnName("comentario").HasMaxLength(500);
            entity.Property(s => s.Estado).HasColumnName("estado").HasMaxLength(10).IsUnicode(false).IsRequired();
            entity.Property(s => s.FechaSolicitud).HasColumnName("fecha_solicitud").HasDefaultValueSql("SYSUTCDATETIME()");
            entity.Property(s => s.FechaResolucion).HasColumnName("fecha_resolucion");
            entity.Property(s => s.ResueltaPorId).HasColumnName("resuelta_por_id");
        });

        builder.Entity<IdentityRole<Guid>>(entity => entity.ToTable("identity_roles"));
        builder.Entity<IdentityUserRole<Guid>>(entity => entity.ToTable("identity_usuario_roles"));
        builder.Entity<IdentityUserClaim<Guid>>(entity => entity.ToTable("identity_usuario_claims"));
        builder.Entity<IdentityUserLogin<Guid>>(entity => entity.ToTable("identity_usuario_logins"));
        builder.Entity<IdentityRoleClaim<Guid>>(entity => entity.ToTable("identity_rol_claims"));
        builder.Entity<IdentityUserToken<Guid>>(entity => entity.ToTable("identity_usuario_tokens"));
    }
}
