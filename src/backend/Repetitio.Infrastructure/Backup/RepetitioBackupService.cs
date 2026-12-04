using System.Globalization;
using System.IO.Compression;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Repetitio.Infrastructure.Persistence;

namespace Repetitio.Infrastructure.Backup;

/// <summary>
/// Provides SQLite backup export, validation, and import operations.
/// </summary>
public sealed class RepetitioBackupService : IRepetitioBackupService
{
    private const string AutomaticShutdownBackupPrefix = "repetitio-auto-shutdown";
    private const int AutomaticBackupRetentionCount = 3;
    private const int DailyBackupRetentionCount = 3;
    private static readonly SemaphoreSlim RestoreGate = new(1, 1);
    private static readonly TimeSpan AutomaticBackupRetentionWindow = TimeSpan.FromDays(3);

    private static readonly JsonSerializerOptions ManifestJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true
    };

    private readonly RepetitioDbContext dbContext;
    private readonly BackupArchiveValidator validator;
    private readonly BackupOptions options;

    /// <summary>
    /// Initializes a new instance of the <see cref="RepetitioBackupService"/> class.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="validator">The backup archive validator.</param>
    /// <param name="options">The backup options.</param>
    public RepetitioBackupService(
        RepetitioDbContext dbContext,
        BackupArchiveValidator validator,
        IOptions<BackupOptions> options)
    {
        this.dbContext = dbContext;
        this.validator = validator;
        this.options = options.Value;
    }

    /// <inheritdoc />
    public async Task<BackupStatus> GetStatusAsync(CancellationToken cancellationToken = default)
    {
        var databasePath = GetDatabasePath();

        return new BackupStatus
        {
            DatabasePath = databasePath,
            DatabaseExists = File.Exists(databasePath),
            BackupDirectory = GetBackupDirectoryPath(),
            DatabaseSchemaVersion = await GetCurrentDatabaseSchemaVersionAsync(cancellationToken)
        };
    }

    /// <inheritdoc />
    public async Task<BackupExport> ExportAsync(CancellationToken cancellationToken = default)
    {
        await using var file = await ExportFileAsync(cancellationToken);
        using var memory = new MemoryStream();
        await file.Contents.CopyToAsync(memory, cancellationToken);
        return new BackupExport { FileName = file.FileName, Contents = memory.ToArray(), Manifest = file.Manifest };
    }

    /// <inheritdoc />
    public async Task<BackupFileExport> ExportFileAsync(CancellationToken cancellationToken = default)
    {
        var schemaVersion = await GetCurrentDatabaseSchemaVersionAsync(cancellationToken);
        var createdAt = DateTimeOffset.UtcNow;
        var manifest = CreateManifest(createdAt, schemaVersion);
        var tempDatabasePath = Path.Combine(Path.GetTempPath(), $"repetitio-export-{Guid.NewGuid():N}.db");

        try
        {
            BackupDatabaseToFile(tempDatabasePath);

            var databaseValidation = await validator.ValidateDatabaseAsync(
                tempDatabasePath,
                schemaVersion,
                manifest,
                cancellationToken);

            if (!databaseValidation.IsValid)
            {
                throw new InvalidOperationException(databaseValidation.Message);
            }

            var contents = await CreateArchiveFileAsync(tempDatabasePath, manifest, cancellationToken);
            return new BackupFileExport(CreateBackupFileName("repetitio-backup", createdAt), contents, manifest);
        }
        finally
        {
            DeleteIfExists(tempDatabasePath);
        }
    }

    /// <inheritdoc />
    public async Task<AutomaticBackupResult> CreateAutomaticShutdownBackupAsync(CancellationToken cancellationToken = default)
    {
        await using var backup = await ExportFileAsync(cancellationToken);
        var backupDirectory = GetBackupDirectoryPath();
        Directory.CreateDirectory(backupDirectory);

        var createdAt = DateTimeOffset.UtcNow;
        var fileName = CreateBackupFileName(AutomaticShutdownBackupPrefix, createdAt);
        var filePath = Path.Combine(backupDirectory, fileName);
        await PersistArchiveAsync(backup.Contents, filePath, cancellationToken);
        File.SetLastWriteTimeUtc(filePath, createdAt.UtcDateTime);

        var retainedCount = PruneAutomaticShutdownBackups(backupDirectory, createdAt.UtcDateTime);

        return new AutomaticBackupResult
        {
            FileName = fileName,
            FilePath = filePath,
            RetainedAutomaticBackupCount = retainedCount
        };
    }

    /// <inheritdoc />
    public async Task<bool> EnsureDailyBackupAsync(DateOnly utcDay, CancellationToken cancellationToken = default)
    {
        var directory = Path.Combine(GetBackupDirectoryPath(), "daily");
        Directory.CreateDirectory(directory);
        var fileName = utcDay.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + ".zip";
        var destination = Path.Combine(directory, fileName);
        var published = false;

        if (!File.Exists(destination))
        {
            await using var backup = await ExportFileAsync(cancellationToken);
            try
            {
                await PersistArchiveAsync(backup.Contents, destination, cancellationToken);
                published = true;
            }
            catch (IOException) when (File.Exists(destination))
            {
                // Another instance already published this day's archive.
            }
        }

        // Run after publication so a failed export cannot remove the previous backups.
        foreach (var oldBackup in Directory.EnumerateFiles(directory, "*.zip")
            .Where(path => DateOnly.TryParseExact(Path.GetFileNameWithoutExtension(path), "yyyy-MM-dd",
                CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
            .OrderByDescending(path => Path.GetFileName(path), StringComparer.Ordinal)
            .Skip(DailyBackupRetentionCount))
        {
            File.Delete(oldBackup);
        }

        return published;
    }

    /// <inheritdoc />
    public async Task<BackupValidationResult> ValidateAsync(
        Stream backupStream,
        CancellationToken cancellationToken = default)
    {
        using var validatedBackup = await validator.ValidateArchiveAsync(
            backupStream,
            await GetCurrentDatabaseSchemaVersionAsync(cancellationToken),
            cancellationToken);

        return validatedBackup.Validation;
    }

    /// <inheritdoc />
    public async Task<BackupImport> ImportAsync(Stream backupStream, CancellationToken cancellationToken = default)
    {
        var schemaVersion = await GetCurrentDatabaseSchemaVersionAsync(cancellationToken);
        using var validatedBackup = await validator.ValidateArchiveAsync(backupStream, schemaVersion, cancellationToken);

        if (!validatedBackup.Validation.IsValid)
        {
            return new BackupImport
            {
                Imported = false,
                Message = validatedBackup.Validation.Message,
                Validation = validatedBackup.Validation
            };
        }

        // Upgrade only the extracted copy; a migration failure cannot alter the live database.
        try
        {
            await using var importContext = new RepetitioDbContext(new DbContextOptionsBuilder<RepetitioDbContext>()
                .UseSqlite(CreateUnpooledConnectionString(validatedBackup.DatabasePath)).Options);
            if ((await importContext.Database.GetPendingMigrationsAsync(cancellationToken)).Any())
            {
                await importContext.Database.MigrateAsync(cancellationToken);
                var upgradedValidation = await validator.ValidateDatabaseAsync(validatedBackup.DatabasePath,
                    schemaVersion, CreateManifest(DateTimeOffset.UtcNow, schemaVersion), cancellationToken);
                if (!upgradedValidation.IsValid)
                    return new BackupImport { Imported = false, Message = upgradedValidation.Message, Validation = upgradedValidation };
            }
        }
        catch (Exception exception) when (exception is SqliteException or DbUpdateException or InvalidOperationException)
        {
            return new BackupImport { Imported = false, Message = "Backup could not be upgraded. The current database was not changed.",
                Validation = BackupValidationResult.Invalid("Backup migration failed: " + exception.Message) };
        }

        await RestoreGate.WaitAsync(cancellationToken);
        try
        {
            var backupDirectory = GetBackupDirectoryPath();
            Directory.CreateDirectory(backupDirectory);
            var preImportPath = Path.Combine(backupDirectory, CreateBackupFileName("repetitio-pre-import", DateTimeOffset.UtcNow));
            await using (var preImportBackup = await ExportFileAsync(cancellationToken))
                await PersistArchiveAsync(preImportBackup.Contents, preImportPath, cancellationToken);

            cancellationToken.ThrowIfCancellationRequested();
            RestoreDatabaseFromFile(validatedBackup.DatabasePath);

            return new BackupImport
            {
                Imported = true,
                Message = "Backup imported successfully.",
                PreImportBackupFileName = Path.GetFileName(preImportPath),
                Validation = validatedBackup.Validation
            };
        }
        finally
        {
            RestoreGate.Release();
        }
    }

    /// <summary>
    /// Creates a backup manifest.
    /// </summary>
    /// <param name="createdAt">The backup creation timestamp.</param>
    /// <param name="databaseSchemaVersion">The current database schema version.</param>
    /// <returns>The backup manifest.</returns>
    private static BackupManifest CreateManifest(DateTimeOffset createdAt, string databaseSchemaVersion)
    {
        return new BackupManifest
        {
            Application = BackupManifest.ExpectedApplication,
            SchemaVersion = BackupManifest.CurrentSchemaVersion,
            CreatedAt = createdAt,
            DatabaseSchemaVersion = databaseSchemaVersion
        };
    }

    /// <summary>
    /// Creates a timestamped backup file name.
    /// </summary>
    /// <param name="prefix">The file name prefix.</param>
    /// <param name="createdAt">The backup creation timestamp.</param>
    /// <returns>The backup file name.</returns>
    private static string CreateBackupFileName(string prefix, DateTimeOffset createdAt)
    {
        return $"{prefix}-{createdAt.UtcDateTime:yyyy-MM-dd-HHmmss-fff}-{Guid.NewGuid():N}.zip";
    }

    /// <summary>
    /// Deletes a file if it exists.
    /// </summary>
    /// <param name="path">The file path.</param>
    private static void DeleteIfExists(string path)
    {
        if (File.Exists(path))
        {
            SqliteConnection.ClearAllPools();
            File.Delete(path);
        }
    }

    /// <summary>
    /// Deletes automatic shutdown backups outside the retention policy.
    /// </summary>
    /// <param name="backupDirectory">The directory containing backup files.</param>
    /// <param name="nowUtc">The current UTC timestamp.</param>
    /// <returns>The number of retained automatic shutdown backup files.</returns>
    private static int PruneAutomaticShutdownBackups(string backupDirectory, DateTime nowUtc)
    {
        var cutoffUtc = nowUtc.Subtract(AutomaticBackupRetentionWindow);
        var automaticBackups = Directory
            .EnumerateFiles(backupDirectory, $"{AutomaticShutdownBackupPrefix}-*.zip", SearchOption.TopDirectoryOnly)
            .Select(path => new FileInfo(path))
            .OrderByDescending(file => file.LastWriteTimeUtc)
            .ToArray();

        foreach (var backup in automaticBackups.Where(file => file.LastWriteTimeUtc < cutoffUtc))
        {
            DeleteIfExists(backup.FullName);
        }

        var retainedBackups = Directory
            .EnumerateFiles(backupDirectory, $"{AutomaticShutdownBackupPrefix}-*.zip", SearchOption.TopDirectoryOnly)
            .Select(path => new FileInfo(path))
            .OrderByDescending(file => file.LastWriteTimeUtc)
            .ToArray();

        foreach (var backup in retainedBackups.Skip(AutomaticBackupRetentionCount))
        {
            DeleteIfExists(backup.FullName);
        }

        return Directory.EnumerateFiles(
            backupDirectory,
            $"{AutomaticShutdownBackupPrefix}-*.zip",
            SearchOption.TopDirectoryOnly).Count();
    }

    /// <summary>
    /// Creates the zip archive content.
    /// </summary>
    /// <param name="databasePath">The SQLite backup database path.</param>
    /// <param name="manifest">The backup manifest.</param>
    /// <param name="cancellationToken">A token used to cancel the operation.</param>
    /// <returns>A disk-backed archive stream owned by its caller.</returns>
    private static async Task<FileStream> CreateArchiveFileAsync(
        string databasePath,
        BackupManifest manifest,
        CancellationToken cancellationToken)
    {
        var zip = new FileStream(Path.Combine(Path.GetTempPath(), $"repetitio-export-{Guid.NewGuid():N}.zip"),
            FileMode.CreateNew, FileAccess.ReadWrite, FileShare.Read, 81920,
            FileOptions.Asynchronous | FileOptions.SequentialScan | FileOptions.DeleteOnClose);
        try
        {
            using (var archive = new ZipArchive(zip, ZipArchiveMode.Create, leaveOpen: true))
            {
                var manifestEntry = archive.CreateEntry("manifest.json", CompressionLevel.Optimal);
                await using (var manifestStream = manifestEntry.Open())
                {
                    await JsonSerializer.SerializeAsync(
                        manifestStream,
                        manifest,
                        ManifestJsonOptions,
                        cancellationToken);
                }

                var databaseEntry = archive.CreateEntry("repetitio.db", CompressionLevel.Optimal);
                await using var input = new FileStream(databasePath, FileMode.Open, FileAccess.Read, FileShare.Read, 81920, FileOptions.Asynchronous | FileOptions.SequentialScan);
                await using var output = databaseEntry.Open();
                await input.CopyToAsync(output, cancellationToken);
            }
            await zip.FlushAsync(cancellationToken);
            zip.Position = 0;
            return zip;
        }
        catch { await zip.DisposeAsync(); throw; }
    }

    /// <summary>Publish a complete, flushed ZIP without overwriting an existing backup.</summary>
    public static async Task PersistArchiveAsync(Stream source, string destination, CancellationToken cancellationToken = default)
    {
        var temporary = destination + ".pending-" + Guid.NewGuid().ToString("N");
        try
        {
            await using (var output = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, FileOptions.Asynchronous))
            {
                await source.CopyToAsync(output, cancellationToken);
                await output.FlushAsync(cancellationToken);
                output.Flush(flushToDisk: true);
            }
            File.Move(temporary, destination, overwrite: false);
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }

    /// <summary>
    /// Backs up the live SQLite database into a separate database file.
    /// </summary>
    /// <param name="destinationPath">The destination SQLite database path.</param>
    private void BackupDatabaseToFile(string destinationPath)
    {
        DeleteIfExists(destinationPath);

        using var sourceConnection = new SqliteConnection(GetConnectionString());
        using var destinationConnection = new SqliteConnection(CreateUnpooledConnectionString(destinationPath));
        sourceConnection.Open();
        destinationConnection.Open();
        sourceConnection.BackupDatabase(destinationConnection);
    }

    /// <summary>
    /// Restores a validated SQLite database into the live database.
    /// </summary>
    /// <param name="sourcePath">The validated SQLite database path.</param>
    private void RestoreDatabaseFromFile(string sourcePath)
    {
        using var sourceConnection = new SqliteConnection(CreateUnpooledConnectionString(sourcePath, SqliteOpenMode.ReadOnly));
        using var destinationConnection = new SqliteConnection(GetConnectionString());
        sourceConnection.Open();
        destinationConnection.Open();
        sourceConnection.BackupDatabase(destinationConnection);
    }

    /// <summary>
    /// Creates an unpooled SQLite connection string for temporary backup database files.
    /// </summary>
    /// <param name="databasePath">The SQLite database path.</param>
    /// <param name="mode">The SQLite open mode.</param>
    /// <returns>An unpooled SQLite connection string.</returns>
    private static string CreateUnpooledConnectionString(string databasePath, SqliteOpenMode mode = SqliteOpenMode.ReadWriteCreate)
    {
        return new SqliteConnectionStringBuilder
        {
            DataSource = databasePath,
            Mode = mode,
            Pooling = false
        }.ToString();
    }

    /// <summary>
    /// Gets the configured SQLite connection string.
    /// </summary>
    /// <returns>The configured SQLite connection string.</returns>
    private string GetConnectionString()
    {
        return dbContext.Database.GetConnectionString()
            ?? throw new InvalidOperationException("Repetitio database connection string is not configured.");
    }

    /// <summary>
    /// Gets the resolved SQLite database file path.
    /// </summary>
    /// <returns>The resolved SQLite database path.</returns>
    private string GetDatabasePath()
    {
        var builder = new SqliteConnectionStringBuilder(GetConnectionString());

        return Path.GetFullPath(builder.DataSource);
    }

    /// <summary>
    /// Gets the resolved backup directory path.
    /// </summary>
    /// <returns>The resolved backup directory path.</returns>
    private string GetBackupDirectoryPath()
    {
        return Path.GetFullPath(options.Directory);
    }

    /// <summary>
    /// Gets the latest applied Entity Framework migration.
    /// </summary>
    /// <param name="cancellationToken">A token used to cancel the operation.</param>
    /// <returns>The current database schema version.</returns>
    private async Task<string> GetCurrentDatabaseSchemaVersionAsync(CancellationToken cancellationToken)
    {
        var migrations = await dbContext.Database.GetAppliedMigrationsAsync(cancellationToken);

        return migrations.LastOrDefault() ?? string.Empty;
    }
}
