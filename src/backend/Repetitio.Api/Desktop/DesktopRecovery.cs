using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using Repetitio.Infrastructure.Backup;
using Repetitio.Infrastructure.Persistence;

namespace Repetitio.Api.Desktop;

public static class DesktopRecovery
{
    public static async Task RestoreAsync(string archivePath, string databasePath, Action<string>? report = null)
    {
        databasePath = Path.GetFullPath(databasePath);
        var dataDirectory = Path.GetDirectoryName(databasePath)!;
        using var schema = new RepetitioDbContext(new DbContextOptionsBuilder<RepetitioDbContext>().UseSqlite("Data Source=:memory:").Options);
        await using var input = File.OpenRead(archivePath);
        report?.Invoke("Extracting and checking the backup database…");
        using var backup = await new BackupArchiveValidator().ValidateArchiveAsync(input, schema.Database.GetMigrations().Last());
        if (!backup.Validation.IsValid) throw new InvalidOperationException(backup.Validation.Message);

        Directory.CreateDirectory(dataDirectory);
        var temporary = Path.Combine(dataDirectory, $"restore-{Guid.NewGuid():N}.db");
        var recovery = Path.Combine(Path.GetDirectoryName(dataDirectory)!, "backups", $"recovery-original-{DateTime.UtcNow:yyyyMMdd-HHmmss}-{Guid.NewGuid():N}");
        var savedFiles = new List<(string Original, string Saved)>();
        var journal = databasePath + ".restore-pending.json";
        var stagedJournal = journal + "." + Guid.NewGuid().ToString("N");
        var hadJournal = File.Exists(journal);
        var ownsJournal = false;
        var completed = false;
        var stable = false;
        try
        {
            report?.Invoke("Preparing the validated replacement database…");
            await DesktopRuntime.CopyDatabaseAsync(backup.DatabasePath, temporary);
            Directory.CreateDirectory(recovery);
            if (hadJournal) File.Copy(journal, Path.Combine(recovery, "previous-recovery.json"), overwrite: false);
            report?.Invoke("Saving the original database and SQLite sidecar files…");
            foreach (var file in new[] { databasePath, databasePath + "-wal", databasePath + "-shm" })
            {
                if (!File.Exists(file)) continue;
                var saved = Path.Combine(recovery, Path.GetFileName(file));
                File.Copy(file, saved, overwrite: false);
                using (var copy = new FileStream(saved, FileMode.Open, FileAccess.Write, FileShare.None))
                    copy.Flush(flushToDisk: true);
                savedFiles.Add((file, saved));
            }
            // Data and backups can be on different mounts. Complete all safety copies before touching originals.
            await using (var output = new FileStream(stagedJournal, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                await JsonSerializer.SerializeAsync(output, new { databasePath, temporary, recovery });
                output.Flush(flushToDisk: true);
            }
            File.Move(stagedJournal, journal, overwrite: hadJournal);
            ownsJournal = true;
            report?.Invoke("Installing the replacement database…");
            foreach (var file in savedFiles) File.Delete(file.Original);
            File.Move(temporary, databasePath, overwrite: false);
            completed = true;
            stable = true;
            Console.WriteLine($"Backup restored. Previous database files retained in: {recovery}");
        }
        catch
        {
            if (ownsJournal)
                foreach (var file in savedFiles)
                    if (!File.Exists(file.Original)) File.Copy(file.Saved, file.Original, overwrite: false);
            stable = true;
            throw;
        }
        finally
        {
            if (File.Exists(stagedJournal)) File.Delete(stagedJournal);
            if ((!ownsJournal || stable) && File.Exists(temporary)) File.Delete(temporary);
            if (ownsJournal && stable && (!hadJournal || completed) && File.Exists(journal)) File.Delete(journal);
        }
    }
}
