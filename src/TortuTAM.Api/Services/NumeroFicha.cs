using System.Text;
using Microsoft.EntityFrameworkCore;

namespace TortuTAM.Api.Services;

/// <summary>
/// Número de ficha asignado por el servidor (issue #106): prefijo del tipo,
/// guion, AAAAMMDD de la fecha de la ficha y consecutivo diario de 4 dígitos,
/// por ejemplo ANI-202612290001. Cada tipo lleva su propio consecutivo por
/// día en la tabla contadores_numero_ficha.
/// </summary>
public static class NumeroFicha
{
    public const string Anidacion = "ANI";
    public const string Limpieza = "LIM";
    public const string Varamiento = "VAR";
    public const string Necropsia = "NEC";

    /// <summary>
    /// Incrementa el contador del tipo y la fecha y devuelve el número. Debe
    /// llamarse dentro de la misma transacción que guarda el registro: el
    /// MERGE con HOLDLOCK bloquea la fila (o el hueco, si es el primer
    /// registro del día) hasta el commit, así que dos guardados simultáneos
    /// nunca reciben el mismo consecutivo y, si el guardado falla, el
    /// rollback devuelve el contador a su valor anterior.
    /// </summary>
    public static async Task<string> AsignarAsync(DbContext db, string tipo, DateOnly fecha, CancellationToken cancellationToken)
    {
        if (db.Database.CurrentTransaction is null)
        {
            throw new InvalidOperationException("El número de ficha se asigna dentro de una transacción.");
        }

        var resultado = await db.Database.SqlQueryRaw<int>(
            """
            MERGE contadores_numero_ficha WITH (HOLDLOCK) AS t
            USING (SELECT {0} AS tipo, {1} AS fecha) AS s
                ON t.tipo = s.tipo AND t.fecha = s.fecha
            WHEN MATCHED THEN UPDATE SET ultimo = t.ultimo + 1
            WHEN NOT MATCHED THEN INSERT (tipo, fecha, ultimo) VALUES (s.tipo, s.fecha, 1)
            OUTPUT inserted.ultimo AS [Value];
            """,
            tipo, fecha.ToDateTime(TimeOnly.MinValue)).ToListAsync(cancellationToken);

        var consecutivo = resultado.Single();
        if (consecutivo > 9999)
        {
            throw new InvalidOperationException($"Se agotaron los números de ficha {tipo} del {fecha:yyyy-MM-dd}.");
        }

        return $"{tipo}-{fecha:yyyyMMdd}{consecutivo:D4}";
    }

    /// <summary>
    /// Guarda los cambios pendientes del contexto asignando antes el número
    /// de ficha, todo en una transacción. Usa la estrategia de ejecución
    /// del contexto (reintentos ante cortes de conexión): si se reintenta,
    /// se pide un número nuevo dentro de la nueva transacción.
    /// </summary>
    public static async Task GuardarConNumeroAsync(
        DbContext db, string tipo, DateOnly fecha, Action<string> asignar, CancellationToken cancellationToken)
    {
        var estrategia = db.Database.CreateExecutionStrategy();
        await estrategia.ExecuteAsync(async () =>
        {
            await using var transaccion = await db.Database.BeginTransactionAsync(cancellationToken);
            asignar(await AsignarAsync(db, tipo, fecha, cancellationToken));
            await db.SaveChangesAsync(cancellationToken);
            await transaccion.CommitAsync(cancellationToken);
        });
    }

    /// <summary>
    /// Deja solo letras y dígitos en mayúsculas, para que la búsqueda acepte
    /// el número con o sin guion, con espacios o con el guion largo que
    /// algunos teclados ponen solos.
    /// </summary>
    public static string Normalizar(string texto)
    {
        var sb = new StringBuilder(texto.Length);
        foreach (var c in texto)
        {
            if (char.IsLetterOrDigit(c))
            {
                sb.Append(char.ToUpperInvariant(c));
            }
        }

        return sb.ToString();
    }
}
