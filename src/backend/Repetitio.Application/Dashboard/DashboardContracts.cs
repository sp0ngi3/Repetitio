using Repetitio.Application.Practice;
using Repetitio.Domain.LearningItems;

namespace Repetitio.Application.Dashboard;

/// <summary>
/// Represents the dashboard overview returned by the API.
/// </summary>
public sealed record DashboardResponse
{
    public IReadOnlyCollection<DashboardPracticeDay> Activity { get; init; } = [];
    public int WikiDueReviewCount { get; init; }
    public int WikiNeverPracticedCount { get; init; }
    /// <summary>
    /// Gets the number of practice sessions created today.
    /// </summary>
    public required int PracticesToday { get; init; }

    /// <summary>
    /// Gets the number of practice sessions created during the last seven days.
    /// </summary>
    public required int PracticesThisWeek { get; init; }

    /// <summary>
    /// Gets the number of learning items due for review.
    /// </summary>
    public required int DueReviewCount { get; init; }

    /// <summary>
    /// Gets the number of learning items that have never been practiced.
    /// </summary>
    public required int NeverPracticedCount { get; init; }

    /// <summary>
    /// Gets the learning items currently due for review.
    /// </summary>
    public required IReadOnlyCollection<DueReviewItemResponse> DueReviews { get; init; }

    /// <summary>
    /// Gets a short prioritized interview practice plan.
    /// </summary>
    public required IReadOnlyCollection<InterviewPlanItemResponse> InterviewPlan { get; init; }

    /// <summary>
    /// Gets practice weakness summaries grouped by tag.
    /// </summary>
    public required IReadOnlyCollection<WeaknessTagResponse> WeaknessMap { get; init; }

    /// <summary>
    /// Gets the most recent practice sessions.
    /// </summary>
    public required IReadOnlyCollection<PracticeSessionResponse> RecentPractice { get; init; }
}

public sealed record DashboardPracticeDay(DateOnly Date, int Basics, int Dsa, int Problems,
    int Flashcards, int Wiki, int WikiQuizAnswers, int WikiFlashcardAnswers);

/// <summary>
/// Represents a learning item due for review.
/// </summary>
public sealed record DueReviewItemResponse
{
    /// <summary>
    /// Gets the unique learning item identifier.
    /// </summary>
    public required Guid Id { get; init; }

    /// <summary>
    /// Gets the learning item title.
    /// </summary>
    public required string Title { get; init; }

    /// <summary>
    /// Gets the learning item type.
    /// </summary>
    public required LearningItemType Type { get; init; }

    /// <summary>
    /// Gets the date and time when the item was last practiced.
    /// </summary>
    public DateTime? LastPracticedAt { get; init; }

    /// <summary>
    /// Gets the next review date and time.
    /// </summary>
    public DateTime? NextReviewAt { get; init; }

    /// <summary>
    /// Gets the current confidence value from 1 to 5.
    /// </summary>
    public int? Confidence { get; init; }

    /// <summary>
    /// Gets the saved flashcard learning session to open for due flashcard reviews.
    /// </summary>
    public Guid? LearningSessionId { get; init; }

    /// <summary>
    /// Gets the saved flashcard learning session name to open for due flashcard reviews.
    /// </summary>
    public string? LearningSessionName { get; init; }
}

/// <summary>
/// Represents one recommended practice item for today.
/// </summary>
public sealed record InterviewPlanItemResponse
{
    /// <summary>
    /// Gets the unique learning item identifier.
    /// </summary>
    public required Guid Id { get; init; }

    /// <summary>
    /// Gets the learning item title.
    /// </summary>
    public required string Title { get; init; }

    /// <summary>
    /// Gets the learning item type.
    /// </summary>
    public required LearningItemType Type { get; init; }

    /// <summary>
    /// Gets the assigned tag names.
    /// </summary>
    public required IReadOnlyCollection<string> Tags { get; init; }

    /// <summary>
    /// Gets the reason this item was selected.
    /// </summary>
    public required string Reason { get; init; }

    /// <summary>
    /// Gets the date and time when the item was last practiced.
    /// </summary>
    public DateTime? LastPracticedAt { get; init; }

    /// <summary>
    /// Gets the next review date and time.
    /// </summary>
    public DateTime? NextReviewAt { get; init; }

    /// <summary>
    /// Gets the current confidence value from 1 to 5.
    /// </summary>
    public int? Confidence { get; init; }

    /// <summary>
    /// Gets the number of recorded attempts.
    /// </summary>
    public required int TotalAttempts { get; init; }

    /// <summary>
    /// Gets the saved flashcard learning session to open when this plan item is a flashcard.
    /// </summary>
    public Guid? LearningSessionId { get; init; }

    /// <summary>
    /// Gets the saved flashcard learning session name to open when this plan item is a flashcard.
    /// </summary>
    public string? LearningSessionName { get; init; }
}

/// <summary>
/// Represents a tag-level weakness summary.
/// </summary>
public sealed record WeaknessTagResponse
{
    /// <summary>
    /// Gets the tag name.
    /// </summary>
    public required string Tag { get; init; }

    /// <summary>
    /// Gets the number of learning items with this tag.
    /// </summary>
    public required int ItemCount { get; init; }

    /// <summary>
    /// Gets the average confidence for tagged items.
    /// </summary>
    public double? AverageConfidence { get; init; }

    /// <summary>
    /// Gets the number of failed or partial attempts.
    /// </summary>
    public required int FailedOrPartialAttempts { get; init; }

    /// <summary>
    /// Gets the most recent practice timestamp for this tag.
    /// </summary>
    public DateTime? LastPracticedAt { get; init; }

    /// <summary>
    /// Gets the concrete item to open when drilling this tag.
    /// </summary>
    public WeaknessDrillTargetResponse? DrillTarget { get; init; }

    /// <summary>
    /// Gets recent improvement notes for this tag.
    /// </summary>
    public required IReadOnlyCollection<string> ImproveNextSamples { get; init; }
}

/// <summary>
/// Represents the concrete learning item to open for a weakness tag.
/// </summary>
public sealed record WeaknessDrillTargetResponse
{
    /// <summary>
    /// Gets the unique learning item identifier.
    /// </summary>
    public required Guid Id { get; init; }

    /// <summary>
    /// Gets the learning item title.
    /// </summary>
    public required string Title { get; init; }

    /// <summary>
    /// Gets the learning item type.
    /// </summary>
    public required LearningItemType Type { get; init; }

    /// <summary>
    /// Gets the date and time when the item was last practiced.
    /// </summary>
    public DateTime? LastPracticedAt { get; init; }

    /// <summary>
    /// Gets the next review date and time.
    /// </summary>
    public DateTime? NextReviewAt { get; init; }

    /// <summary>
    /// Gets the current confidence value from 1 to 5.
    /// </summary>
    public int? Confidence { get; init; }

    /// <summary>
    /// Gets the saved flashcard learning session to open when this drill target is a flashcard.
    /// </summary>
    public Guid? LearningSessionId { get; init; }

    /// <summary>
    /// Gets the saved flashcard learning session name to open when this drill target is a flashcard.
    /// </summary>
    public string? LearningSessionName { get; init; }
}
