using System.Security.Cryptography;
using System.Text;
using System.Net;
using System.Net.Sockets;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Repetitio.Application.Wiki;
using Repetitio.Domain.Wiki;
using Repetitio.Infrastructure.Persistence;

namespace Repetitio.Api.Endpoints;

/// <summary>
/// Maps wiki repository API endpoints.
/// </summary>
public static partial class WikiEndpoints
{
    private const long MaxWikiImageBytes = 10 * 1024 * 1024;
    private const int MaxBatchImportPageCount = 500;
    private const int MaximumSortOrder = 100000;
    private const string UpdatedNewestSort = "updated-newest";
    private const string UpdatedOldestSort = "updated-oldest";
    private const string TitleSort = "title";
    private const string TreeSort = "tree";

    /// <summary>
    /// Adds wiki repository endpoints to the application.
    /// </summary>
    /// <param name="app">The endpoint route builder.</param>
    /// <returns>The same endpoint route builder for chaining.</returns>
    public static IEndpointRouteBuilder MapWikiEndpoints(this IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup("/api/wiki").WithTags("Wiki");

        group.MapGet("/", GetWikiPagesAsync).WithName("GetWikiPages");
        group.MapGet("/tree", GetWikiTreeAsync).WithName("GetWikiTree");
        group.MapGet("/images/{id:guid}", GetWikiImageAsync).WithName("GetWikiImage");
        group.MapGet("/{id:guid}", GetWikiPageAsync).WithName("GetWikiPage");
        group.MapPost("/", CreateWikiPageAsync).WithName("CreateWikiPage");
        group.MapPost("/batch", ImportWikiPagesAsync).WithName("ImportWikiPages");
        group.MapPost("/images", UploadWikiImageAsync).DisableAntiforgery().WithName("UploadWikiImage");
        group.MapPost("/images/remote", ImportRemoteImageAsync);
        group.MapPut("/{id:guid}", UpdateWikiPageAsync).WithName("UpdateWikiPage");
        group.MapPatch("/{id:guid}/golden", SetWikiGoldenAsync).WithName("SetWikiGolden");
        group.MapPatch("/{id:guid}/studied", SetWikiStudiedAsync).WithName("SetWikiStudied");
        group.MapPut("/{id:guid}/practice", UpdateWikiPracticeAsync).WithName("UpdateWikiPractice");
        group.MapPost("/{id:guid}/practice/{kind}/{itemId:guid}/change", ChangeWikiPracticeItemAsync);
        group.MapGet("/{id:guid}/json", GetWikiJsonAsync);
        group.MapPut("/{id:guid}/json", UpdateWikiJsonAsync);
        group.MapDelete("/{id:guid}", DeleteWikiPageAsync).WithName("DeleteWikiPage");

        return app;
    }

    /// <summary>
    /// Returns wiki pages with optional search and pagination.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="search">The optional text search.</param>
    /// <param name="parentId">The optional parent page filter.</param>
    /// <param name="includeArchived">Whether archived pages are included.</param>
    /// <param name="sort">The requested sort mode.</param>
    /// <param name="page">The one-based page number.</param>
    /// <param name="pageSize">The number of wiki pages per page.</param>
    /// <returns>The paged wiki page responses.</returns>
    private static async Task<IResult> GetWikiPagesAsync(
        RepetitioDbContext dbContext,
        string? search,
        Guid? parentId,
        bool includeArchived = false,
        string? sort = null,
        int page = 1,
        int pageSize = 20)
    {
        var query = dbContext.WikiPages
            .AsNoTracking()
            .Include(wikiPage => wikiPage.Sources)
            .AsQueryable();

        if (!includeArchived)
        {
            query = query.Where(wikiPage => !wikiPage.IsArchived);
        }

        if (parentId is not null)
        {
            query = query.Where(wikiPage => wikiPage.ParentId == parentId);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var matchingIds = await SearchWikiPageIdsAsync(dbContext, search);

            if (matchingIds.Count > 0)
            {
                query = query.Where(wikiPage => matchingIds.Contains(wikiPage.Id));
            }
            else
            {
                var normalizedSearch = search.Trim();
                query = query.Where(wikiPage =>
                    wikiPage.Title.Contains(normalizedSearch)
                    || wikiPage.Path.Contains(normalizedSearch)
                    || (wikiPage.Summary != null && wikiPage.Summary.Contains(normalizedSearch))
                    || wikiPage.ContentMarkdown.Contains(normalizedSearch)
                    || wikiPage.Sources.Any(source =>
                        source.Title.Contains(normalizedSearch)
                        || (source.Type != null && source.Type.Contains(normalizedSearch))
                        || (source.Author != null && source.Author.Contains(normalizedSearch))
                        || (source.Locator != null && source.Locator.Contains(normalizedSearch))
                        || (source.Notes != null && source.Notes.Contains(normalizedSearch))));
            }
        }

        var normalizedPage = NormalizePage(page);
        var normalizedPageSize = NormalizePageSize(pageSize);
        var totalCount = await query.CountAsync();
        var pages = await ApplySort(query, sort)
            .Skip((normalizedPage - 1) * normalizedPageSize)
            .Take(normalizedPageSize)
            .ToListAsync();
        var childCounts = await GetChildCountsAsync(dbContext, pages.Select(wikiPage => wikiPage.Id).ToArray());

        return Results.Ok(new PagedWikiPageResponse
        {
            Items = pages.Select(wikiPage => ToResponse(wikiPage, childCounts.GetValueOrDefault(wikiPage.Id))).ToArray(),
            TotalCount = totalCount,
            Page = normalizedPage,
            PageSize = normalizedPageSize
        });
    }

    /// <summary>
    /// Returns the full wiki navigation tree.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="includeArchived">Whether archived pages are included.</param>
    /// <returns>The wiki tree nodes in display order.</returns>
    private static async Task<IResult> GetWikiTreeAsync(RepetitioDbContext dbContext, bool includeArchived = false)
    {
        var query = dbContext.WikiPages.AsNoTracking().AsQueryable();

        if (!includeArchived)
        {
            query = query.Where(wikiPage => !wikiPage.IsArchived);
        }

        var nodes = await query
            .OrderBy(wikiPage => wikiPage.Path)
            .ThenBy(wikiPage => wikiPage.SortOrder)
            .ThenBy(wikiPage => wikiPage.Title)
            .Select(wikiPage => new WikiTreeNodeResponse
            {
                Id = wikiPage.Id,
                ParentId = wikiPage.ParentId,
                Title = wikiPage.Title,
                Path = wikiPage.Path,
                Depth = wikiPage.Depth,
                SortOrder = wikiPage.SortOrder,
                UpdatedAt = wikiPage.UpdatedAt,
                IsStudied = wikiPage.IsStudied,
                IsGolden = wikiPage.IsGolden
            })
            .ToArrayAsync();

        return Results.Ok(nodes);
    }

    /// <summary>
    /// Returns one wiki page.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="id">The wiki page identifier.</param>
    /// <returns>The wiki page response when found.</returns>
    private static async Task<IResult> GetWikiPageAsync(RepetitioDbContext dbContext, Guid id)
    {
        var wikiPage = await WikiPageDetailsQuery(dbContext)
            .AsNoTracking()
            .FirstOrDefaultAsync(page => page.Id == id);

        if (wikiPage is null)
        {
            return Results.NotFound();
        }

        var childCount = await dbContext.WikiPages.CountAsync(page => page.ParentId == id);

        return Results.Ok(ToResponse(wikiPage, childCount));
    }

    private static async Task<IResult> SetWikiGoldenAsync(
        RepetitioDbContext dbContext, Guid id, WikiGoldenRequest request)
    {
        var updated = await dbContext.WikiPages
            .Where(page => page.Id == id && !page.QuizQuestions.Any() && !page.Flashcards.Any())
            .ExecuteUpdateAsync(setters => setters.SetProperty(page => page.IsGolden, request.IsGolden));
        if (updated != 0) return Results.Ok(request);
        return await dbContext.WikiPages.AnyAsync(page => page.Id == id)
            ? Results.Conflict(new { message = "Golden can only be set manually on pages without quizzes or flashcards." })
            : Results.NotFound();
    }

    private static async Task<IResult> SetWikiStudiedAsync(
        RepetitioDbContext dbContext, Guid id, WikiStudiedRequest request)
    {
        // Update only the marker, preserving article content, edit versions and practice history.
        var updated = await dbContext.WikiPages.Where(page => page.Id == id)
            .ExecuteUpdateAsync(setters => setters.SetProperty(page => page.IsStudied, request.IsStudied));
        return updated == 0 ? Results.NotFound() : Results.Ok(request);
    }

    /// <summary>
    /// Returns one locally stored wiki image.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="id">The image identifier.</param>
    /// <returns>The image bytes when found.</returns>
    private static async Task<IResult> GetWikiImageAsync(RepetitioDbContext dbContext, Guid id)
    {
        var image = await dbContext.WikiImages.AsNoTracking().FirstOrDefaultAsync(wikiImage => wikiImage.Id == id);

        if (image is null)
        {
            return Results.NotFound();
        }

        return Results.File(image.Data, image.ContentType, image.FileName, enableRangeProcessing: true);
    }

    /// <summary>
    /// Uploads a locally stored wiki image and returns markdown for embedding it.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="file">The uploaded image file.</param>
    /// <returns>The stored image metadata and markdown snippet.</returns>
    private static async Task<IResult> UploadWikiImageAsync(RepetitioDbContext dbContext, IFormFile file)
    {
        if (file.Length <= 0)
        {
            return Results.BadRequest("Image file is required.");
        }

        if (file.Length > MaxWikiImageBytes)
        {
            return Results.BadRequest("Wiki images can be at most 10 MB.");
        }

        var contentType = NormalizeImageContentType(file.ContentType, file.FileName);

        if (contentType is null)
        {
            return Results.BadRequest("Supported wiki image types are PNG, JPEG, WEBP, and GIF.");
        }

        await using var imageStream = file.OpenReadStream();
        using var memoryStream = new MemoryStream();
        await imageStream.CopyToAsync(memoryStream);
        var bytes = memoryStream.ToArray();

        if (!ImageSignatureMatches(contentType, bytes))
        {
            return Results.BadRequest("Image content does not match a supported image format.");
        }

        var sha256 = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        var existingImage = await dbContext.WikiImages.FirstOrDefaultAsync(image => image.Sha256 == sha256);

        if (existingImage is not null)
        {
            return Results.Ok(ToImageResponse(existingImage));
        }

        var now = DateTime.UtcNow;
        var image = new WikiImage
        {
            Id = Guid.NewGuid(),
            FileName = SanitizeImageFileName(file.FileName, contentType),
            ContentType = contentType,
            Sha256 = sha256,
            SizeBytes = bytes.LongLength,
            Data = bytes,
            CreatedAt = now
        };

        dbContext.WikiImages.Add(image);
        await dbContext.SaveChangesAsync();

        return Results.Created($"/api/wiki/images/{image.Id}", ToImageResponse(image));
    }

    private sealed record RemoteImageRequest(string Url, bool HttpsOnly = false);

    private static async Task<IResult> ImportRemoteImageAsync(RepetitioDbContext dbContext, RemoteImageRequest request)
    {
        if (!Uri.TryCreate(request.Url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")
            || !string.IsNullOrEmpty(uri.UserInfo) || (request.HttpsOnly && uri.Scheme != "https"))
            return Results.BadRequest(request.HttpsOnly ? "Use a public HTTPS image URL." : "Use a public HTTP or HTTPS image URL.");
        using var handler = new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseProxy = false,
            // Resolve and connect to the validated address to avoid DNS rebinding and local network access.
            ConnectCallback = async (context, token) =>
            {
                var addresses = await Dns.GetHostAddressesAsync(context.DnsEndPoint.Host, token);
                var address = addresses.FirstOrDefault(IsPublicImageAddress)
                    ?? throw new HttpRequestException("Only public image hosts are supported.");
                var socket = new Socket(address.AddressFamily, SocketType.Stream, ProtocolType.Tcp);
                try { await socket.ConnectAsync(address, context.DnsEndPoint.Port, token); return new NetworkStream(socket, ownsSocket: true); }
                catch { socket.Dispose(); throw; }
            }
        };
        using var client = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(20) };
        client.DefaultRequestHeaders.UserAgent.ParseAdd("Repetitio/1.0 (Local Wiki image import)");
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        try
        {
            for (var redirect = 0; redirect < 4; redirect++)
            {
                using var response = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
                if ((int)response.StatusCode is >= 300 and < 400 && response.Headers.Location is Uri location)
                {
                    uri = new Uri(uri, location);
                    if (uri.Scheme is not ("http" or "https") || !string.IsNullOrEmpty(uri.UserInfo)
                        || (request.HttpsOnly && uri.Scheme != "https"))
                        return Results.BadRequest("The image redirected to an unsupported URL.");
                    continue;
                }
                if (!response.IsSuccessStatusCode) return Results.BadRequest("The image host refused the download. Upload the image file instead.");
                if (response.Content.Headers.ContentLength > MaxWikiImageBytes) return Results.BadRequest("Wiki images can be at most 10 MB.");
                await using var source = await response.Content.ReadAsStreamAsync(timeout.Token);
                using var data = new MemoryStream();
                var buffer = new byte[81920];
                int count;
                while ((count = await source.ReadAsync(buffer, timeout.Token)) > 0)
                {
                    if (data.Length + count > MaxWikiImageBytes) return Results.BadRequest("Wiki images can be at most 10 MB.");
                    data.Write(buffer, 0, count);
                }
                data.Position = 0;
                var fileName = Path.GetFileName(uri.LocalPath);
                var file = new FormFile(data, 0, data.Length, "file", string.IsNullOrWhiteSpace(fileName) ? "web-image" : fileName)
                { Headers = new HeaderDictionary(), ContentType = response.Content.Headers.ContentType?.MediaType ?? "application/octet-stream" };
                return await UploadWikiImageAsync(dbContext, file);
            }
        }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or IOException)
        { return Results.BadRequest("Unable to download this image. Copy the image itself or upload a file instead."); }
        return Results.BadRequest("Too many image redirects.");
    }

    private static bool IsPublicImageAddress(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        var bytes = address.GetAddressBytes();
        if (address.AddressFamily == AddressFamily.InterNetworkV6)
            return (bytes[0] & 0xe0) == 0x20; // Global unicast only.
        return !IPAddress.IsLoopback(address) && bytes[0] is not (0 or 10 or 127) && bytes[0] < 224
            && !(bytes[0] == 169 && bytes[1] == 254) && !(bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31)
            && !(bytes[0] == 192 && bytes[1] == 168) && !(bytes[0] == 100 && bytes[1] >= 64 && bytes[1] <= 127);
    }

    /// <summary>
    /// Creates a wiki page.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="request">The create request.</param>
    /// <returns>The created wiki page response.</returns>
    private static async Task<IResult> CreateWikiPageAsync(RepetitioDbContext dbContext, CreateWikiPageRequest request)
    {
        if (!EndpointValidation.HasText(request.Title))
        {
            return Results.BadRequest("Title is required.");
        }

        var sourceError = ValidateWikiSources(request.Sources);

        if (sourceError is not null)
        {
            return Results.BadRequest(sourceError);
        }

        var practiceInsertError = ValidateWikiPracticeInserts(request.QuizQuestions, request.Flashcards);

        if (practiceInsertError is not null)
        {
            return Results.BadRequest(practiceInsertError);
        }

        var parent = request.ParentId is null
            ? null
            : await dbContext.WikiPages.FirstOrDefaultAsync(page => page.Id == request.ParentId);

        if (request.ParentId is not null && parent is null)
        {
            return Results.BadRequest("Parent wiki page does not exist.");
        }

        var now = DateTime.UtcNow;
        var slug = await CreateUniqueSlugAsync(dbContext, request.Slug, request.Title, request.ParentId, null);
        var wikiPage = new WikiPage
        {
            Id = Guid.NewGuid(),
            ParentId = request.ParentId,
            Title = request.Title.Trim(),
            Slug = slug,
            Path = BuildPath(parent, slug),
            Depth = parent is null ? 0 : parent.Depth + 1,
            SortOrder = await GetNextSortOrderAsync(dbContext, request.ParentId),
            Summary = TrimOptional(request.Summary),
            ContentMarkdown = TrimContent(request.ContentMarkdown),
            CreatedAt = now,
            UpdatedAt = now
        };

        ApplyWikiSources(wikiPage, request.Sources, now);
        ApplyWikiPracticeInserts(wikiPage, request.QuizQuestions, request.Flashcards, now);
        dbContext.WikiPages.Add(wikiPage);
        await dbContext.SaveChangesAsync();

        return Results.Created($"/api/wiki/{wikiPage.Id}", ToResponse(wikiPage, 0));
    }

    /// <summary>
    /// Imports multiple wiki pages from a nested JSON tree.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="request">The batch import request.</param>
    /// <returns>The batch import summary.</returns>
    private static async Task<IResult> ImportWikiPagesAsync(RepetitioDbContext dbContext, ImportWikiPagesRequest request)
    {
        if (request.Pages.Count == 0)
        {
            return Results.BadRequest("At least one wiki page is required.");
        }

        var requestedPageCount = CountImportNodes(request.Pages);

        if (requestedPageCount > MaxBatchImportPageCount)
        {
            return Results.BadRequest($"A single wiki import can contain at most {MaxBatchImportPageCount} pages.");
        }

        var validationError = ValidateImportNodes(request.Pages);

        if (validationError is not null)
        {
            return Results.BadRequest(validationError);
        }

        var parent = request.ParentId is null
            ? null
            : await dbContext.WikiPages.FirstOrDefaultAsync(page => page.Id == request.ParentId);

        if (request.ParentId is not null && parent is null)
        {
            return Results.BadRequest("Parent wiki page does not exist.");
        }

        var now = DateTime.UtcNow;
        var reservedSlugsByParent = new Dictionary<string, HashSet<string>>();
        var createdPages = new List<WikiPage>(requestedPageCount);
        var rootPages = new List<WikiPage>();

        await using var transaction = await dbContext.Database.BeginTransactionAsync();
        await ImportWikiNodesAsync(
            dbContext,
            request.Pages,
            parent,
            request.ParentId,
            now,
            reservedSlugsByParent,
            createdPages,
            rootPages,
            true);

        await dbContext.SaveChangesAsync();
        await transaction.CommitAsync();

        return Results.Ok(new ImportWikiPagesResponse
        {
            ImportedCount = createdPages.Count,
            RootPages = rootPages.Select(page => ToResponse(page, page.Children.Count)).ToArray()
        });
    }

    /// <summary>
    /// Updates a wiki page and refreshes descendant paths when needed.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="id">The wiki page identifier.</param>
    /// <param name="request">The update request.</param>
    /// <returns>The updated wiki page response when found.</returns>
    private static async Task<IResult> UpdateWikiPageAsync(
        RepetitioDbContext dbContext,
        Guid id,
        UpdateWikiPageRequest request)
    {
        if (!EndpointValidation.HasText(request.Title))
        {
            return Results.BadRequest("Title is required.");
        }

        var sourceError = ValidateWikiSources(request.Sources);

        if (sourceError is not null)
        {
            return Results.BadRequest(sourceError);
        }

        var practiceInsertError = ValidateWikiPracticeInserts(request.QuizQuestions, request.Flashcards);

        if (practiceInsertError is not null)
        {
            return Results.BadRequest(practiceInsertError);
        }

        var wikiPage = await dbContext.WikiPages.FirstOrDefaultAsync(page => page.Id == id);

        if (wikiPage is null)
        {
            return Results.NotFound();
        }

        if (request.ParentId == id)
        {
            return Results.BadRequest("A wiki page cannot be its own parent.");
        }

        var parent = request.ParentId is null
            ? null
            : await dbContext.WikiPages.FirstOrDefaultAsync(page => page.Id == request.ParentId);

        if (request.ParentId is not null && parent is null)
        {
            return Results.BadRequest("Parent wiki page does not exist.");
        }

        if (parent is not null && parent.Path.StartsWith($"{wikiPage.Path}/", StringComparison.OrdinalIgnoreCase))
        {
            return Results.BadRequest("A wiki page cannot be moved under its own descendant.");
        }

        var slug = await CreateUniqueSlugAsync(dbContext, request.Slug, request.Title, request.ParentId, id);
        var now = DateTime.UtcNow;

        await using var transaction = await dbContext.Database.BeginTransactionAsync();

        await ApplyWikiPageUpdateAsync(dbContext, wikiPage, request, parent, slug, now);
        await dbContext.SaveChangesAsync();
        await transaction.CommitAsync();

        var childCount = await dbContext.WikiPages.CountAsync(page => page.ParentId == id);
        return Results.Ok(ToResponse(wikiPage, childCount));
    }

    private static async Task ApplyWikiPageUpdateAsync(RepetitioDbContext dbContext, WikiPage wikiPage,
        UpdateWikiPageRequest request, WikiPage? parent, string slug, DateTime now, bool replaceSources = true, bool replacePractice = true)
    {
        var oldPath = wikiPage.Path;
        var oldDepth = wikiPage.Depth;
        var newPath = BuildPath(parent, slug);
        var newDepth = parent is null ? 0 : parent.Depth + 1;
        wikiPage.ParentId = request.ParentId;
        wikiPage.Title = request.Title.Trim();
        wikiPage.Slug = slug;
        wikiPage.Path = newPath;
        wikiPage.Depth = newDepth;
        wikiPage.SortOrder = Math.Clamp(request.SortOrder, 0, MaximumSortOrder);
        wikiPage.Summary = TrimOptional(request.Summary);
        wikiPage.ContentMarkdown = TrimContent(request.ContentMarkdown);
        wikiPage.IsArchived = request.IsArchived;
        wikiPage.UpdatedAt = now;
        if (replaceSources) await ReplaceWikiSourcesAsync(dbContext, wikiPage, request.Sources, now);
        if (replacePractice) await ReplaceWikiPracticeInsertsAsync(dbContext, wikiPage, request.QuizQuestions, request.Flashcards, now);

        if (!string.Equals(oldPath, newPath, StringComparison.Ordinal) || oldDepth != newDepth)
        {
            await UpdateDescendantPathsAsync(dbContext, oldPath, newPath, oldDepth, newDepth, now);
        }

    }

    /// <summary>
    /// Deletes a wiki page and all descendant pages.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="id">The wiki page identifier.</param>
    /// <returns>No content when the page was deleted.</returns>
    private static async Task<IResult> DeleteWikiPageAsync(RepetitioDbContext dbContext, Guid id)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync();
        var wikiPage = await dbContext.WikiPages.FirstOrDefaultAsync(page => page.Id == id);

        if (wikiPage is null)
        {
            return Results.NotFound();
        }

        var pagesToDelete = await dbContext.WikiPages
            .Where(page => page.Id == id || page.Path.StartsWith($"{wikiPage.Path}/"))
            .ToListAsync();

        var imageCandidates = pagesToDelete.SelectMany(page => ImageCounts(page.ContentMarkdown).Keys).ToHashSet();
        dbContext.WikiPages.RemoveRange(pagesToDelete);
        await dbContext.SaveChangesAsync();

        if (imageCandidates.Count > 0)
        {
            // Problems renders Wiki Markdown too, so its saved links also keep an image alive.
            var problemMarkdown = dbContext.SystemDesignProblems.Select(problem =>
                (problem.PromptMarkdown ?? "") + "\n" + (problem.LearningItem.Description ?? "") + "\n"
                + (problem.SampleSolutionMarkdown ?? "") + "\n" + (problem.FunctionalRequirementsMarkdown ?? "") + "\n"
                + (problem.NonFunctionalRequirementsMarkdown ?? "") + "\n" + (problem.ConstraintsMarkdown ?? "") + "\n"
                + (problem.CapacityEstimatesMarkdown ?? "") + "\n" + (problem.ApiDesignMarkdown ?? "") + "\n"
                + (problem.DataModelMarkdown ?? "") + "\n" + (problem.ArchitectureMarkdown ?? "") + "\n"
                + (problem.ScalingStrategyMarkdown ?? "") + "\n" + (problem.TradeoffsMarkdown ?? ""));
            var remainingMarkdown = dbContext.WikiPages.Select(page => page.ContentMarkdown).Concat(problemMarkdown)
                .Where(markdown => markdown.Contains("wiki-image:") || markdown.Contains("/api/wiki/images/"))
                .AsAsyncEnumerable();
            await foreach (var markdown in remainingMarkdown)
            {
                imageCandidates.ExceptWith(ImageCounts(markdown).Keys);
                if (imageCandidates.Count == 0) break;
            }

            foreach (var ids in imageCandidates.Chunk(256))
                await dbContext.WikiImages.Where(image => ids.Contains(image.Id)).ExecuteDeleteAsync();
        }

        await transaction.CommitAsync();
        return Results.NoContent();
    }

    /// <summary>
    /// Uses the SQLite FTS index to find matching wiki page identifiers.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="search">The raw search value.</param>
    /// <returns>Matching wiki page identifiers ordered by search rank.</returns>
    private static async Task<IReadOnlyCollection<Guid>> SearchWikiPageIdsAsync(RepetitioDbContext dbContext, string search)
    {
        var ftsQuery = BuildFtsQuery(search);

        var ids = new List<Guid>();
        var connection = dbContext.Database.GetDbConnection();
        var shouldClose = connection.State != System.Data.ConnectionState.Open;

        if (ftsQuery.Length > 0 && shouldClose)
        {
            await connection.OpenAsync();
        }

        if (ftsQuery.Length > 0)
        {
            try
            {
                await using var command = connection.CreateCommand();
                command.CommandText = """
                    SELECT WikiPageId
                    FROM WikiPageSearch
                    WHERE WikiPageSearch MATCH $search
                    ORDER BY bm25(WikiPageSearch)
                    LIMIT 500;
                    """;
                var parameter = command.CreateParameter();
                parameter.ParameterName = "$search";
                parameter.Value = ftsQuery;
                command.Parameters.Add(parameter);

                await using var reader = await command.ExecuteReaderAsync();

                while (await reader.ReadAsync())
                {
                    if (Guid.TryParse(reader.GetString(0), out var id))
                    {
                        ids.Add(id);
                    }
                }
            }
            catch (SqliteException)
            {
                // Fall back to ordinary source search below when the optional FTS index is unavailable.
            }
            finally
            {
                if (shouldClose)
                {
                    await connection.CloseAsync();
                }
            }
        }

        var normalizedSearch = search.Trim();
        var sourceIds = await dbContext.WikiSources
            .AsNoTracking()
            .Where(source =>
                source.Title.Contains(normalizedSearch)
                || (source.Type != null && source.Type.Contains(normalizedSearch))
                || (source.Author != null && source.Author.Contains(normalizedSearch))
                || (source.Locator != null && source.Locator.Contains(normalizedSearch))
                || (source.Notes != null && source.Notes.Contains(normalizedSearch)))
            .Select(source => source.WikiPageId)
            .Take(500)
            .ToArrayAsync();

        ids.AddRange(sourceIds);

        return ids.Distinct().ToArray();
    }

    /// <summary>
    /// Imports wiki nodes recursively.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="nodes">The nodes to import.</param>
    /// <param name="parent">The optional parent page entity.</param>
    /// <param name="parentId">The optional parent page identifier.</param>
    /// <param name="createdAt">The creation timestamp.</param>
    /// <param name="reservedSlugsByParent">The slug cache for this import.</param>
    /// <param name="createdPages">All created pages.</param>
    /// <param name="rootPages">Created pages directly under the requested parent.</param>
    /// <param name="collectAsRoot">Whether imported nodes should be returned as root import pages.</param>
    /// <returns>A task representing the asynchronous operation.</returns>
    private static async Task ImportWikiNodesAsync(
        RepetitioDbContext dbContext,
        IEnumerable<ImportWikiPageNodeRequest> nodes,
        WikiPage? parent,
        Guid? parentId,
        DateTime createdAt,
        IDictionary<string, HashSet<string>> reservedSlugsByParent,
        ICollection<WikiPage> createdPages,
        ICollection<WikiPage> rootPages,
        bool collectAsRoot)
    {
        var sortOrder = await GetNextSortOrderAsync(dbContext, parentId);

        foreach (var node in nodes)
        {
            var slug = await CreateUniqueSlugAsync(
                dbContext,
                node.Slug,
                node.Title,
                parentId,
                null,
                reservedSlugsByParent);
            var page = new WikiPage
            {
                Id = Guid.NewGuid(),
                ParentId = parentId,
                Parent = parent,
                Title = node.Title.Trim(),
                Slug = slug,
                Path = BuildPath(parent, slug),
                Depth = parent is null ? 0 : parent.Depth + 1,
                SortOrder = sortOrder++,
                Summary = TrimOptional(node.Summary),
                ContentMarkdown = TrimContent(node.ContentMarkdown),
                CreatedAt = createdAt,
                UpdatedAt = createdAt
            };

            dbContext.WikiPages.Add(page);
            ApplyWikiSources(page, node.Sources, createdAt);
            ApplyWikiPracticeInserts(page, node.QuizQuestions, node.Flashcards, createdAt);
            createdPages.Add(page);

            if (collectAsRoot)
            {
                rootPages.Add(page);
            }

            if (node.Children?.Count > 0)
            {
                await ImportWikiNodesAsync(
                    dbContext,
                    node.Children,
                    page,
                    page.Id,
                    createdAt,
                    reservedSlugsByParent,
                    createdPages,
                    rootPages,
                    false);
            }
        }
    }

    /// <summary>
    /// Converts free-form text into a safe SQLite FTS query.
    /// </summary>
    /// <param name="search">The raw search text.</param>
    /// <returns>A prefix-token FTS query.</returns>
    private static string BuildFtsQuery(string search)
    {
        var tokens = search
            .Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(token => new string(token.Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant())
            .Where(token => token.Length > 0)
            .Take(8)
            .ToArray();

        return string.Join(" OR ", tokens.Select(token => $"{token}*"));
    }

    /// <summary>
    /// Creates a unique slug for a sibling group.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="requestedSlug">The optional requested slug.</param>
    /// <param name="title">The title fallback.</param>
    /// <param name="parentId">The target parent page identifier.</param>
    /// <param name="currentPageId">The page being updated, when any.</param>
    /// <returns>A slug unique under the parent page.</returns>
    private static async Task<string> CreateUniqueSlugAsync(
        RepetitioDbContext dbContext,
        string? requestedSlug,
        string title,
        Guid? parentId,
        Guid? currentPageId)
    {
        return await CreateUniqueSlugAsync(dbContext, requestedSlug, title, parentId, currentPageId, null);
    }

    /// <summary>
    /// Creates a unique slug for a sibling group and considers unsaved imported pages.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="requestedSlug">The optional requested slug.</param>
    /// <param name="title">The title fallback.</param>
    /// <param name="parentId">The target parent page identifier.</param>
    /// <param name="currentPageId">The page being updated, when any.</param>
    /// <param name="reservedSlugsByParent">Slugs already reserved in the current batch.</param>
    /// <returns>A slug unique under the parent page.</returns>
    private static async Task<string> CreateUniqueSlugAsync(
        RepetitioDbContext dbContext,
        string? requestedSlug,
        string title,
        Guid? parentId,
        Guid? currentPageId,
        IDictionary<string, HashSet<string>>? reservedSlugsByParent)
    {
        var baseSlug = CreateSlug(EndpointValidation.HasText(requestedSlug) ? requestedSlug! : title);
        var slug = baseSlug;
        var suffix = 2;
        var reservedSlugs = reservedSlugsByParent is null
            ? null
            : await GetReservedSlugsAsync(dbContext, parentId, currentPageId, reservedSlugsByParent);

        while ((reservedSlugs is not null && reservedSlugs.Contains(slug))
            || await dbContext.WikiPages.AnyAsync(page =>
                page.ParentId == parentId
                && page.Slug == slug
                && (currentPageId == null || page.Id != currentPageId)))
        {
            slug = $"{baseSlug}-{suffix++}";
        }

        reservedSlugs?.Add(slug);

        return slug;
    }

    /// <summary>
    /// Gets already reserved slugs for an import sibling group.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="parentId">The parent page identifier.</param>
    /// <param name="currentPageId">The current page identifier when updating.</param>
    /// <param name="reservedSlugsByParent">The reservation cache.</param>
    /// <returns>Reserved slugs for the sibling group.</returns>
    private static async Task<HashSet<string>> GetReservedSlugsAsync(
        RepetitioDbContext dbContext,
        Guid? parentId,
        Guid? currentPageId,
        IDictionary<string, HashSet<string>> reservedSlugsByParent)
    {
        var parentKey = CreateParentSlugKey(parentId);

        if (reservedSlugsByParent.TryGetValue(parentKey, out var reservedSlugs))
        {
            return reservedSlugs;
        }

        var existingSlugs = await dbContext.WikiPages
            .Where(page => page.ParentId == parentId && (currentPageId == null || page.Id != currentPageId))
            .Select(page => page.Slug)
            .ToListAsync();
        reservedSlugs = existingSlugs.ToHashSet(StringComparer.OrdinalIgnoreCase);
        reservedSlugsByParent[parentKey] = reservedSlugs;

        return reservedSlugs;
    }

    /// <summary>
    /// Creates a dictionary key for a sibling group.
    /// </summary>
    /// <param name="parentId">The optional parent page identifier.</param>
    /// <returns>A stable sibling group key.</returns>
    private static string CreateParentSlugKey(Guid? parentId)
    {
        return parentId?.ToString("D") ?? "root";
    }

    /// <summary>
    /// Creates a URL-friendly slug.
    /// </summary>
    /// <param name="value">The source text.</param>
    /// <returns>A normalized slug.</returns>
    private static string CreateSlug(string value)
    {
        var builder = new StringBuilder();
        var previousWasDash = false;

        foreach (var character in value.Trim().ToLowerInvariant())
        {
            if (char.IsLetterOrDigit(character))
            {
                builder.Append(character);
                previousWasDash = false;
                continue;
            }

            if (!previousWasDash)
            {
                builder.Append('-');
                previousWasDash = true;
            }
        }

        var slug = builder.ToString().Trim('-');
        return slug.Length == 0 ? "page" : slug[..Math.Min(slug.Length, 180)];
    }

    /// <summary>
    /// Builds a materialized path from parent path and slug.
    /// </summary>
    /// <param name="parent">The optional parent page.</param>
    /// <param name="slug">The current page slug.</param>
    /// <returns>The slash-separated path.</returns>
    private static string BuildPath(WikiPage? parent, string slug)
    {
        return parent is null ? slug : $"{parent.Path}/{slug}";
    }

    /// <summary>
    /// Updates materialized paths and depths for descendants.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="oldPath">The previous page path.</param>
    /// <param name="newPath">The new page path.</param>
    /// <param name="oldDepth">The previous page depth.</param>
    /// <param name="newDepth">The new page depth.</param>
    /// <param name="updatedAt">The update timestamp.</param>
    private static async Task UpdateDescendantPathsAsync(
        RepetitioDbContext dbContext,
        string oldPath,
        string newPath,
        int oldDepth,
        int newDepth,
        DateTime updatedAt)
    {
        var descendants = await dbContext.WikiPages
            .Where(page => page.Path.StartsWith($"{oldPath}/"))
            .ToListAsync();
        var depthDelta = newDepth - oldDepth;

        foreach (var descendant in descendants)
        {
            descendant.Path = $"{newPath}{descendant.Path[oldPath.Length..]}";
            descendant.Depth += depthDelta;
            descendant.UpdatedAt = updatedAt;
        }
    }

    /// <summary>
    /// Gets direct child counts for a set of wiki page identifiers.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="pageIds">The parent identifiers.</param>
    /// <returns>Direct child counts by parent identifier.</returns>
    private static async Task<Dictionary<Guid, int>> GetChildCountsAsync(RepetitioDbContext dbContext, IReadOnlyCollection<Guid> pageIds)
    {
        if (pageIds.Count == 0)
        {
            return [];
        }

        return await dbContext.WikiPages
            .Where(page => page.ParentId != null && pageIds.Contains(page.ParentId.Value))
            .GroupBy(page => page.ParentId!.Value)
            .ToDictionaryAsync(group => group.Key, group => group.Count());
    }

    /// <summary>
    /// Creates the wiki page query with lightweight practice inserts.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <returns>The wiki page details query.</returns>
    private static IQueryable<WikiPage> WikiPageDetailsQuery(RepetitioDbContext dbContext)
    {
        return dbContext.WikiPages
            .Include(page => page.Sources)
            .Include(page => page.QuizQuestions)
            .ThenInclude(question => question.Options)
            .Include(page => page.Flashcards);
    }

    /// <summary>
    /// Gets the next display order value for a sibling group.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="parentId">The optional parent page identifier.</param>
    /// <returns>The next display order value.</returns>
    private static async Task<int> GetNextSortOrderAsync(RepetitioDbContext dbContext, Guid? parentId)
    {
        var maxSortOrder = await dbContext.WikiPages
            .Where(wikiPage => wikiPage.ParentId == parentId)
            .Select(wikiPage => (int?)wikiPage.SortOrder)
            .MaxAsync();

        return (maxSortOrder ?? -1) + 1;
    }

    /// <summary>
    /// Applies requested wiki ordering.
    /// </summary>
    /// <param name="query">The wiki page query.</param>
    /// <param name="sort">The requested sort mode.</param>
    /// <returns>The sorted query.</returns>
    private static IOrderedQueryable<WikiPage> ApplySort(IQueryable<WikiPage> query, string? sort)
    {
        if (string.Equals(sort, UpdatedOldestSort, StringComparison.OrdinalIgnoreCase))
        {
            return query.OrderBy(wikiPage => wikiPage.UpdatedAt).ThenBy(wikiPage => wikiPage.Title);
        }

        if (string.Equals(sort, TitleSort, StringComparison.OrdinalIgnoreCase))
        {
            return query.OrderBy(wikiPage => wikiPage.Title).ThenBy(wikiPage => wikiPage.Path);
        }

        if (string.Equals(sort, TreeSort, StringComparison.OrdinalIgnoreCase))
        {
            return query.OrderBy(wikiPage => wikiPage.Path).ThenBy(wikiPage => wikiPage.SortOrder);
        }

        return query.OrderByDescending(wikiPage => wikiPage.UpdatedAt).ThenBy(wikiPage => wikiPage.Title);
    }

    /// <summary>
    /// Normalizes one-based page numbers from query string input.
    /// </summary>
    /// <param name="page">The requested page number.</param>
    /// <returns>A page number greater than zero.</returns>
    private static int NormalizePage(int page)
    {
        return Math.Max(1, page);
    }

    /// <summary>
    /// Normalizes page size query string input.
    /// </summary>
    /// <param name="pageSize">The requested page size.</param>
    /// <returns>A bounded page size.</returns>
    private static int NormalizePageSize(int pageSize)
    {
        return Math.Clamp(pageSize, 1, 100);
    }

    /// <summary>
    /// Converts a wiki page into an API response.
    /// </summary>
    /// <param name="wikiPage">The wiki page.</param>
    /// <param name="childCount">The number of direct child pages.</param>
    /// <returns>The wiki page response.</returns>
    private static WikiPageResponse ToResponse(WikiPage wikiPage, int childCount)
    {
        return new WikiPageResponse
        {
            Id = wikiPage.Id,
            ParentId = wikiPage.ParentId,
            Title = wikiPage.Title,
            Slug = wikiPage.Slug,
            Path = wikiPage.Path,
            Depth = wikiPage.Depth,
            SortOrder = wikiPage.SortOrder,
            Summary = wikiPage.Summary,
            ContentMarkdown = wikiPage.ContentMarkdown,
            IsArchived = wikiPage.IsArchived,
            IsStudied = wikiPage.IsStudied,
            IsGolden = wikiPage.IsGolden,
            ChildCount = childCount,
            CreatedAt = wikiPage.CreatedAt,
            UpdatedAt = wikiPage.UpdatedAt,
            Sources = wikiPage.Sources
                .OrderBy(source => source.SortOrder)
                .Select(ToSourceResponse)
                .ToArray(),
            QuizQuestions = wikiPage.QuizQuestions
                .OrderBy(question => question.SortOrder)
                .Select(ToQuizQuestionResponse)
                .ToArray(),
            Flashcards = wikiPage.Flashcards
                .OrderBy(flashcard => flashcard.SortOrder)
                .Select(ToFlashcardResponse)
                .ToArray()
        };
    }

    /// <summary>
    /// Converts a wiki source into an API response.
    /// </summary>
    /// <param name="source">The wiki source.</param>
    /// <returns>The wiki source response.</returns>
    private static WikiSourceResponse ToSourceResponse(WikiSource source)
    {
        return new WikiSourceResponse
        {
            Id = source.Id,
            Title = source.Title,
            Type = source.Type,
            Author = source.Author,
            Url = source.Url,
            Locator = source.Locator,
            Notes = source.Notes,
            SortOrder = source.SortOrder
        };
    }

    /// <summary>
    /// Converts a wiki quiz question into an API response.
    /// </summary>
    /// <param name="question">The quiz question.</param>
    /// <returns>The quiz question response.</returns>
    private static WikiQuizQuestionResponse ToQuizQuestionResponse(WikiQuizQuestion question)
    {
        return new WikiQuizQuestionResponse
        {
            Id = question.Id,
            Prompt = question.Prompt,
            Explanation = question.Explanation,
            SortOrder = question.SortOrder,
            Options = question.Options
                .OrderBy(option => option.SortOrder)
                .Select(option => new WikiQuizOptionResponse
                {
                    Id = option.Id,
                    Text = option.Text,
                    IsCorrect = option.IsCorrect,
                    SortOrder = option.SortOrder
                })
                .ToArray()
        };
    }

    /// <summary>
    /// Converts a wiki flashcard into an API response.
    /// </summary>
    /// <param name="flashcard">The wiki flashcard.</param>
    /// <returns>The wiki flashcard response.</returns>
    private static WikiFlashcardResponse ToFlashcardResponse(WikiFlashcard flashcard)
    {
        return new WikiFlashcardResponse
        {
            Id = flashcard.Id,
            Front = flashcard.Front,
            Back = flashcard.Back,
            SortOrder = flashcard.SortOrder
        };
    }

    /// <summary>
    /// Converts a stored wiki image into an API response.
    /// </summary>
    /// <param name="image">The stored image.</param>
    /// <returns>The image metadata response.</returns>
    private static WikiImageResponse ToImageResponse(WikiImage image)
    {
        var altText = Path.GetFileNameWithoutExtension(image.FileName);

        if (!EndpointValidation.HasText(altText))
        {
            altText = "wiki image";
        }

        return new WikiImageResponse
        {
            Id = image.Id,
            FileName = image.FileName,
            ContentType = image.ContentType,
            SizeBytes = image.SizeBytes,
            Sha256 = image.Sha256,
            Url = $"/api/wiki/images/{image.Id}",
            MarkdownSnippet = $"![{EscapeMarkdownImageAltText(altText)}](wiki-image:{image.Id})",
            CreatedAt = image.CreatedAt
        };
    }

    /// <summary>
    /// Resolves and validates an image content type.
    /// </summary>
    /// <param name="contentType">The browser-provided content type.</param>
    /// <param name="fileName">The uploaded file name.</param>
    /// <returns>The normalized supported content type; otherwise, <see langword="null"/>.</returns>
    private static string? NormalizeImageContentType(string? contentType, string fileName)
    {
        var normalized = contentType?.Trim().ToLowerInvariant();

        if (IsSupportedImageContentType(normalized))
        {
            return normalized;
        }

        return Path.GetExtension(fileName).ToLowerInvariant() switch
        {
            ".png" => "image/png",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".webp" => "image/webp",
            ".gif" => "image/gif",
            _ => null
        };
    }

    /// <summary>
    /// Determines whether a content type can be stored as a wiki image.
    /// </summary>
    /// <param name="contentType">The normalized content type.</param>
    /// <returns><see langword="true"/> when the content type is supported.</returns>
    private static bool IsSupportedImageContentType(string? contentType)
    {
        return contentType is "image/png" or "image/jpeg" or "image/webp" or "image/gif";
    }

    /// <summary>
    /// Verifies that the uploaded bytes match the claimed image format.
    /// </summary>
    /// <param name="contentType">The normalized content type.</param>
    /// <param name="bytes">The uploaded bytes.</param>
    /// <returns><see langword="true"/> when the byte signature is supported.</returns>
    private static bool ImageSignatureMatches(string contentType, byte[] bytes)
    {
        return contentType switch
        {
            "image/png" => bytes is [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ..],
            "image/jpeg" => bytes is [0xFF, 0xD8, ..],
            "image/gif" => bytes.Length >= 6
                && bytes[0] == 0x47
                && bytes[1] == 0x49
                && bytes[2] == 0x46
                && bytes[3] == 0x38
                && (bytes[4] == 0x37 || bytes[4] == 0x39)
                && bytes[5] == 0x61,
            "image/webp" => bytes.Length >= 12
                && bytes[0] == 0x52
                && bytes[1] == 0x49
                && bytes[2] == 0x46
                && bytes[3] == 0x46
                && bytes[8] == 0x57
                && bytes[9] == 0x45
                && bytes[10] == 0x42
                && bytes[11] == 0x50,
            _ => false
        };
    }

    /// <summary>
    /// Sanitizes the uploaded file name and adds a useful extension when needed.
    /// </summary>
    /// <param name="fileName">The uploaded file name.</param>
    /// <param name="contentType">The normalized content type.</param>
    /// <returns>A safe display file name.</returns>
    private static string SanitizeImageFileName(string fileName, string contentType)
    {
        var name = Path.GetFileName(fileName).Trim();

        if (!EndpointValidation.HasText(name))
        {
            name = $"wiki-image{GetImageExtension(contentType)}";
        }

        var sanitized = new string(name.Select(character => Path.GetInvalidFileNameChars().Contains(character) ? '-' : character).ToArray());

        if (!Path.HasExtension(sanitized))
        {
            sanitized += GetImageExtension(contentType);
        }

        return sanitized.Length > 260 ? sanitized[..260] : sanitized;
    }

    /// <summary>
    /// Gets the standard file extension for an image content type.
    /// </summary>
    /// <param name="contentType">The normalized content type.</param>
    /// <returns>The file extension.</returns>
    private static string GetImageExtension(string contentType)
    {
        return contentType switch
        {
            "image/jpeg" => ".jpg",
            "image/webp" => ".webp",
            "image/gif" => ".gif",
            _ => ".png"
        };
    }

    /// <summary>
    /// Escapes text before using it as markdown image alt text.
    /// </summary>
    /// <param name="value">The raw alt text.</param>
    /// <returns>The escaped alt text.</returns>
    private static string EscapeMarkdownImageAltText(string value)
    {
        return value.Replace("[", string.Empty, StringComparison.Ordinal)
            .Replace("]", string.Empty, StringComparison.Ordinal)
            .Replace("\r", " ", StringComparison.Ordinal)
            .Replace("\n", " ", StringComparison.Ordinal)
            .Trim();
    }

    /// <summary>
    /// Trims optional text and converts empty strings to null.
    /// </summary>
    /// <param name="value">The text value.</param>
    /// <returns>The trimmed value when present; otherwise, <see langword="null"/>.</returns>
    private static string? TrimOptional(string? value)
    {
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    /// <summary>
    /// Trims markdown content while preserving an empty document.
    /// </summary>
    /// <param name="value">The markdown content.</param>
    /// <returns>The trimmed content.</returns>
    private static string TrimContent(string? value)
    {
        return value?.Trim() ?? string.Empty;
    }

    /// <summary>
    /// Replaces loose wiki sources for an existing wiki page.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="wikiPage">The wiki page being updated.</param>
    /// <param name="sources">The requested sources.</param>
    /// <param name="timestamp">The update timestamp.</param>
    private static async Task ReplaceWikiSourcesAsync(
        RepetitioDbContext dbContext,
        WikiPage wikiPage,
        IReadOnlyCollection<WikiSourceRequest>? sources,
        DateTime timestamp)
    {
        await dbContext.WikiSources
            .Where(source => source.WikiPageId == wikiPage.Id)
            .ExecuteDeleteAsync();

        foreach (var entry in dbContext.ChangeTracker.Entries<WikiSource>().Where(entry => entry.Entity.WikiPageId == wikiPage.Id).ToArray())
            entry.State = EntityState.Detached;
        wikiPage.Sources.Clear();
        ApplyWikiSources(wikiPage, sources, timestamp);
        dbContext.WikiSources.AddRange(wikiPage.Sources);
    }

    /// <summary>
    /// Adds loose sources to a wiki page.
    /// </summary>
    /// <param name="wikiPage">The wiki page receiving sources.</param>
    /// <param name="sources">The requested sources.</param>
    /// <param name="timestamp">The creation timestamp.</param>
    private static void ApplyWikiSources(
        WikiPage wikiPage,
        IReadOnlyCollection<WikiSourceRequest>? sources,
        DateTime timestamp)
    {
        var sourceOrder = 0;

        foreach (var sourceRequest in sources ?? [])
        {
            wikiPage.Sources.Add(new WikiSource
            {
                Id = Guid.NewGuid(),
                WikiPageId = wikiPage.Id,
                Title = sourceRequest.Title.Trim(),
                Type = TrimOptional(sourceRequest.Type),
                Author = TrimOptional(sourceRequest.Author),
                Url = TrimOptional(sourceRequest.Url),
                Locator = TrimOptional(sourceRequest.Locator),
                Notes = TrimOptional(sourceRequest.Notes),
                SortOrder = sourceOrder++,
                CreatedAt = timestamp,
                UpdatedAt = timestamp
            });
        }
    }

    /// <summary>
    /// Replaces lightweight quiz questions and flashcards for an existing wiki page.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="wikiPage">The wiki page being updated.</param>
    /// <param name="quizQuestions">The requested quiz questions.</param>
    /// <param name="flashcards">The requested lightweight flashcards.</param>
    /// <param name="timestamp">The update timestamp.</param>
    private static async Task ReplaceWikiPracticeInsertsAsync(
        RepetitioDbContext dbContext,
        WikiPage wikiPage,
        IReadOnlyCollection<WikiQuizQuestionRequest>? quizQuestions,
        IReadOnlyCollection<WikiFlashcardRequest>? flashcards,
        DateTime timestamp)
    {
        var oldQuestions = await dbContext.WikiQuizQuestions.AsNoTracking().Include(question => question.Options)
            .Where(question => question.WikiPageId == wikiPage.Id).ToListAsync();
        var oldCards = await dbContext.WikiFlashcards.AsNoTracking()
            .Where(card => card.WikiPageId == wikiPage.Id).ToListAsync();
        var existingQuestionIds = await dbContext.WikiQuizQuestions
            .Where(question => question.WikiPageId == wikiPage.Id)
            .Select(question => question.Id)
            .ToArrayAsync();

        if (existingQuestionIds.Length > 0)
        {
            await dbContext.WikiQuizOptions
                .Where(option => existingQuestionIds.Contains(option.WikiQuizQuestionId))
                .ExecuteDeleteAsync();

            await dbContext.WikiQuizQuestions
                .Where(question => question.WikiPageId == wikiPage.Id)
                .ExecuteDeleteAsync();
        }

        await dbContext.WikiFlashcards
            .Where(flashcard => flashcard.WikiPageId == wikiPage.Id)
            .ExecuteDeleteAsync();

        // Bulk deletes bypass tracking; detach loaded rows before reusing unchanged check IDs.
        foreach (var entry in dbContext.ChangeTracker.Entries<WikiQuizOption>().Where(entry => existingQuestionIds.Contains(entry.Entity.WikiQuizQuestionId)).ToArray())
            entry.State = EntityState.Detached;
        foreach (var entry in dbContext.ChangeTracker.Entries<WikiQuizQuestion>().Where(entry => entry.Entity.WikiPageId == wikiPage.Id).ToArray())
            entry.State = EntityState.Detached;
        foreach (var entry in dbContext.ChangeTracker.Entries<WikiFlashcard>().Where(entry => entry.Entity.WikiPageId == wikiPage.Id).ToArray())
            entry.State = EntityState.Detached;
        wikiPage.QuizQuestions.Clear();
        wikiPage.Flashcards.Clear();
        ApplyWikiPracticeInserts(wikiPage, quizQuestions, flashcards, timestamp);
        // Keep identities for unchanged checks so editing article text does not reset coverage.
        foreach (var question in wikiPage.QuizQuestions)
        {
            var previous = oldQuestions.FirstOrDefault(old => old.Prompt == question.Prompt
                && old.Explanation == question.Explanation
                && old.Options.OrderBy(o => o.SortOrder).Select(o => (o.Text, o.IsCorrect))
                    .SequenceEqual(question.Options.OrderBy(o => o.SortOrder).Select(o => (o.Text, o.IsCorrect))));
            if (previous is null) continue;
            question.Id = previous.Id;
            question.CreatedAt = previous.CreatedAt;
            var oldOptions = previous.Options.OrderBy(o => o.SortOrder).ToArray();
            foreach (var option in question.Options) { option.Id = oldOptions[option.SortOrder].Id; option.WikiQuizQuestionId = question.Id; }
            oldQuestions.Remove(previous);
        }
        foreach (var card in wikiPage.Flashcards)
        {
            var previous = oldCards.FirstOrDefault(old => old.Front == card.Front && old.Back == card.Back);
            if (previous is null) continue;
            card.Id = previous.Id;
            card.CreatedAt = previous.CreatedAt;
            oldCards.Remove(previous);
        }
        dbContext.WikiQuizQuestions.AddRange(wikiPage.QuizQuestions);
        dbContext.WikiFlashcards.AddRange(wikiPage.Flashcards);
    }

    /// <summary>
    /// Adds lightweight quiz questions and flashcards to a wiki page.
    /// </summary>
    /// <param name="wikiPage">The wiki page receiving inserts.</param>
    /// <param name="quizQuestions">The requested quiz questions.</param>
    /// <param name="flashcards">The requested lightweight flashcards.</param>
    /// <param name="timestamp">The creation timestamp.</param>
    private static void ApplyWikiPracticeInserts(
        WikiPage wikiPage,
        IReadOnlyCollection<WikiQuizQuestionRequest>? quizQuestions,
        IReadOnlyCollection<WikiFlashcardRequest>? flashcards,
        DateTime timestamp)
    {
        var questionOrder = 0;

        foreach (var questionRequest in quizQuestions ?? [])
        {
            var question = new WikiQuizQuestion
            {
                Id = Guid.NewGuid(),
                WikiPageId = wikiPage.Id,
                Prompt = questionRequest.Prompt.Trim(),
                Explanation = TrimOptional(questionRequest.Explanation),
                SortOrder = questionOrder++,
                CreatedAt = timestamp,
                UpdatedAt = timestamp
            };
            var optionOrder = 0;

            foreach (var optionRequest in questionRequest.Options)
            {
                question.Options.Add(new WikiQuizOption
                {
                    Id = Guid.NewGuid(),
                    WikiQuizQuestionId = question.Id,
                    Text = optionRequest.Text.Trim(),
                    IsCorrect = optionRequest.IsCorrect,
                    SortOrder = optionOrder++
                });
            }

            wikiPage.QuizQuestions.Add(question);
        }

        var flashcardOrder = 0;

        foreach (var flashcardRequest in flashcards ?? [])
        {
            wikiPage.Flashcards.Add(new WikiFlashcard
            {
                Id = Guid.NewGuid(),
                WikiPageId = wikiPage.Id,
                Front = flashcardRequest.Front.Trim(),
                Back = flashcardRequest.Back.Trim(),
                SortOrder = flashcardOrder++,
                CreatedAt = timestamp,
                UpdatedAt = timestamp
            });
        }
    }

    /// <summary>
    /// Validates lightweight wiki quiz and flashcard inserts.
    /// </summary>
    /// <param name="quizQuestions">The requested quiz questions.</param>
    /// <param name="flashcards">The requested lightweight flashcards.</param>
    /// <param name="path">The validation path.</param>
    /// <returns>A validation message when invalid; otherwise, null.</returns>
    private static string? ValidateWikiPracticeInserts(
        IReadOnlyCollection<WikiQuizQuestionRequest>? quizQuestions,
        IReadOnlyCollection<WikiFlashcardRequest>? flashcards,
        string path = "page")
    {
        var questionIndex = 0;

        foreach (var question in quizQuestions ?? [])
        {
            if (!EndpointValidation.HasText(question.Prompt))
            {
                return $"{path}.quizQuestions[{questionIndex}].prompt is required.";
            }

            if (question.Options.Count is < 2 or > 8)
            {
                return $"{path}.quizQuestions[{questionIndex}].options must contain 2 to 8 answers.";
            }

            if (!question.Options.Any(option => option.IsCorrect))
            {
                return $"{path}.quizQuestions[{questionIndex}] must contain at least one correct answer.";
            }

            var optionIndex = 0;

            foreach (var option in question.Options)
            {
                if (!EndpointValidation.HasText(option.Text))
                {
                    return $"{path}.quizQuestions[{questionIndex}].options[{optionIndex}].text is required.";
                }

                optionIndex++;
            }

            questionIndex++;
        }

        var flashcardIndex = 0;

        foreach (var flashcard in flashcards ?? [])
        {
            if (!EndpointValidation.HasText(flashcard.Front))
            {
                return $"{path}.flashcards[{flashcardIndex}].front is required.";
            }

            if (!EndpointValidation.HasText(flashcard.Back))
            {
                return $"{path}.flashcards[{flashcardIndex}].back is required.";
            }

            flashcardIndex++;
        }

        return null;
    }

    /// <summary>
    /// Validates loose wiki sources.
    /// </summary>
    /// <param name="sources">The requested sources.</param>
    /// <param name="path">The validation path.</param>
    /// <returns>A validation message when invalid; otherwise, null.</returns>
    private static string? ValidateWikiSources(IReadOnlyCollection<WikiSourceRequest>? sources, string path = "page")
    {
        var sourceIndex = 0;

        foreach (var source in sources ?? [])
        {
            if (!EndpointValidation.HasText(source.Title))
            {
                return $"{path}.sources[{sourceIndex}].title is required.";
            }

            if (source.Url is not null
                && EndpointValidation.HasText(source.Url)
                && !Uri.TryCreate(source.Url.Trim(), UriKind.Absolute, out _))
            {
                return $"{path}.sources[{sourceIndex}].url must be an absolute URL.";
            }

            sourceIndex++;
        }

        return null;
    }

    /// <summary>
    /// Counts import nodes recursively.
    /// </summary>
    /// <param name="nodes">The import nodes.</param>
    /// <returns>Total node count.</returns>
    private static int CountImportNodes(IEnumerable<ImportWikiPageNodeRequest> nodes)
    {
        return nodes.Sum(node => 1 + CountImportNodes(node.Children ?? []));
    }

    /// <summary>
    /// Validates import nodes recursively.
    /// </summary>
    /// <param name="nodes">The import nodes.</param>
    /// <param name="path">The current validation path.</param>
    /// <returns>A validation message when invalid; otherwise, null.</returns>
    private static string? ValidateImportNodes(IEnumerable<ImportWikiPageNodeRequest?> nodes, string path = "pages")
    {
        var index = 0;

        foreach (var node in nodes)
        {
            index++;

            if (node is null)
            {
                return $"{path}[{index}] is required.";
            }

            if (!EndpointValidation.HasText(node.Title))
            {
                return $"{path}[{index}].title is required.";
            }

            var sourceError = ValidateWikiSources(node.Sources, $"{path}[{index}]");

            if (sourceError is not null)
            {
                return sourceError;
            }

            var insertError = ValidateWikiPracticeInserts(node.QuizQuestions, node.Flashcards, $"{path}[{index}]");

            if (insertError is not null)
            {
                return insertError;
            }

            var childError = ValidateImportNodes(node.Children ?? [], $"{path}[{index}].children");

            if (childError is not null)
            {
                return childError;
            }
        }

        return null;
    }
}
