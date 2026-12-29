using Repetitio.Domain.Wiki;

namespace Repetitio.Domain.Flashcards;

/// <summary>Links a saved learning session to a Wiki page.</summary>
public sealed class FlashcardDeckWikiLink
{
    public Guid DeckId { get; set; }
    public Guid WikiPageId { get; set; }
    public WikiPage WikiPage { get; set; } = null!;
}
