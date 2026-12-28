using Microsoft.EntityFrameworkCore;
using Repetitio.Application.Basics;
using Repetitio.Application.Dashboard;
using Repetitio.Domain.LearningItems;
using Repetitio.Domain.Practice;
using Repetitio.Infrastructure.Persistence;
using Repetitio.Infrastructure.Wiki;

namespace Repetitio.Api.Endpoints;

/// <summary>
/// Maps dashboard API endpoints.
/// </summary>
public static class DashboardEndpoints
{
    /// <summary>
    /// Adds dashboard endpoints to the application.
    /// </summary>
    /// <param name="app">The endpoint route builder.</param>
    /// <returns>The same endpoint route builder for chaining.</returns>
    public static IEndpointRouteBuilder MapDashboardEndpoints(this IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        app.MapGet("/api/dashboard", GetDashboardAsync)
            .WithName("GetDashboard")
            .WithTags("Dashboard");

        return app;
    }

    /// <summary>
    /// Returns dashboard metrics and recent practice data.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <returns>The dashboard response.</returns>
    private static async Task<IResult> GetDashboardAsync(RepetitioDbContext dbContext, WikiStudyService wikiStudy, string? timeZone)
    {
        var now = DateTime.UtcNow;
        var activity = await GetActivityAsync(dbContext, now, ResolveTimeZone(timeZone));
        var wikiReviews = await wikiStudy.GetReviewCountsAsync(now);

        var openableLearningItemIds = await GetOpenableLearningItemIdsAsync(dbContext);
        var learningItems = await dbContext.LearningItems
            .AsNoTracking()
            .Include(item => item.Tags)
            .ThenInclude(itemTag => itemTag.Tag)
            .Include(item => item.PracticeSessions)
            .ToListAsync();
        var openableLearningItems = learningItems
            .Where(item => openableLearningItemIds.Contains(item.Id))
            .ToArray();

        var flashcardSessionTargets = await GetFlashcardSessionTargetsAsync(dbContext, openableLearningItems);
        var dueReviews = openableLearningItems
            .Where(item => item.NextReviewAt != null && item.NextReviewAt <= now)
            .OrderBy(item => item.NextReviewAt)
            .ThenBy(item => item.Title)
            .Take(10)
            .ToArray();

        var recentPractice = await dbContext.PracticeSessions
            .AsNoTracking()
            .Include(session => session.LearningItem)
            .Where(session => openableLearningItemIds.Contains(session.LearningItemId))
            .OrderByDescending(session => session.CreatedAt)
            .Take(10)
            .ToListAsync();

        var response = new DashboardResponse
        {
            Activity = activity,
            PracticesToday = TotalSessions(activity[^1]),
            PracticesThisWeek = activity.TakeLast(7).Sum(TotalSessions),
            DueReviewCount = openableLearningItems.Count(item => item.NextReviewAt != null && item.NextReviewAt <= now) + wikiReviews.Due,
            NeverPracticedCount = openableLearningItems.Count(item => item.LastPracticedAt == null) + wikiReviews.NeverPracticed,
            WikiDueReviewCount = wikiReviews.Due,
            WikiNeverPracticedCount = wikiReviews.NeverPracticed,
            DueReviews = dueReviews.Select(item =>
            {
                flashcardSessionTargets.TryGetValue(item.Id, out var target);
                return ApiMappings.ToDueReviewResponse(item, target?.Id, target?.Name);
            }).ToArray(),
            InterviewPlan = CreateInterviewPlan(openableLearningItems, now, flashcardSessionTargets),
            WeaknessMap = CreateWeaknessMap(openableLearningItems, now, flashcardSessionTargets),
            RecentPractice = recentPractice.Select(ApiMappings.ToResponse).ToArray()
        };

        return Results.Ok(response);
    }

    private static int TotalSessions(DashboardPracticeDay day) =>
        day.Basics + day.Dsa + day.Problems + day.Flashcards + day.Wiki;

    private static TimeZoneInfo ResolveTimeZone(string? timeZone) =>
        timeZone is not null && TimeZoneInfo.TryFindSystemTimeZoneById(timeZone, out var found) ? found : TimeZoneInfo.Utc;

    private static async Task<DashboardPracticeDay[]> GetActivityAsync(RepetitioDbContext db, DateTime now, TimeZoneInfo timeZone)
    {
        DateOnly LocalDate(DateTime utc) => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(utc, timeZone));
        var firstDay = LocalDate(now).AddDays(-27);
        // A lookback buffer covers time zones that skip midnight when their offset changes.
        var since = firstDay.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc).AddDays(-1);
        var practice = await db.PracticeSessions.Where(session => session.CreatedAt >= since && session.CreatedAt <= now)
            .Select(session => new { session.CreatedAt, session.LearningItem!.Type }).ToListAsync();
        var wiki = await db.WikiStudySessions.Where(session => session.CompletedAt >= since && session.CompletedAt <= now)
            .Select(session => new
            {
                session.CompletedAt,
                Quiz = session.Answers.Count(answer => answer.Kind == "quiz"),
                Cards = session.Answers.Count(answer => answer.Kind == "flashcard")
            }).ToListAsync();
        var counts = practice.GroupBy(item => (LocalDate(item.CreatedAt), item.Type))
            .ToDictionary(group => group.Key, group => group.Count());
        var wikiByDay = wiki.ToLookup(session => LocalDate(session.CompletedAt));
        return Enumerable.Range(0, 28).Select(offset =>
        {
            var day = firstDay.AddDays(offset);
            return new DashboardPracticeDay(day, counts.GetValueOrDefault((day, LearningItemType.Basics)),
                counts.GetValueOrDefault((day, LearningItemType.Dsa)), counts.GetValueOrDefault((day, LearningItemType.SystemDesign)),
                counts.GetValueOrDefault((day, LearningItemType.Flashcard)), wikiByDay[day].Count(),
                wikiByDay[day].Sum(session => session.Quiz), wikiByDay[day].Sum(session => session.Cards));
        }).ToArray();
    }

    /// <summary>
    /// Gets the best saved learning session target for each due flashcard.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <param name="dueReviews">The currently displayed due review items.</param>
    /// <returns>A lookup from flashcard learning item id to saved learning session target.</returns>
    private static async Task<Dictionary<Guid, FlashcardLearningSessionTarget>> GetFlashcardSessionTargetsAsync(
        RepetitioDbContext dbContext,
        IReadOnlyCollection<LearningItem> dueReviews)
    {
        var flashcardIds = dueReviews
            .Where(item => item.Type == LearningItemType.Flashcard)
            .Select(item => item.Id)
            .ToArray();

        if (flashcardIds.Length == 0)
        {
            return new Dictionary<Guid, FlashcardLearningSessionTarget>();
        }

        var candidates = await dbContext.FlashcardDeckCards
            .AsNoTracking()
            .Where(deckCard => !deckCard.Deck.IsArchived && flashcardIds.Contains(deckCard.FlashcardLearningItemId))
            .Select(deckCard => new
            {
                FlashcardId = deckCard.FlashcardLearningItemId,
                deckCard.Deck.Id,
                deckCard.Deck.Name,
                deckCard.Deck.NextReviewAt,
                deckCard.Deck.LastPracticedAt
            })
            .ToListAsync();

        return candidates
            .GroupBy(candidate => candidate.FlashcardId)
            .ToDictionary(
                group => group.Key,
                group =>
                {
                    var target = group
                        .OrderBy(candidate => candidate.NextReviewAt is null)
                        .ThenBy(candidate => candidate.NextReviewAt)
                        .ThenBy(candidate => candidate.LastPracticedAt is not null)
                        .ThenBy(candidate => candidate.LastPracticedAt)
                        .ThenBy(candidate => candidate.Name)
                        .First();

                    return new FlashcardLearningSessionTarget(target.Id, target.Name);
                });
    }

    /// <summary>
    /// Creates a compact daily plan from due, untouched, weak, and stale items.
    /// </summary>
    /// <param name="items">Learning items to score.</param>
    /// <param name="now">The current timestamp.</param>
    /// <returns>Prioritized daily interview plan items.</returns>
    private static IReadOnlyCollection<InterviewPlanItemResponse> CreateInterviewPlan(
        IEnumerable<LearningItem> items,
        DateTime now,
        IReadOnlyDictionary<Guid, FlashcardLearningSessionTarget> flashcardSessionTargets)
    {
        return items
            .Select(item => new
            {
                Item = item,
                Score = CalculatePlanScore(item, now),
                Reason = CreatePlanReason(item, now)
            })
            .Where(candidate => candidate.Score > 0)
            .OrderByDescending(candidate => candidate.Score)
            .ThenBy(candidate => candidate.Item.LastPracticedAt ?? DateTime.MinValue)
            .ThenBy(candidate => candidate.Item.Title)
            .Take(5)
            .Select(candidate =>
            {
                flashcardSessionTargets.TryGetValue(candidate.Item.Id, out var target);
                return new InterviewPlanItemResponse
                {
                    Id = candidate.Item.Id,
                    Title = candidate.Item.Title,
                    Type = candidate.Item.Type,
                    Tags = candidate.Item.Tags.Select(itemTag => itemTag.Tag.Name).Order(StringComparer.Ordinal).ToArray(),
                    Reason = candidate.Reason,
                    LastPracticedAt = candidate.Item.LastPracticedAt,
                    NextReviewAt = candidate.Item.NextReviewAt,
                    Confidence = candidate.Item.Confidence,
                    TotalAttempts = candidate.Item.PracticeSessions.Count,
                    LearningSessionId = target?.Id,
                    LearningSessionName = target?.Name
                };
            })
            .ToArray();
    }

    /// <summary>
    /// Creates weakness summaries grouped by learning tag.
    /// </summary>
    /// <param name="items">Learning items to summarize.</param>
    /// <returns>Tag-level weakness summaries.</returns>
    private static IReadOnlyCollection<WeaknessTagResponse> CreateWeaknessMap(
        IEnumerable<LearningItem> items,
        DateTime now,
        IReadOnlyDictionary<Guid, FlashcardLearningSessionTarget> flashcardSessionTargets)
    {
        return items
            .SelectMany(item => item.Tags.Select(itemTag => new { Tag = itemTag.Tag.Name, Item = item }))
            .GroupBy(entry => entry.Tag, StringComparer.Ordinal)
            .Select(group =>
            {
                var groupedItems = group.Select(entry => entry.Item).DistinctBy(item => item.Id).ToArray();
                var confidenceValues = groupedItems
                    .Where(item => item.Confidence is not null)
                    .Select(item => item.Confidence!.Value)
                    .ToArray();
                var failedOrPartial = groupedItems
                    .SelectMany(item => item.PracticeSessions)
                    .Count(session => session.Outcome is PracticeOutcome.Failed or PracticeOutcome.Partial);

                return new WeaknessTagResponse
                {
                    Tag = group.Key,
                    ItemCount = groupedItems.Length,
                    AverageConfidence = confidenceValues.Length == 0 ? null : Math.Round(confidenceValues.Average(), 1),
                    FailedOrPartialAttempts = failedOrPartial,
                    LastPracticedAt = groupedItems.Max(item => item.LastPracticedAt),
                    DrillTarget = CreateWeaknessDrillTarget(groupedItems, now, flashcardSessionTargets),
                    ImproveNextSamples = groupedItems
                        .SelectMany(item => item.PracticeSessions)
                        .OrderByDescending(session => session.CreatedAt)
                        .Select(session => session.ImproveNext?.Trim())
                        .Where(note => !string.IsNullOrWhiteSpace(note))
                        .Distinct(StringComparer.Ordinal)
                        .Take(2)
                        .Cast<string>()
                        .ToArray()
                };
            })
            .Where(summary => summary.FailedOrPartialAttempts > 0 || summary.AverageConfidence is null or < 4)
            .OrderByDescending(summary => summary.FailedOrPartialAttempts)
            .ThenBy(summary => summary.AverageConfidence ?? 0)
            .ThenBy(summary => summary.LastPracticedAt ?? DateTime.MinValue)
            .Take(8)
            .ToArray();
    }

    /// <summary>
    /// Gets learning item identifiers that can be opened through a concrete module screen.
    /// </summary>
    /// <param name="dbContext">The database context.</param>
    /// <returns>Openable learning item identifiers.</returns>
    private static async Task<HashSet<Guid>> GetOpenableLearningItemIdsAsync(RepetitioDbContext dbContext)
    {
        var ids = BasicExerciseCatalog.GetAll()
            .Select(exercise => BasicExerciseIds.CreateLearningItemId(exercise.Slug))
            .ToHashSet();

        ids.UnionWith(await dbContext.DsaProblems.AsNoTracking().Select(problem => problem.LearningItemId).ToArrayAsync());
        ids.UnionWith(await dbContext.SystemDesignProblems.AsNoTracking().Select(problem => problem.LearningItemId).ToArrayAsync());
        ids.UnionWith(await dbContext.Flashcards.AsNoTracking().Where(flashcard => !flashcard.IsArchived).Select(flashcard => flashcard.LearningItemId).ToArrayAsync());

        return ids;
    }

    /// <summary>
    /// Selects the best concrete item to drill for a weakness tag.
    /// </summary>
    /// <param name="items">Existing tagged learning items.</param>
    /// <param name="now">The current timestamp.</param>
    /// <returns>The drill target for this tag.</returns>
    private static WeaknessDrillTargetResponse? CreateWeaknessDrillTarget(
        IEnumerable<LearningItem> items,
        DateTime now,
        IReadOnlyDictionary<Guid, FlashcardLearningSessionTarget> flashcardSessionTargets)
    {
        var item = items
            .OrderByDescending(candidate => CalculatePlanScore(candidate, now))
            .ThenBy(candidate => candidate.LastPracticedAt ?? DateTime.MinValue)
            .ThenBy(candidate => candidate.Title)
            .FirstOrDefault();

        if (item is null)
        {
            return null;
        }

        flashcardSessionTargets.TryGetValue(item.Id, out var target);
        return new WeaknessDrillTargetResponse
            {
                Id = item.Id,
                Title = item.Title,
                Type = item.Type,
                LastPracticedAt = item.LastPracticedAt,
                NextReviewAt = item.NextReviewAt,
                Confidence = item.Confidence,
                LearningSessionId = target?.Id,
                LearningSessionName = target?.Name
            };
    }

    /// <summary>
    /// Scores a learning item for today's recommended practice list.
    /// </summary>
    /// <param name="item">The learning item.</param>
    /// <param name="now">The current timestamp.</param>
    /// <returns>A higher score for more urgent items.</returns>
    private static int CalculatePlanScore(LearningItem item, DateTime now)
    {
        var score = 0;

        if (item.NextReviewAt is not null && item.NextReviewAt <= now)
        {
            score += 100;
        }

        if (item.LastPracticedAt is null)
        {
            score += 80;
        }
        else if (item.LastPracticedAt <= now.AddDays(-21))
        {
            score += 35;
        }

        if (item.Confidence is null)
        {
            score += 20;
        }
        else if (item.Confidence <= 2)
        {
            score += 45;
        }
        else if (item.Confidence == 3)
        {
            score += 20;
        }

        return score;
    }

    /// <summary>
    /// Creates a human-readable reason for why an item is in today's plan.
    /// </summary>
    /// <param name="item">The learning item.</param>
    /// <param name="now">The current timestamp.</param>
    /// <returns>A short reason string.</returns>
    private static string CreatePlanReason(LearningItem item, DateTime now)
    {
        if (item.NextReviewAt is not null && item.NextReviewAt <= now)
        {
            return "Due review";
        }

        if (item.LastPracticedAt is null)
        {
            return "Never practiced";
        }

        if (item.Confidence is <= 2)
        {
            return "Low confidence";
        }

        if (item.LastPracticedAt <= now.AddDays(-21))
        {
            return "Stale practice";
        }

        return "Needs calibration";
    }

    /// <summary>
    /// Represents a saved flashcard learning session target from Overview.
    /// </summary>
    private sealed record FlashcardLearningSessionTarget(Guid Id, string Name);
}
