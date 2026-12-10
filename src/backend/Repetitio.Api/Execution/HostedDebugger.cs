using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;

namespace Repetitio.Api.Execution;

internal static class HostedDebugger
{
    private const int MessageLimit = 256 * 1024;
    private const string ClientName = "playground";

    public static void Register(WebApplicationBuilder builder) =>
        builder.Services.AddHttpClient(ClientName, client =>
        {
            client.BaseAddress = new Uri("http://debugger/");
            client.Timeout = TimeSpan.FromSeconds(55);
            client.MaxResponseContentBufferSize = MessageLimit;
        }).ConfigurePrimaryHttpMessageHandler(() =>
            HostedBasicsRunner.CreateSocketTransport(builder.Configuration["Hosted:DebuggerSocket"]));

    public static void Map(WebApplication app)
    {
        var hosted = app.Configuration.GetValue<bool>("Hosted:Enabled");
        var available = app.Configuration["Hosted:DebuggerSocket"] is { Length: > 0 } &&
            (hosted || app.Environment.IsDevelopment());
        var localOrigins = app.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
        var group = app.MapGroup("/api/playground");
        group.MapGet("/status", () => Results.Ok(new { available }));
        group.MapPost("/", async (HttpContext context, IHttpClientFactory clients, CancellationToken cancellationToken) =>
        {
            if (!available)
                return Results.Json(new { error = "C# execution requires the isolated playground worker." }, statusCode: 503);
            if (!hosted && !localOrigins.Contains(context.Request.Headers.Origin.ToString(), StringComparer.Ordinal))
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            if (context.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } size)
                size.MaxRequestBodySize = MessageLimit;

            try
            {
                using var body = await JsonDocument.ParseAsync(context.Request.Body, cancellationToken: cancellationToken);
                using var client = clients.CreateClient(ClientName);
                using var payload = new StringContent(body.RootElement.GetRawText(), Encoding.UTF8, "application/json");
                using var response = await client.PostAsync("/", payload, cancellationToken);
                using var result = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(cancellationToken));
                return Results.Json(result.RootElement.Clone(), statusCode: (int)response.StatusCode);
            }
            catch (BadHttpRequestException error)
            {
                return Results.Json(new { error = "Invalid playground request." }, statusCode: error.StatusCode);
            }
            catch (JsonException)
            {
                return Results.BadRequest(new { error = "Invalid playground message." });
            }
            catch (Exception error) when (error is HttpRequestException or TaskCanceledException)
            {
                return Results.Json(new { error = "The isolated playground worker is unavailable. Try again shortly." }, statusCode: 503);
            }
        });
    }
}
