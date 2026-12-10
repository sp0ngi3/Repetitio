using System.IO.Compression;
using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.DependencyInjection;
using Repetitio.Application.Wiki;
using Repetitio.Application.Dashboard;
using Repetitio.Api.Endpoints;
using Repetitio.Domain.LearningItems;
using Repetitio.Domain.Wiki;
using Repetitio.Infrastructure.Backup;
using Repetitio.Infrastructure.Persistence;
using Repetitio.Infrastructure.Wiki;

namespace Repetitio.UnitTests.Wiki;

public sealed class WikiStudyTests
{
    [Fact]
    public async Task DashboardCountsMixedWikiPracticeOnceAndIncludesWikiReviewModes()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var db = fixture.Db;
        var page = CreatePage("Practice", "practice", 1);
        page.ReviewIntervalDays = 1;
        page.Flashcards.Add(new() { Id = Guid.NewGuid(), Front = "Question", Back = "Answer" });
        db.WikiPages.Add(page);
        var now = DateTime.UtcNow;
        db.WikiStudySessions.Add(new()
        {
            Id = Guid.NewGuid(),
            CompletedAt = now,
            Answers = [
                new() { Id = Guid.NewGuid(), WikiPageId = page.Id, ItemId = page.QuizQuestions.Single().Id, Kind = "quiz" },
                new() { Id = Guid.NewGuid(), WikiPageId = page.Id, ItemId = page.Flashcards.Single().Id, Kind = "flashcard" }
            ]
        });
        db.WikiStudyProgress.Add(new()
        {
            WikiPageId = page.Id, Kind = "quiz", LastPracticedAt = now.AddDays(-2), LastCompletedAt = now.AddDays(-2)
        });
        await db.SaveChangesAsync();

        var endpoint = typeof(DashboardEndpoints).GetMethod("GetDashboardAsync", BindingFlags.Static | BindingFlags.NonPublic)!;
        var result = await (Task<IResult>)endpoint.Invoke(null, [db, new WikiStudyService(db), "Europe/Berlin"])!;
        var dashboard = Assert.IsType<DashboardResponse>(((IValueHttpResult)result).Value);
        Assert.Equal(1, dashboard.PracticesThisWeek);
        Assert.Equal(28, dashboard.Activity.Count);
        var day = Assert.Single(dashboard.Activity, day => day.Wiki > 0);
        Assert.Equal(1, day.Wiki);
        Assert.Equal(1, day.WikiQuizAnswers);
        Assert.Equal(1, day.WikiFlashcardAnswers);
        Assert.Equal(1, dashboard.WikiDueReviewCount);
        Assert.Equal(1, dashboard.WikiNeverPracticedCount);
        Assert.Equal(1, dashboard.DueReviewCount);
        Assert.Equal(1, dashboard.NeverPracticedCount);
    }

    [Fact]
    public async Task BatchImportAcceptsMoreThanFiveHundredPages()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var children = Enumerable.Range(1, 500)
            .Select(index => new ImportWikiPageNodeRequest { Title = $"Chapter {index}" }).ToArray();
        var request = new ImportWikiPagesRequest
        {
            Pages = [new ImportWikiPageNodeRequest { Title = "Book", Children = children }]
        };
        var result = await InvokeWiki("ImportWikiPagesAsync", fixture.Db, request);
        var response = Assert.IsType<ImportWikiPagesResponse>(((IValueHttpResult)result).Value);
        Assert.Equal(501, response.ImportedCount);
        Assert.Equal(501, await fixture.Db.WikiPages.CountAsync());
    }

    [Fact]
    public async Task DeletingAWikiBranchRemovesOnlyImagesWithNoRemainingArticleReference()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var db = fixture.Db;
        WikiImage NewImage() => new() { Id = Guid.NewGuid(), Sha256 = Guid.NewGuid().ToString("N") };
        var shared = NewImage();
        var branchOnly = NewImage();
        var usedByProblem = NewImage();
        var unattached = NewImage();
        var root = CreatePage("Root", "root", 0);
        var child = CreatePage("Child", "root/child", 0, root.Id);
        var other = CreatePage("Other", "other", 0);
        root.ContentMarkdown = $"![Shared](wiki-image:{shared.Id})";
        child.ContentMarkdown = $"![Branch only](wiki-image:{branchOnly.Id})\n![Problem](wiki-image:{usedByProblem.Id})";
        other.ContentMarkdown = $"![Shared](/api/wiki/images/{shared.Id.ToString().ToUpperInvariant()})";
        db.WikiImages.AddRange(shared, branchOnly, unattached, usedByProblem);
        db.SystemDesignProblems.Add(new()
        {
            LearningItem = new() { Id = Guid.NewGuid(), Title = "Problem", Type = LearningItemType.SystemDesign },
            SampleSolutionMarkdown = $"![Diagram](wiki-image:{usedByProblem.Id})"
        });
        db.WikiPages.AddRange(root, child, other);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        await InvokeWiki("DeleteWikiPageAsync", db, root.Id);
        Assert.Equal(other.Id, await db.WikiPages.Select(page => page.Id).SingleAsync());
        Assert.False(await db.WikiImages.AnyAsync(image => image.Id == branchOnly.Id));
        Assert.True(await db.WikiImages.AnyAsync(image => image.Id == shared.Id));

        await InvokeWiki("DeleteWikiPageAsync", db, other.Id);
        var remaining = await db.WikiImages.Select(image => image.Id).ToListAsync();
        Assert.Equal(2, remaining.Count);
        Assert.Contains(unattached.Id, remaining);
        Assert.Contains(usedByProblem.Id, remaining);
    }

    [Fact]
    public async Task GoldenRequiresSixFullRoundsPerModeAndSurvivesEditingAndRestore()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var db = fixture.Db;
        var page = CreatePage("Root", "root", 2);
        var child = CreatePage("Child", "root/child", 1, page.Id);
        var empty = CreatePage("Reading", "reading", 0);
        var card = new WikiFlashcard { Id = Guid.NewGuid(), Front = "Front", Back = "Back" };
        page.Flashcards.Add(card);
        page.IsStudied = true;
        db.WikiPages.AddRange(page, child, empty);
        await db.SaveChangesAsync();
        var blocked = await InvokeWiki("SetWikiGoldenAsync", db, page.Id, new WikiGoldenRequest(true));
        Assert.Equal(409, ((IStatusCodeHttpResult)blocked).StatusCode);
        var marked = await InvokeWiki("SetWikiGoldenAsync", db, empty.Id, new WikiGoldenRequest(true));
        Assert.Equal(200, ((IStatusCodeHttpResult)marked).StatusCode);

        var study = new WikiStudyService(db);
        var questions = page.QuizQuestions.ToArray();
        async Task Practice(params WikiStudyAnswerRequest[] answers)
        {
            var request = new SaveWikiStudyRequest(Guid.NewGuid(), answers);
            Assert.Null(await study.SaveAsync(request));
            Assert.Null(await study.SaveAsync(request));
        }

        for (var round = 0; round < 6; round++)
        {
            await Practice(Answer(page, questions[0], true), Answer(child, child.QuizQuestions.Single(), true));
            await Practice(Answer(page, questions[1], false));
            if (round < 5) await Practice(new WikiStudyAnswerRequest(page.Id, card.Id, "flashcard", null, false));
        }
        var overview = await study.GetOverviewAsync();
        var rootProgress = overview.Pages.Single(topic => topic.Id == page.Id);
        Assert.False(rootProgress.IsGolden);
        Assert.Equal(6, rootProgress.Modes.Single(mode => mode.Kind == "quiz").CompletedRounds);
        Assert.Equal(5, rootProgress.Modes.Single(mode => mode.Kind == "flashcard").CompletedRounds);
        Assert.True(overview.Pages.Single(topic => topic.Id == child.Id).IsGolden);
        Assert.True(overview.Pages.Single(topic => topic.Id == empty.Id).IsGolden);

        await Practice(new WikiStudyAnswerRequest(page.Id, card.Id, "flashcard", null, true));
        db.ChangeTracker.Clear();
        var edited = await InvokeWiki("ChangeWikiPracticeItemAsync", db, page.Id, "flashcard", card.Id,
            new ChangeWikiPracticeItemRequest(page.UpdatedAt, true));
        var response = Assert.IsType<WikiPracticeItemChangeResponse>(((IValueHttpResult)edited).Value);
        Assert.True(response.Page.IsGolden);
        Assert.True(response.Page.IsStudied);

        var backup = new RepetitioBackupService(db, new BackupArchiveValidator(), Options.Create(new BackupOptions { Directory = fixture.Backups }));
        var exported = await backup.ExportAsync();
        await using var target = await DatabaseFixture.CreateAsync();
        var restore = new RepetitioBackupService(target.Db, new BackupArchiveValidator(), Options.Create(new BackupOptions { Directory = target.Backups }));
        using var archive = new MemoryStream(exported.Contents);
        Assert.True((await restore.ImportAsync(archive)).Imported);
        var restored = (await new WikiStudyService(target.Db).GetOverviewAsync()).Pages.Single(topic => topic.Id == page.Id);
        Assert.True(restored.IsGolden);
        Assert.All(restored.Modes, mode => Assert.Equal(6, mode.CompletedRounds));
    }

    [Fact]
    public async Task SingleCheckEditAndDeletionKeepUnrelatedIdentitiesHistoryAndBackupCompatibility()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var db = fixture.Db;
        var root = CreatePage("Root", "root", 2);
        var child = CreatePage("Child", "root/child", 1, root.Id);
        root.ContentMarkdown = "## Keep article\n![Keep image](/api/wiki/images/existing)";
        root.IsStudied = true;
        root.ReviewIntervalDays = 14;
        var card = new WikiFlashcard { Id = Guid.NewGuid(), Front = "Keep front", Back = "Keep back" };
        root.Flashcards.Add(card);
        root.Sources.Add(new() { Id = Guid.NewGuid(), Title = "Keep source" });
        db.WikiPages.AddRange(root, child);
        await db.SaveChangesAsync();
        var checks = root.QuizQuestions.OrderBy(question => question.SortOrder).ToArray();
        var optionIds = checks[1].Options.Select(option => option.Id).Order().ToArray();
        var study = new WikiStudyService(db);
        Assert.Null(await study.SaveAsync(new(Guid.NewGuid(), checks.Select(question => Answer(root, question, true)).ToArray())));
        var history = (await study.GetOverviewAsync()).History;

        var request = new ChangeWikiPracticeItemRequest(root.UpdatedAt, false, new() {
            Prompt = "Revised prompt", Explanation = "Revised explanation", Options = [new() { Text = "Right", IsCorrect = true }, new() { Text = "Wrong" }]
        });
        var edited = await InvokeWiki("ChangeWikiPracticeItemAsync", db, root.Id, "quiz", checks[0].Id, request);
        Assert.Equal(200, ((IStatusCodeHttpResult)edited).StatusCode);
        var response = Assert.IsType<WikiPracticeItemChangeResponse>(((IValueHttpResult)edited).Value);
        Assert.NotNull(response.ReplacementItemId);
        Assert.NotEqual(checks[0].Id, response.ReplacementItemId);
        Assert.Equal(checks[1].Id, response.Page.QuizQuestions.Single(question => question.Prompt == checks[1].Prompt).Id);
        Assert.Equal(optionIds, (await db.WikiQuizOptions.AsNoTracking().Where(option => option.WikiQuizQuestionId == checks[1].Id).Select(option => option.Id).ToArrayAsync()).Order().ToArray());
        Assert.Equal(history, (await study.GetOverviewAsync()).History);
        Assert.Equal(1, (await study.GetOverviewAsync()).Pages.Single(page => page.Id == root.Id).Modes.Single(mode => mode.Kind == "quiz").Covered);

        db.ChangeTracker.Clear();
        var deleted = await InvokeWiki("ChangeWikiPracticeItemAsync", db, root.Id, "flashcard", card.Id,
            new ChangeWikiPracticeItemRequest(response.Page.UpdatedAt, true));
        Assert.Equal(200, ((IStatusCodeHttpResult)deleted).StatusCode);
        var updated = Assert.IsType<WikiPracticeItemChangeResponse>(((IValueHttpResult)deleted).Value);
        Assert.Null(updated.ReplacementItemId);
        Assert.Empty(updated.Page.Flashcards);
        Assert.Equal(root.ContentMarkdown, updated.Page.ContentMarkdown);
        Assert.True(updated.Page.IsStudied);
        Assert.Single(updated.Page.Sources);
        Assert.Equal(14, (await db.WikiPages.AsNoTracking().SingleAsync(page => page.Id == root.Id)).ReviewIntervalDays);
        Assert.Single(await db.WikiQuizQuestions.AsNoTracking().Where(question => question.WikiPageId == child.Id).ToArrayAsync());
        Assert.Equal(history, (await study.GetOverviewAsync()).History);

        var backup = new RepetitioBackupService(db, new BackupArchiveValidator(), Options.Create(new BackupOptions { Directory = fixture.Backups }));
        var exported = await backup.ExportAsync();
        await using var target = await DatabaseFixture.CreateAsync();
        var restore = new RepetitioBackupService(target.Db, new BackupArchiveValidator(), Options.Create(new BackupOptions { Directory = target.Backups }));
        using var archive = new MemoryStream(exported.Contents);
        Assert.True((await restore.ImportAsync(archive)).Imported);
        Assert.True(await target.Db.WikiQuizQuestions.AnyAsync(question => question.Id == response.ReplacementItemId));
        Assert.False(await target.Db.WikiFlashcards.AnyAsync(flashcard => flashcard.Id == card.Id));
        Assert.Equal(history, (await new WikiStudyService(target.Db).GetOverviewAsync()).History);
    }

    [Fact]
    public async Task SingleCheckMutationRejectsStaleWrongPageAndInvalidRequestsWithoutChanges()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var db = fixture.Db;
        var root = CreatePage("Root", "root", 1);
        var other = CreatePage("Other", "other", 1);
        db.WikiPages.AddRange(root, other);
        await db.SaveChangesAsync();
        var question = root.QuizQuestions.Single();
        async Task AssertRejected(int status, Guid page, string kind, ChangeWikiPracticeItemRequest request)
        {
            var result = await InvokeWiki("ChangeWikiPracticeItemAsync", db, page, kind, question.Id, request);
            Assert.Equal(status, ((IStatusCodeHttpResult)result).StatusCode);
            Assert.Equal(2, await db.WikiQuizQuestions.CountAsync());
            Assert.Equal(4, await db.WikiQuizOptions.CountAsync());
            Assert.Equal(root.UpdatedAt, (await db.WikiPages.AsNoTracking().SingleAsync(page => page.Id == root.Id)).UpdatedAt);
        }
        await AssertRejected(409, root.Id, "quiz", new(root.UpdatedAt.AddSeconds(-1), true));
        await AssertRejected(404, other.Id, "quiz", new(other.UpdatedAt, true));
        await AssertRejected(400, root.Id, "unknown", new(root.UpdatedAt, true));
        await AssertRejected(400, root.Id, "quiz", new(root.UpdatedAt, false));
        await AssertRejected(400, root.Id, "quiz", new(root.UpdatedAt, false, new() { Prompt = "Empty answers", Options = [] }));
        await AssertRejected(400, root.Id, "quiz", new(root.UpdatedAt, true, new() { Prompt = "Not a delete", Options = [] }));

        var unchanged = await InvokeWiki("ChangeWikiPracticeItemAsync", db, root.Id, "quiz", question.Id, new ChangeWikiPracticeItemRequest(root.UpdatedAt, false,
            new() { Prompt = question.Prompt, Explanation = question.Explanation,
                Options = question.Options.OrderBy(option => option.SortOrder).Select(option => new WikiQuizOptionRequest { Text = option.Text, IsCorrect = option.IsCorrect }).ToArray() }));
        Assert.Equal(question.Id, Assert.IsType<WikiPracticeItemChangeResponse>(((IValueHttpResult)unchanged).Value).ReplacementItemId);
        Assert.Equal(root.UpdatedAt, (await db.WikiPages.AsNoTracking().SingleAsync(page => page.Id == root.Id)).UpdatedAt);
    }

    [Fact]
    public async Task ManualStudiedMarkerPersistsWithoutChangingChildrenContentOrPracticeHistory()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var db = fixture.Db;
        var root = CreatePage("Root", "root", 1);
        var child = CreatePage("Child", "root/child", 0, root.Id);
        root.ContentMarkdown = "## Keep this article";
        db.WikiPages.AddRange(root, child);
        await db.SaveChangesAsync();
        Assert.Null(await new WikiStudyService(db).SaveAsync(new(Guid.NewGuid(), [Answer(root, root.QuizQuestions.Single(), true)])));
        var history = await new WikiStudyService(db).GetOverviewAsync();
        var updatedAt = root.UpdatedAt;

        foreach (var studied in new[] { true, true, false, true })
        {
            var result = await InvokeWiki("SetWikiStudiedAsync", db, root.Id, new WikiStudiedRequest(studied));
            Assert.Equal(200, ((IStatusCodeHttpResult)result).StatusCode);
            db.ChangeTracker.Clear();
            var saved = await db.WikiPages.AsNoTracking().SingleAsync(page => page.Id == root.Id);
            Assert.Equal(studied, saved.IsStudied);
            Assert.Equal(root.ContentMarkdown, saved.ContentMarkdown);
            Assert.Equal(updatedAt, saved.UpdatedAt);
            Assert.False((await db.WikiPages.AsNoTracking().SingleAsync(page => page.Id == child.Id)).IsStudied);
            var detail = await InvokeWiki("GetWikiPageAsync", db, root.Id);
            Assert.Equal(studied, Assert.IsType<WikiPageResponse>(((IValueHttpResult)detail).Value).IsStudied);
            var tree = await InvokeWiki("GetWikiTreeAsync", db, false);
            Assert.Equal(studied, Assert.IsType<WikiTreeNodeResponse[]>(((IValueHttpResult)tree).Value).Single(page => page.Id == root.Id).IsStudied);
        }
        var after = await new WikiStudyService(db).GetOverviewAsync();
        Assert.Equal(history.History, after.History);
        Assert.Equal(history.Pages.Single(p => p.Id == root.Id).Modes, after.Pages.Single(p => p.Id == root.Id).Modes);
        var missing = await InvokeWiki("SetWikiStudiedAsync", db, Guid.NewGuid(), new WikiStudiedRequest(true));
        Assert.Equal(404, ((IStatusCodeHttpResult)missing).StatusCode);
        // Pages without knowledge checks can also be marked independently.
        await InvokeWiki("SetWikiStudiedAsync", db, child.Id, new WikiStudiedRequest(true));
        Assert.True((await db.WikiPages.AsNoTracking().SingleAsync(page => page.Id == child.Id)).IsStudied);
    }

    private static async Task<IResult> InvokeWiki(string name, params object[] arguments) =>
        await (Task<IResult>)typeof(WikiEndpoints).GetMethod(name, BindingFlags.Static | BindingFlags.NonPublic)!.Invoke(null, arguments)!;

    [Fact]
    public async Task PartialSessionsCreditOnlyAnsweredPagesAndCompleteAcrossSessions()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var db = fixture.Db;
        var root = CreatePage("Root", "root", 2);
        var child = CreatePage("Child", "root/child", 1, root.Id);
        db.WikiPages.AddRange(root, child);
        await db.SaveChangesAsync();
        var service = new WikiStudyService(db);

        var sessionId = Guid.NewGuid();
        var firstQuestion = root.QuizQuestions.First();
        var first = new SaveWikiStudyRequest(sessionId, [Answer(root, firstQuestion, false), Answer(child, child.QuizQuestions.Single(), true)]);
        Assert.Null(await service.SaveAsync(first));
        Assert.Null(await service.SaveAsync(first));
        Assert.Equal(1, await db.WikiStudySessions.CountAsync());
        var overview = await service.GetOverviewAsync();
        var rootQuiz = overview.Pages.Single(p => p.Id == root.Id).Modes.Single(m => m.Kind == "quiz");
        Assert.Equal(1, rootQuiz.Covered);
        Assert.Null(rootQuiz.LastCompletedAt);
        Assert.Null(rootQuiz.NextReviewAt);
        var childQuiz = overview.Pages.Single(p => p.Id == child.Id).Modes.Single(m => m.Kind == "quiz");
        Assert.NotNull(childQuiz.LastCompletedAt);
        Assert.NotNull(childQuiz.NextReviewAt);

        Assert.Null(await service.SaveAsync(new(Guid.NewGuid(), [Answer(root, root.QuizQuestions.Last(), true)])));
        overview = await service.GetOverviewAsync();
        rootQuiz = overview.Pages.Single(p => p.Id == root.Id).Modes.Single(m => m.Kind == "quiz");
        Assert.Equal(2, rootQuiz.Covered);
        Assert.Equal(1, rootQuiz.Correct);
        Assert.NotNull(rootQuiz.LastCompletedAt);
        Assert.Equal(rootQuiz.LastCompletedAt!.Value.AddDays(30), rootQuiz.NextReviewAt);
        Assert.Null(overview.Pages.Single(p => p.Id == root.Id).Modes.Single(m => m.Kind == "flashcard").LastPracticedAt);

        // Start a new review cycle: the previous cycle cannot fill its missing answers.
        var previousCompletion = rootQuiz.LastCompletedAt;
        Assert.Null(await service.SaveAsync(new(Guid.NewGuid(), [Answer(root, firstQuestion, true)])));
        rootQuiz = (await service.GetOverviewAsync()).Pages.Single(p => p.Id == root.Id).Modes.Single(m => m.Kind == "quiz");
        Assert.Equal(1, rootQuiz.Covered);
        Assert.Equal(previousCompletion, rootQuiz.LastCompletedAt);
    }

    [Fact]
    public async Task ArchivedAndExcludedBranchesDoNotReceiveCreditAndSettingsRecalculateDueDates()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var db = fixture.Db;
        var root = CreatePage("Root", "root", 1);
        var child = CreatePage("Child", "root/child", 1, root.Id);
        var archived = CreatePage("Archived", "archived", 1);
        archived.IsArchived = true;
        db.WikiPages.AddRange(root, child, archived);
        await db.SaveChangesAsync();
        var service = new WikiStudyService(db);
        root.ReviewEnabled = false;
        child.ReviewEnabled = false;
        await db.SaveChangesAsync();
        Assert.Null(await service.SaveAsync(new(Guid.NewGuid(), [Answer(child, child.QuizQuestions.Single(), true), Answer(archived, archived.QuizQuestions.Single(), true)])));
        Assert.Empty(await db.WikiStudyAnswers.ToListAsync());
        root.ReviewEnabled = true;
        child.ReviewEnabled = true;
        await db.SaveChangesAsync();
        Assert.Null(await service.SaveAsync(new(Guid.NewGuid(), [Answer(child, child.QuizQuestions.Single(), true)])));
        db.WikiStudySettings.Add(new() { IntervalDays = 7 });
        await db.SaveChangesAsync();
        var mode = (await service.GetOverviewAsync()).Pages.Single(p => p.Id == child.Id).Modes.Single(m => m.Kind == "quiz");
        Assert.Equal(mode.LastCompletedAt!.Value.AddDays(7), mode.NextReviewAt);
        child.ReviewIntervalDays = 14;
        await db.SaveChangesAsync();
        mode = (await service.GetOverviewAsync()).Pages.Single(p => p.Id == child.Id).Modes.Single(m => m.Kind == "quiz");
        Assert.Equal(mode.LastCompletedAt!.Value.AddDays(14), mode.NextReviewAt);
    }

    [Theory]
    [InlineData("_AddWikiSources")]
    [InlineData("_AddWikiStudyTracking")]
    public async Task MigrationAndOldBackupRestorePreserveExistingWikiTextAndImages(string schemaSuffix)
    {
        await using var fixture = await DatabaseFixture.CreateAsync(migrate: false);
        var db = fixture.Db;
        var migrations = db.Database.GetMigrations().ToArray();
        var oldSchema = migrations.Single(migration => migration.EndsWith(schemaSuffix));
        await db.GetService<IMigrator>().MigrateAsync(oldSchema);
        var id = Guid.NewGuid();
        var imageId = Guid.NewGuid();
        var now = DateTime.UtcNow;
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO WikiPages (Id,Title,Slug,Path,Depth,SortOrder,Summary,ContentMarkdown,IsArchived,CreatedAt,UpdatedAt) VALUES ({id},{"Original"},{"original"},{"original"},{0},{0},{"Existing summary"},{"## Original text\n\nNever lose this."},{false},{now},{now})");
        byte[] imageBytes = [1, 2, 3, 4];
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO WikiImages (Id,FileName,ContentType,Sha256,SizeBytes,Data,CreatedAt) VALUES ({imageId},{"original.png"},{"image/png"},{new string('a',64)},{4L},{imageBytes},{now})");
        if (schemaSuffix == "_AddWikiStudyTracking")
        {
            var questionId = Guid.NewGuid();
            var sessionId = Guid.NewGuid();
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO WikiQuizQuestions (Id,WikiPageId,Prompt,SortOrder,CreatedAt,UpdatedAt) VALUES ({questionId},{id},{"Existing question"},{0},{now},{now})");
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO WikiQuizOptions (Id,WikiQuizQuestionId,Text,IsCorrect,SortOrder) VALUES ({Guid.NewGuid()},{questionId},{"Correct"},{true},{0})");
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO WikiStudySessions (Id,CompletedAt) VALUES ({sessionId},{now})");
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO WikiStudyAnswers (Id,SessionId,WikiPageId,ItemId,Kind,IsCorrect) VALUES ({Guid.NewGuid()},{sessionId},{id},{questionId},{"quiz"},{true})");
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO WikiStudyProgress (WikiPageId,Kind,LastPracticedAt,LastCompletedAt) VALUES ({id},{"quiz"},{now},{now})");
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO WikiStudySettings (Id,IntervalDays) VALUES ({1},{7})");
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE WikiPages SET ReviewIntervalDays = {14} WHERE Id = {id}");
        }

        async Task AssertOriginalStudyAsync()
        {
            if (schemaSuffix != "_AddWikiStudyTracking") return;
            var overview = await new WikiStudyService(db).GetOverviewAsync();
            Assert.Equal(7, overview.IntervalDays);
            var session = Assert.Single(overview.History);
            Assert.Equal(1, session.Answered);
            Assert.Equal(1, session.Correct);
            Assert.Equal(now, session.CompletedAt);
            var topic = Assert.Single(overview.Pages);
            Assert.Equal(14, topic.IntervalDays);
            var quiz = topic.Modes.Single(mode => mode.Kind == "quiz");
            Assert.Equal(1, quiz.Total);
            Assert.Equal(1, quiz.Correct);
            Assert.Equal(now.AddDays(14), quiz.NextReviewAt);
        }

        var archive = await CreateArchiveAsync(fixture.Path, oldSchema);
        using (var services = new ServiceCollection()
            .AddDbContext<RepetitioDbContext>(options => options.UseSqlite($"Data Source={fixture.Path};Pooling=False"))
            .Configure<BackupOptions>(options => options.Directory = fixture.Backups)
            .AddSingleton<BackupArchiveValidator>()
            .AddScoped<IRepetitioBackupService, RepetitioBackupService>().BuildServiceProvider())
            await services.ApplyDatabaseMigrationsAsync();
        Assert.Single(Directory.GetFiles(fixture.Backups, "repetitio-pre-migration-*.zip"));
        var page = await db.WikiPages.SingleAsync();
        Assert.Equal("## Original text\n\nNever lose this.", page.ContentMarkdown);
        Assert.True(page.ReviewEnabled);
        Assert.False(page.IsStudied);
        Assert.Equal(imageBytes, (await db.WikiImages.SingleAsync()).Data);
        await AssertOriginalStudyAsync();
        db.ChangeTracker.Clear();

        var service = new RepetitioBackupService(db, new BackupArchiveValidator(), Options.Create(new BackupOptions { Directory = fixture.Backups }));
        archive.Position = 0;
        var validation = await service.ValidateAsync(archive);
        Assert.True(validation.IsValid, validation.Message);
        archive.Position = 0;
        var import = await service.ImportAsync(archive);
        Assert.True(import.Imported, import.Message);
        Assert.NotNull(import.PreImportBackupFileName);
        Assert.True(File.Exists(System.IO.Path.Combine(fixture.Backups, import.PreImportBackupFileName)));
        Assert.Equal(imageBytes, (await db.WikiImages.AsNoTracking().SingleAsync()).Data);
        Assert.Equal("## Original text\n\nNever lose this.", (await db.WikiPages.AsNoTracking().SingleAsync()).ContentMarkdown);
        Assert.False((await db.WikiPages.AsNoTracking().SingleAsync()).IsStudied);
        await AssertOriginalStudyAsync();
        var exported = await service.ExportAsync();
        using var stream = new MemoryStream(exported.Contents);
        Assert.True((await service.ValidateAsync(stream)).IsValid);
    }

    [Fact]
    public async Task ExistingUserBackupCanBeUpgradedWithoutChangingItsContents()
    {
        // Opt-in verification runs against a temporary copy of an exported user backup.
        var archivePath = Environment.GetEnvironmentVariable("REPETITIO_COMPATIBILITY_BACKUP");
        if (string.IsNullOrWhiteSpace(archivePath)) return;
        await using var fixture = await DatabaseFixture.CreateAsync();
        var db = fixture.Db;
        var validator = new BackupArchiveValidator();
        await using var input = File.OpenRead(archivePath);
        using var extracted = await validator.ValidateArchiveAsync(input, db.Database.GetMigrations().Last());
        Assert.True(extracted.Validation.IsValid, extracted.Validation.Message);
        using var source = new SqliteConnection($"Data Source={extracted.DatabasePath};Mode=ReadOnly;Pooling=False");
        await source.OpenAsync();
        var oldSchema = await ReadSnapshotSchemaAsync(source);
        var before = await SnapshotAsync(source, oldSchema);
        await using (var copy = new RepetitioDbContext(new DbContextOptionsBuilder<RepetitioDbContext>().UseSqlite($"Data Source={extracted.DatabasePath};Pooling=False").Options))
            await copy.Database.MigrateAsync();
        var after = await SnapshotAsync(source, oldSchema);
        Assert.Equal(before, after);
        await using var originalArchive = File.OpenRead(archivePath);
        var service = new RepetitioBackupService(db, validator, Options.Create(new BackupOptions { Directory = fixture.Backups }));
        var result = await service.ImportAsync(originalArchive);
        Assert.True(result.Imported, result.Message);
        using var restored = new SqliteConnection($"Data Source={fixture.Path};Mode=ReadOnly;Pooling=False");
        await restored.OpenAsync();
        Assert.Equal(before, await SnapshotAsync(restored, oldSchema));
    }

    [Fact]
    public async Task BackupRoundTripIncludesWikiHistoryAndReviewPreferences()
    {
        await using var source = await DatabaseFixture.CreateAsync();
        var page = CreatePage("Tracked", "tracked", 1);
        page.ReviewIntervalDays = 14;
        page.IsStudied = true;
        source.Db.WikiPages.Add(page);
        source.Db.WikiStudySettings.Add(new() { IntervalDays = 7 });
        await source.Db.SaveChangesAsync();
        var study = new WikiStudyService(source.Db);
        Assert.Null(await study.SaveAsync(new(Guid.NewGuid(), [Answer(page, page.QuizQuestions.Single(), true)])));
        var question = page.QuizQuestions.Single();
        var savedPractice = await InvokeWiki("UpdateWikiPracticeAsync", source.Db, page.Id, new UpdateWikiPracticeRequest(
            page.UpdatedAt,
            [new() { Prompt = question.Prompt, Explanation = question.Explanation, Options = question.Options.OrderBy(option => option.SortOrder)
                .Select(option => new WikiQuizOptionRequest { Text = option.Text, IsCorrect = option.IsCorrect }).ToArray() }],
            [new() { Front = "Added in the form", Back = "Must survive backup restore" }]));
        Assert.Equal(200, ((IStatusCodeHttpResult)savedPractice).StatusCode);
        var backup = new RepetitioBackupService(source.Db, new BackupArchiveValidator(), Options.Create(new BackupOptions { Directory = source.Backups }));
        var export = await backup.ExportAsync();
        await using var target = await DatabaseFixture.CreateAsync();
        var restore = new RepetitioBackupService(target.Db, new BackupArchiveValidator(), Options.Create(new BackupOptions { Directory = target.Backups }));
        using var archive = new MemoryStream(export.Contents);
        Assert.True((await restore.ImportAsync(archive)).Imported);
        Assert.True((await target.Db.WikiPages.AsNoTracking().SingleAsync()).IsStudied);
        var restoredCard = await target.Db.WikiFlashcards.AsNoTracking().SingleAsync();
        Assert.Equal("Added in the form", restoredCard.Front);
        Assert.Equal("Must survive backup restore", restoredCard.Back);
        Assert.Equal(question.Id, (await target.Db.WikiQuizQuestions.AsNoTracking().SingleAsync()).Id);
        var overview = await new WikiStudyService(target.Db).GetOverviewAsync();
        Assert.Equal(7, overview.IntervalDays);
        Assert.Single(overview.History);
        var topic = Assert.Single(overview.Pages);
        Assert.Equal(14, topic.IntervalDays);
        var mode = topic.Modes.Single(m => m.Kind == "quiz");
        Assert.Equal(1, mode.Correct);
        Assert.Equal(mode.LastCompletedAt!.Value.AddDays(14), mode.NextReviewAt);
    }

    private static async Task<Dictionary<string, List<string>>> ReadSnapshotSchemaAsync(SqliteConnection connection)
    {
        using var tables = connection.CreateCommand();
        tables.CommandText = "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '__EFMigrationsHistory' ORDER BY name";
        var names = new List<string>();
        await using (var reader = await tables.ExecuteReaderAsync()) while (await reader.ReadAsync()) names.Add(reader.GetString(0));
        var schema = new Dictionary<string, List<string>>();
        foreach (var name in names)
        {
            var columns = new List<string>();
            using var command = connection.CreateCommand();
            command.CommandText = $"PRAGMA table_info({QuoteIdentifier(name)})";
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync()) columns.Add(reader.GetString(1));
            schema.Add(name, columns);
        }
        return schema;
    }

    private static async Task<string[]> SnapshotAsync(SqliteConnection connection, Dictionary<string, List<string>> oldSchema)
    {
        var lines = new List<string>();
        foreach (var (name, columns) in oldSchema)
        {
            using var command = connection.CreateCommand();
            command.CommandText = $"SELECT {string.Join(", ", columns.Select(QuoteIdentifier))} FROM {QuoteIdentifier(name)}";
            await using var rows = await command.ExecuteReaderAsync();
            while (await rows.ReadAsync())
            {
                var values = Enumerable.Range(0, rows.FieldCount).Select(rows.GetValue).ToArray();
                var row = JsonSerializer.SerializeToUtf8Bytes(values);
                lines.Add(name + ":" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(row)));
            }
        }
        return lines.Order().ToArray();
    }

    private static string QuoteIdentifier(string identifier) => "\"" + identifier.Replace("\"", "\"\"") + "\"";

    private static WikiPage CreatePage(string title, string path, int questions, Guid? parent = null)
    {
        var page = new WikiPage { Id = Guid.NewGuid(), ParentId = parent, Title = title, Slug = path.Split('/').Last(), Path = path, CreatedAt = DateTime.UtcNow, UpdatedAt = DateTime.UtcNow };
        for (var i = 0; i < questions; i++)
        {
            var question = new WikiQuizQuestion { Id = Guid.NewGuid(), Prompt = "Question " + i, SortOrder = i };
            question.Options.Add(new() { Id = Guid.NewGuid(), Text = "Correct", IsCorrect = true });
            question.Options.Add(new() { Id = Guid.NewGuid(), Text = "Incorrect", IsCorrect = false, SortOrder = 1 });
            page.QuizQuestions.Add(question);
        }
        return page;
    }

    private static WikiStudyAnswerRequest Answer(WikiPage page, WikiQuizQuestion question, bool correct) =>
        new(page.Id, question.Id, "quiz", question.Options.Single(option => option.IsCorrect == correct).Id, null);

    private static async Task<MemoryStream> CreateArchiveAsync(string database, string schema)
    {
        var stream = new MemoryStream();
        using (var zip = new ZipArchive(stream, ZipArchiveMode.Create, true))
        {
            var manifest = new BackupManifest { Application = BackupManifest.ExpectedApplication,
                SchemaVersion = BackupManifest.CurrentSchemaVersion, DatabaseSchemaVersion = schema, CreatedAt = DateTimeOffset.UtcNow };
            await using (var output = zip.CreateEntry("manifest.json").Open()) await JsonSerializer.SerializeAsync(output, manifest);
            zip.CreateEntryFromFile(database, "repetitio.db");
        }
        stream.Position = 0;
        return stream;
    }

    private sealed class DatabaseFixture : IAsyncDisposable
    {
        public string DirectoryPath { get; } = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "repetitio-wiki-test-" + Guid.NewGuid().ToString("N"));
        public string Path => System.IO.Path.Combine(DirectoryPath, "test.db");
        public string Backups => System.IO.Path.Combine(DirectoryPath, "backups");
        public RepetitioDbContext Db { get; private set; } = null!;
        public static async Task<DatabaseFixture> CreateAsync(bool migrate = true)
        {
            var fixture = new DatabaseFixture();
            Directory.CreateDirectory(fixture.DirectoryPath);
            fixture.Db = new(new DbContextOptionsBuilder<RepetitioDbContext>().UseSqlite($"Data Source={fixture.Path};Pooling=False").Options);
            if (migrate) await fixture.Db.Database.MigrateAsync();
            return fixture;
        }
        public async ValueTask DisposeAsync() { await Db.DisposeAsync(); Directory.Delete(DirectoryPath, true); }
    }
}
