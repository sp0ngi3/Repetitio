import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import {
  completeFlashcardSession,
  createFlashcard,
  createFlashcardDeck,
  createWikiPage,
  createMissedFlashcardDeckSession,
  createNotePage,
  createPracticeSession,
  deleteDsaProblem,
  deleteFlashcard,
  deleteFlashcardDeck,
  deleteWikiPage,
  deleteNotePage,
  executeBasicExercise,
  getBackupStatus,
  getBasicExercises,
  getDashboard,
  getDsaProblemTemplate,
  getDsaProblems,
  getFlashcard,
  getFlashcardDeck,
  getFlashcardDecks,
  getFlashcards,
  getHealthStatus,
  getLearningItems,
  getNotePages,
  getWikiImageUrl,
  getWikiPage,
  getWikiPages,
  getWikiTree,
  getWikiStudy,
  importWikiImageUrl,
  getSystemDesignProblemTemplate,
  getSystemDesignProblems,
  importDsaProblems,
  importFlashcardsBatch,
  importWikiPages,
  importBackup,
  updateDsaProblem,
  updateFlashcard,
  updateFlashcardDeck,
  updateWikiPage,
  updateNotePage,
  updateSystemDesignProblem,
  uploadWikiImage,
  validateBackup
} from "./api";
import { createDefaultNextReviewDate } from "./reviewSchedule";
import type {
  BasicExercise,
  Dashboard,
  DsaProblem,
  DsaProblemTemplate,
  Flashcard,
  FlashcardDeck,
  FlashcardDeckSummary,
  LearningItem,
  NotePage,
  SystemDesignProblem,
  SystemDesignProblemTemplate,
  WikiImage,
  WikiPage as WikiPageRecord,
  WikiTreeNode
} from "./types";

vi.mock("./api", () => ({
  getPlaygroundStatus: async () => ({ available: true }),
  completeFlashcardSession: vi.fn(),
  createFlashcard: vi.fn(),
  createFlashcardDeck: vi.fn(),
  createMissedFlashcardDeckSession: vi.fn(),
  createNotePage: vi.fn(),
  createDsaProblem: vi.fn(),
  createDsaSolution: vi.fn(),
  createLearningItem: vi.fn(),
  createPracticeSession: vi.fn(),
  createSystemDesignProblem: vi.fn(),
  createWikiPage: vi.fn(),
  deleteFlashcard: vi.fn(),
  deleteFlashcardDeck: vi.fn(),
  deleteNotePage: vi.fn(),
  deleteDsaProblem: vi.fn(),
  deleteSystemDesignProblem: vi.fn(),
  deleteWikiPage: vi.fn(),
  backupDownloadUrl: "/api/backup/export",
  executeBasicExercise: vi.fn(),
  getBackupStatus: vi.fn(),
  getBasicExercises: vi.fn(),
  getDashboard: vi.fn(),
  getDsaProblemTemplate: vi.fn(),
  getDsaProblems: vi.fn(),
  getFlashcard: vi.fn(),
  getFlashcardDeck: vi.fn(),
  getFlashcardDecks: vi.fn(),
  getFlashcards: vi.fn(),
  getHealthStatus: vi.fn(),
  getLearningItems: vi.fn(),
  getNotePages: vi.fn(),
  getWikiImageUrl: vi.fn((id: string) => `http://localhost:5182/api/wiki/images/${id}`),
  getWikiPage: vi.fn(),
  getWikiPages: vi.fn(),
  getWikiTree: vi.fn(),
  getWikiStudy: vi.fn(),
  saveWikiStudy: vi.fn(),
  saveWikiStudySettings: vi.fn(),
  saveWikiReviewPreference: vi.fn(),
  importWikiImageUrl: vi.fn(),
  getSystemDesignProblemTemplate: vi.fn(),
  getSystemDesignProblems: vi.fn(),
  importDsaProblems: vi.fn(),
  importFlashcardsBatch: vi.fn(),
  importWikiPages: vi.fn(),
  updateDsaProblem: vi.fn(),
  updateFlashcard: vi.fn(),
  updateFlashcardDeck: vi.fn(),
  updateNotePage: vi.fn(),
  updateSystemDesignProblem: vi.fn(),
  updateWikiPage: vi.fn(),
  uploadWikiImage: vi.fn(),
  importBackup: vi.fn(),
  validateBackup: vi.fn()
}));

/**
 * Mocked dashboard response used by component tests.
 */
const dashboard: Dashboard = {
  practicesToday: 0,
  practicesThisWeek: 0,
  dueReviewCount: 0,
  neverPracticedCount: 0,
  dueReviews: [],
  interviewPlan: [],
  weaknessMap: [],
  recentPractice: []
};

/**
 * Creates a mocked Basics exercise response for component tests.
 *
 * @param overrides - Exercise values to override.
 * @returns A mocked Basics exercise.
 */
function createBasicExercise(overrides: Partial<BasicExercise>): BasicExercise {
  return {
    slug: "reverse-linked-list",
    learningItemId: "basic-1",
    title: "Reverse Linked List",
    language: "C#",
    difficulty: "Easy",
    instructions: "Reverse a singly linked list.",
    problemStatement: "Reverse the list in place and return the new head.",
    examples: "Example panel content\nInput: 1 -> 2\nOutput: 2 -> 1",
    constraints: "Constraint panel content\n- The list may be empty.",
    testCases: "Reverse(null) => null",
    approachGuide: "Keep previous, current, and next pointers.",
    starterCode: "public static class Solution { public static ListNode? Reverse(ListNode? head) => head; }",
    functionSignature: "public static ListNode? Reverse(ListNode? head)",
    referenceSolution: "return previous;",
    tags: ["linked-list", "pointers"],
    status: "NotStarted",
    confidence: null,
    lastPracticedAt: null,
    nextReviewAt: null,
    totalAttempts: 0,
    successfulAttempts: 0,
    practiceSessions: [],
    ...overrides
  };
}

/**
 * Mocked Basics catalog response used by component tests.
 */
const basics: BasicExercise[] = [
  createBasicExercise({}),
  ...Array.from({ length: 12 }, (_, index) =>
    createBasicExercise({
      slug: `generated-basic-${index + 1}`,
      learningItemId: `basic-generated-${index + 1}`,
      title: `Generated Basic ${index + 1}`,
      instructions: `Practice generated pattern ${index + 1}.`,
      problemStatement: `Solve generated pattern ${index + 1}.`,
      functionSignature: `public static int Solve${index + 1}(int[] nums)`,
      tags: index % 2 === 0 ? ["array", "prefix-sum"] : ["binary-search"],
      successfulAttempts: index % 3
    })
  )
];

/**
 * Mocked learning item response used by component tests.
 */
const learningItems: LearningItem[] = [
  {
    id: "item-1",
    type: "Dsa",
    title: "Two Sum",
    description: "Hash map warmup.",
    status: "NotStarted",
    difficulty: "Easy",
    confidence: null,
    createdAt: "2026-08-30T12:00:00Z",
    updatedAt: "2026-08-30T12:00:00Z",
    lastPracticedAt: null,
    nextReviewAt: null,
    tags: ["hash-map"],
    totalAttempts: 0
  },
  {
    id: "flashcard-1",
    type: "Flashcard",
    title: "CAP theorem",
    description: "Distributed systems flashcard.",
    status: "NotStarted",
    difficulty: "Medium",
    confidence: null,
    createdAt: "2026-08-30T12:00:00Z",
    updatedAt: "2026-08-30T12:00:00Z",
    lastPracticedAt: null,
    nextReviewAt: null,
    tags: ["system-design"],
    totalAttempts: 0
  }
];

/**
 * Mocked wiki page response used by component tests.
 */
const wikiPages: WikiPageRecord[] = [
  {
    isStudied: false,
    id: "wiki-1",
    parentId: null,
    title: "Algorithm",
    slug: "algorithm",
    path: "algorithm",
    depth: 0,
    sortOrder: 0,
    summary: "A precise procedure for solving a class of problems.",
    contentMarkdown: "## Definition\n\nAn algorithm has finite steps.",
    isArchived: false,
    childCount: 0,
    createdAt: "2026-09-08T12:00:00Z",
    updatedAt: "2026-09-08T12:00:00Z",
    sources: [
      {
        id: "wiki-source-1",
        title: "Designing Data-Intensive Applications",
        type: "Book",
        author: "Martin Kleppmann",
        locator: "Chapter 1",
        notes: "Reference source for fundamentals.",
        url: null,
        sortOrder: 0
      }
    ],
    quizQuestions: [
      {
        id: "wiki-quiz-1",
        prompt: "What is an algorithm?",
        explanation: "It is a finite, well-defined procedure.",
        sortOrder: 0,
        options: [
          { id: "wiki-option-1", text: "A finite procedure.", isCorrect: true, sortOrder: 0 },
          { id: "wiki-option-2", text: "Only a database table.", isCorrect: false, sortOrder: 1 }
        ]
      }
    ],
    flashcards: [
      {
        id: "wiki-flashcard-1",
        front: "Algorithm",
        back: "Finite procedure for solving a class of problems.",
        sortOrder: 0
      }
    ]
  }
];

/**
 * Mocked wiki tree response used by component tests.
 */
const wikiTreeNodes: WikiTreeNode[] = [
  {
    isStudied: false,
    id: "wiki-1",
    parentId: null,
    title: "Algorithm",
    path: "algorithm",
    depth: 0,
    sortOrder: 0,
    updatedAt: "2026-09-08T12:00:00Z"
  }
];

/**
 * Mocked local wiki image upload response used by component tests.
 */
const wikiImage: WikiImage = {
  id: "11111111-1111-1111-1111-111111111111",
  fileName: "diagram.png",
  contentType: "image/png",
  sizeBytes: 7,
  sha256: "abc123",
  url: "/api/wiki/images/11111111-1111-1111-1111-111111111111",
  markdownSnippet: "![diagram](wiki-image:11111111-1111-1111-1111-111111111111)",
  createdAt: "2026-09-09T12:00:00Z"
};

/**
 * Mocked flashcard response used by component tests.
 */
const flashcards: Flashcard[] = [
  {
    id: "flashcard-1",
    title: "CAP theorem",
    description: "Distributed systems flashcard.",
    question: "What does CAP theorem say?",
    explanation: "A distributed system can provide at most two of consistency, availability, and partition tolerance.",
    source: "System Design",
    status: "NotStarted",
    difficulty: "Medium",
    confidence: null,
    lastPracticedAt: null,
    nextReviewAt: null,
    tags: ["system-design"],
    learningSessions: [{ id: "deck-1", name: "Interview flashcards" }],
    totalReviews: 0,
    knownReviews: 0,
    practiceSessions: []
  },
  {
    id: "flashcard-2",
    title: "Binary search invariant",
    description: "Algorithm flashcard.",
    question: "What invariant should binary search preserve?",
    explanation: "The answer stays inside the current low-high search interval.",
    source: "Basics",
    status: "InProgress",
    difficulty: "Easy",
    confidence: 3,
    lastPracticedAt: null,
    nextReviewAt: null,
    tags: ["binary-search"],
    learningSessions: [{ id: "deck-1", name: "Interview flashcards" }],
    totalReviews: 1,
    knownReviews: 1,
    practiceSessions: []
  },
  ...Array.from({ length: 11 }, (_, index) => ({
    id: `flashcard-generated-${index + 1}`,
    title: `Generated Flashcard ${index + 1}`,
    description: "Generated flashcard.",
    question: `Question ${index + 1}?`,
    explanation: `Explanation ${index + 1}.`,
    source: "Generated",
    status: "NotStarted" as const,
    difficulty: "Easy" as const,
    confidence: null,
    lastPracticedAt: null,
    nextReviewAt: null,
    tags: ["generated"],
    learningSessions: [],
    totalReviews: 0,
    knownReviews: 0,
    practiceSessions: []
  }))
];

/**
 * Mocked saved flashcard learning sessions used by component tests.
 */
const flashcardDecks: FlashcardDeck[] = [
  {
    id: "deck-1",
    name: "Interview flashcards",
    description: "Mixed review.",
    cards: flashcards,
    defaultSessionSize: 25,
    totalRuns: 2,
    totalReviews: 4,
    knownReviews: 3,
    lastPracticedAt: "2026-08-30T12:00:00Z",
    nextReviewAt: "2026-09-06T12:00:00Z",
    createdAt: "2026-08-30T12:00:00Z",
    updatedAt: "2026-08-30T12:00:00Z",
    tags: ["system-design", "binary-search", "generated"]
  }
];

/**
 * Mocked lightweight saved session response used by paginated dashboard tests.
 */
const flashcardDeckSummaries: FlashcardDeckSummary[] = flashcardDecks.map((deck) => ({
  id: deck.id,
  name: deck.name,
  description: deck.description,
  cardCount: deck.cards.length,
  defaultSessionSize: deck.defaultSessionSize,
  totalRuns: deck.totalRuns,
  totalReviews: deck.totalReviews,
  knownReviews: deck.knownReviews,
  lastPracticedAt: deck.lastPracticedAt,
  nextReviewAt: deck.nextReviewAt,
  createdAt: deck.createdAt,
  updatedAt: deck.updatedAt,
  tags: deck.tags
}));

/**
 * Mocked DSA problem response used by component tests.
 */
const dsaProblems: DsaProblem[] = [
  {
    id: "dsa-1",
    title: "Valid Parentheses",
    description: "Stack warmup.",
    status: "InProgress",
    difficulty: "Easy",
    confidence: 3,
    lastPracticedAt: "2026-08-24T12:00:00Z",
    nextReviewAt: "2026-08-31T12:00:00Z",
    totalAttempts: 2,
    successfulAttempts: 1,
    source: "LeetCode",
    externalUrl: null,
    tags: ["stack"],
    problemStatement: null,
    testCases: null,
    assumptions: null,
    approach: "Use a stack and match every closing bracket with the top opener.",
    notes: "Remember to reject closing brackets when the stack is empty.",
    whatHelped: "Mapping closers to openers.",
    whatWasDifficult: "Empty stack edge cases.",
    improveNext: "Name the guard clauses first.",
    knowledgeChecklist: null,
    questionsToAsk: null,
    missedMentalSteps: null,
    expectedTimeComplexity: "O(n)",
    expectedSpaceComplexity: "O(n)",
    solutions: [],
    practiceSessions: [
      {
        id: "dsa-attempt-1",
        learningItemId: "dsa-1",
        learningItemTitle: "Valid Parentheses",
        startedAt: "2026-08-24T12:00:00Z",
        completedAt: "2026-08-24T12:25:00Z",
        durationMs: 1500000,
        outcome: "Completed",
        confidence: 3,
        clarifiedRequirements: true,
        foundEdgeCases: true,
        explainedComplexity: true,
        testedSolution: false,
        communicatedTradeoffs: false,
        approach: "Use stack pop checks for every closer.",
        notes: "Missed the odd length shortcut.",
        sourceCode: "public bool IsValid(string s) => true;",
        whatHelped: "Stack invariant.",
        whatWasDifficult: "Bracket map setup.",
        improveNext: "Write edge cases before code.",
        createdAt: "2026-08-24T12:25:00Z"
      }
    ]
  }
];

/**
 * Mocked DSA template response used by component tests.
 */
const dsaTemplate: DsaProblemTemplate = {
  problemStatement: "Restate the problem.",
  testCases: "Capture examples.",
  assumptions: "Write assumptions.",
  approach: "Explain the approach.",
  knowledgeChecklist: "Know the pattern.",
  questionsToAsk: "Ask about constraints.",
  missedMentalSteps: "Track missed steps."
};

/**
 * Mocked System Design problem response used by component tests.
 */
const systemDesignProblems: SystemDesignProblem[] = [
  {
    id: "system-1",
    title: "Design a Rate Limiter",
    description: "Token bucket and distributed counters.",
    status: "InProgress",
    difficulty: "Medium",
    confidence: 3,
    lastPracticedAt: "2026-08-30T12:45:00Z",
    nextReviewAt: "2026-09-06T12:45:00Z",
    totalAttempts: 1,
    successfulAttempts: 1,
    source: "Personal",
    externalUrl: null,
    tags: ["rate-limiting", "redis"],
    promptMarkdown: "## Scenario\nLimit API requests per user.",
    functionalRequirementsMarkdown: "- Allow requests under limit",
    nonFunctionalRequirementsMarkdown: "- Low latency",
    constraintsMarkdown: "- Distributed clients",
    capacityEstimatesMarkdown: "1000 QPS",
    apiDesignMarkdown: "POST /requests/check",
    dataModelMarkdown: "key: user window",
    architectureMarkdown: "API -> Redis -> workers",
    scalingStrategyMarkdown: "Shard counters",
    tradeoffsMarkdown: "Accuracy vs latency",
    reflectionMarkdown: "## Gaps\nExplain burst handling better.",
    whatHelped: "Drawing the data flow.",
    whatWasDifficult: "Choosing consistency model.",
    improveNext: "Practice global limits.",
    practiceSessions: [
      {
        id: "attempt-1",
        learningItemId: "system-1",
        learningItemTitle: "Design a Rate Limiter",
        startedAt: "2026-08-30T12:00:00Z",
        completedAt: "2026-08-30T12:45:00Z",
        durationMs: 2700000,
        outcome: "Completed",
        confidence: 3,
        clarifiedRequirements: true,
        foundEdgeCases: false,
        explainedComplexity: false,
        testedSolution: false,
        communicatedTradeoffs: true,
        prompt: "Design a distributed rate limiter for user API requests.",
        notes: "Covered core flow.",
        sourceCode: null,
        whatHelped: "Drawing the data flow.",
        whatWasDifficult: "Choosing consistency model.",
        improveNext: "Practice global limits.",
        createdAt: "2026-08-30T12:45:00Z"
      }
    ]
  }
];

/**
 * Mocked System Design template response used by component tests.
 */
const systemDesignTemplate: SystemDesignProblemTemplate = {
  promptMarkdown: "## Scenario\nDesign ...",
  functionalRequirementsMarkdown: "- Users can ...",
  nonFunctionalRequirementsMarkdown: "- Availability:",
  constraintsMarkdown: "- Traffic assumptions:",
  reflectionMarkdown: "## What went well"
};

/**
 * Mocked note pages used by component tests.
 */
const notePages: NotePage[] = [
  {
    id: "note-dsa",
    area: "Dsa",
    title: "DSA Notes",
    contentMarkdown: "## DSA Notes\n\nRemember invariants.",
    sortOrder: 0,
    createdAt: "2026-08-30T12:00:00Z",
    updatedAt: "2026-08-30T12:00:00Z"
  },
  {
    id: "note-system-design",
    area: "SystemDesign",
    title: "System Design Notes",
    contentMarkdown: "## System Design Notes\n\nClarify requirements first.",
    sortOrder: 0,
    createdAt: "2026-08-30T12:00:00Z",
    updatedAt: "2026-08-30T12:00:00Z"
  },
  {
    id: "note-other",
    area: "Other",
    title: "Other Notes",
    contentMarkdown: "## Other Notes",
    sortOrder: 0,
    createdAt: "2026-08-30T12:00:00Z",
    updatedAt: "2026-08-30T12:00:00Z"
  }
];

/**
 * Mocked backup status response used by component tests.
 */
const backupStatus = {
  databasePath: "C:/Users/studn/Desktop/Repetitio/data/repetitio.db",
  databaseExists: true,
  backupDirectory: "C:/Users/studn/Desktop/Repetitio/backups",
  databaseSchemaVersion: "20260830193638_AddSystemDesignTracker"
};

/**
 * Configures default API mocks before each component test.
 */
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.mocked(getDashboard).mockResolvedValue(dashboard);
  vi.mocked(getBasicExercises).mockResolvedValue(basics);
  vi.mocked(getHealthStatus).mockResolvedValue({
    status: "ok",
    checkedAt: "2026-08-31T12:00:00Z",
    databaseConnected: true
  });
  vi.mocked(getLearningItems).mockResolvedValue(learningItems);
  vi.mocked(getDsaProblems).mockResolvedValue(dsaProblems);
  vi.mocked(getDsaProblemTemplate).mockResolvedValue(dsaTemplate);
  vi.mocked(updateDsaProblem).mockImplementation(async (id, request) => ({
    ...dsaProblems[0],
    ...request,
    id,
    externalUrl: request.externalUrl || null,
    source: request.source || null,
    description: request.description || null,
    problemStatement: request.problemStatement || null,
    testCases: request.testCases || null,
    assumptions: request.assumptions || null,
    expectedTimeComplexity: request.expectedTimeComplexity || null,
    expectedSpaceComplexity: request.expectedSpaceComplexity || null
  }));
  vi.mocked(importDsaProblems).mockResolvedValue({
    requestedCount: 2,
    importedCount: 2,
    problemIds: ["dsa-import-1", "dsa-import-2"],
    problems: [
      {
        ...dsaProblems[0],
        id: "dsa-import-1",
        title: "Two Sum",
        tags: ["arrays", "hash-map"]
      },
      {
        ...dsaProblems[0],
        id: "dsa-import-2",
        title: "Maximum Subarray",
        difficulty: "Medium",
        tags: ["arrays", "kadane"]
      }
    ]
  });
  vi.mocked(getFlashcard).mockResolvedValue(flashcards[0]);
  vi.mocked(getFlashcards).mockImplementation(async (filters = {}) => {
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 10;
    const normalizedSearch = filters.search?.trim().toLowerCase() ?? "";
    const filteredCards = normalizedSearch
      ? flashcards.filter((card) =>
          [card.title, card.question, card.explanation, card.source ?? "", ...card.tags]
            .join(" ")
            .toLowerCase()
            .includes(normalizedSearch)
        )
      : flashcards;
    const start = (page - 1) * pageSize;

    return {
      items: filteredCards.slice(start, start + pageSize),
      tags: [...new Set(filteredCards.flatMap((card) => card.tags))].sort(),
      totalCount: filteredCards.length,
      page,
      pageSize
    };
  });
  vi.mocked(getFlashcardDeck).mockResolvedValue(flashcardDecks[0]);
  vi.mocked(getFlashcardDecks).mockImplementation(async (filters = {}) => {
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 10;
    const normalizedSearch = filters.search?.trim().toLowerCase() ?? "";
    const filteredDecks = normalizedSearch
      ? flashcardDeckSummaries.filter((deck) =>
          [deck.name, deck.description ?? ""].join(" ").toLowerCase().includes(normalizedSearch)
        )
      : flashcardDeckSummaries;
    const matchingDecks = filters.wikiPageId
      ? filteredDecks.filter(deck => deck.wikiLink?.id === filters.wikiPageId)
      : filteredDecks;
    const start = (page - 1) * pageSize;

    return {
      items: matchingDecks.slice(start, start + pageSize),
      tags: [...new Set(matchingDecks.flatMap((deck) => deck.tags))].sort(),
      totalCount: matchingDecks.length,
      page,
      pageSize
    };
  });
  vi.mocked(getSystemDesignProblems).mockResolvedValue(systemDesignProblems);
  vi.mocked(getSystemDesignProblemTemplate).mockResolvedValue(systemDesignTemplate);
  vi.mocked(updateSystemDesignProblem).mockImplementation(async (id, request) => ({
    ...systemDesignProblems[0],
    ...request,
    id,
    externalUrl: request.externalUrl || null,
    source: request.source || null,
    description: request.description || null,
    promptMarkdown: request.promptMarkdown || null,
    functionalRequirementsMarkdown: request.functionalRequirementsMarkdown || null,
    nonFunctionalRequirementsMarkdown: request.nonFunctionalRequirementsMarkdown || null,
    constraintsMarkdown: request.constraintsMarkdown || null,
    capacityEstimatesMarkdown: request.capacityEstimatesMarkdown || null,
    apiDesignMarkdown: request.apiDesignMarkdown || null,
    dataModelMarkdown: request.dataModelMarkdown || null,
    architectureMarkdown: request.architectureMarkdown || null,
    scalingStrategyMarkdown: request.scalingStrategyMarkdown || null,
    tradeoffsMarkdown: request.tradeoffsMarkdown || null,
    reflectionMarkdown: request.reflectionMarkdown || null,
    whatHelped: request.whatHelped || null,
    whatWasDifficult: request.whatWasDifficult || null,
    improveNext: request.improveNext || null
  }));
  vi.mocked(getNotePages).mockResolvedValue(notePages);
  vi.mocked(createNotePage).mockResolvedValue({
    id: "note-new",
    area: "Dsa",
    title: "Two pointers",
    contentMarkdown: "Fast and slow pointer reminders.",
    sortOrder: 1,
    createdAt: "2026-08-30T13:00:00Z",
    updatedAt: "2026-08-30T13:00:00Z"
  });
  vi.mocked(updateNotePage).mockImplementation(async (id, request) => ({
    id,
    area: request.area,
    title: request.title,
    contentMarkdown: request.contentMarkdown ?? "",
    sortOrder: request.sortOrder,
    createdAt: "2026-08-30T12:00:00Z",
    updatedAt: "2026-08-30T13:00:00Z"
  }));
  vi.mocked(deleteNotePage).mockResolvedValue();
  vi.mocked(getWikiTree).mockResolvedValue(wikiTreeNodes);
  vi.mocked(getWikiStudy).mockClear();
  vi.mocked(getWikiStudy).mockResolvedValue({ intervalDays: 30, pages: [], history: [] });
  vi.mocked(getWikiPages).mockResolvedValue({
    items: wikiPages,
    totalCount: wikiPages.length,
    page: 1,
    pageSize: 15
  });
  vi.mocked(getWikiPage).mockResolvedValue(wikiPages[0]);
  vi.mocked(createWikiPage).mockResolvedValue(wikiPages[0]);
  vi.mocked(updateWikiPage).mockResolvedValue(wikiPages[0]);
  vi.mocked(deleteWikiPage).mockResolvedValue();
  vi.mocked(importWikiPages).mockResolvedValue({
    importedCount: 1,
    rootPages: wikiPages
  });
  vi.mocked(uploadWikiImage).mockResolvedValue(wikiImage);
  vi.mocked(importWikiImageUrl).mockResolvedValue(wikiImage);
  vi.mocked(getBackupStatus).mockResolvedValue(backupStatus);
  vi.mocked(validateBackup).mockResolvedValue({
    isValid: true,
    message: "Backup is valid.",
    manifest: {
      application: "Repetitio",
      schemaVersion: 1,
      createdAt: "2026-08-30T14:30:00Z",
      databaseSchemaVersion: "20260830193638_AddSystemDesignTracker"
    }
  });
  vi.mocked(importBackup).mockResolvedValue({
    imported: true,
    message: "Backup imported successfully.",
    preImportBackupFileName: "repetitio-pre-import-2026-08-30-143000.zip",
    validation: {
      isValid: true,
      message: "Backup is valid."
    }
  });
  vi.mocked(createFlashcard).mockResolvedValue(flashcards[0]);
  vi.mocked(importFlashcardsBatch).mockResolvedValue({
    requestedCount: 1,
    importedCount: 1,
    flashcardIds: ["flashcard-imported-1"],
    createdLearningSessions: []
  });
  vi.mocked(updateFlashcard).mockResolvedValue(flashcards[0]);
  vi.mocked(deleteFlashcard).mockResolvedValue();
  vi.mocked(createFlashcardDeck).mockResolvedValue(flashcardDecks[0]);
  vi.mocked(createMissedFlashcardDeckSession).mockResolvedValue({
    ...flashcardDecks[0],
    name: "Interview flashcards - missed review",
    description: "Temporary review of flashcards previously missed in Interview flashcards.",
    cards: flashcards.slice(0, 1)
  });
  vi.mocked(updateFlashcardDeck).mockResolvedValue(flashcardDecks[0]);
  vi.mocked(deleteFlashcardDeck).mockResolvedValue();
  vi.mocked(completeFlashcardSession).mockResolvedValue({
    savedReviews: 1,
    knownAnswers: 1,
    missedAnswers: 0
  });
  vi.mocked(executeBasicExercise).mockResolvedValue({
    compiled: true,
    timedOut: false,
    passed: true,
    compilerOutput: null,
    runtimeOutput: null,
    testResults: [
      {
        name: "two nodes",
        passed: true,
        expected: "2 -> 1",
        actual: "2 -> 1",
        error: null
      }
    ]
  });
});

describe("App", () => {
  it("opens Wiki progress from Overview, filters large trees and opens the selected article", async () => {
    const root = { id: "root", title: "Databases", path: "databases", parentId: null,
      isArchived: false, reviewEnabled: true, effectiveReviewEnabled: true, intervalDays: null, modes: [] };
    const article = { ...root, id: wikiPages[0].id, title: wikiPages[0].title,
      path: "databases/zz-article", parentId: root.id, isGolden: true,
      modes: [{ kind: "quiz" as const, total: 2, covered: 2, correct: 2,
        completedRounds: 6, lastPracticedAt: null, lastCompletedAt: null, nextReviewAt: null }] };
    vi.mocked(getWikiStudy).mockResolvedValue({
      intervalDays: 30, history: [],
      pages: [root, article, { ...root, id: "networks", title: "Networks", path: "networks" },
        { ...root, id: "archived", path: "databases/archive", parentId: root.id, isArchived: true },
        { ...root, id: "archived-child", path: "databases/archive/child", parentId: "archived" },
        ...Array.from({ length: 13 }, (_, i) => ({ ...root, id: `topic-${i}`,
          path: `databases/topic-${i}`, parentId: root.id, title: `Topic ${i}` }))]
    });
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Wiki progress" }));
    expect(await screen.findByText("15 articles · 1 Golden · 2 / 2 checks covered")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Open article/ })).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Quiz 6/6")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Topic tree"), { target: { value: "networks" } });
    expect(screen.getByRole("button", { name: "Open article Networks" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Topic tree"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Find an article"), { target: { value: "zz-article" } });
    fireEvent.click(screen.getByRole("button", { name: `Open article ${article.title}` }));
    expect(await screen.findByRole("heading", { name: article.title })).toBeInTheDocument();
    expect(getWikiPage).toHaveBeenCalledWith(article.id);
  });


  it("keeps Wiki study out of Overview without removing the Wiki workspace", async () => {
    render(<App />);
    await screen.findByText("Learning areas");
    expect(screen.queryByRole("heading", { name: "Wiki study" })).not.toBeInTheDocument();
    expect(screen.queryByText("Knowledge practice")).not.toBeInTheDocument();
    expect(getWikiStudy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Wiki" }));
    expect(await screen.findByRole("textbox", { name: "Search topic tree" }, { timeout: 10000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reviews" }));
    expect(await screen.findByRole("heading", { name: "Wiki reviews" })).toBeInTheDocument();
    expect(getWikiStudy).toHaveBeenCalledTimes(1);
  });
  /**
   * Verifies that backup settings expose export and import controls.
   */
  it("renders backup settings", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));

    expect(await screen.findByRole("heading", { name: "Backup" })).toBeInTheDocument();
    expect(screen.getByLabelText("Default next review")).toHaveValue("one-month");
    expect(screen.getByRole("link", { name: "Export Data" })).toHaveAttribute("href", "/api/backup/export");
    expect(screen.getByRole("button", { name: "Validate Backup" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import Data" })).toBeInTheDocument();
  });

  /**
   * Verifies that the manual refresh button is not rendered.
   */
  it("does not render a manual refresh button", async () => {
    render(<App />);

    expect(screen.queryByRole("button", { name: /refresh/i })).not.toBeInTheDocument();
    expect(await screen.findByText("Learning areas")).toBeInTheDocument();
  });

  /**
   * Verifies that Overview practice recommendations can open their source item.
   */
  it("opens a daily plan item from Overview", async () => {
    vi.mocked(getDashboard).mockResolvedValueOnce({
      ...dashboard,
      interviewPlan: [
        {
          id: "dsa-1",
          title: "Valid Parentheses",
          type: "Dsa",
          tags: ["stack"],
          reason: "Low confidence",
          lastPracticedAt: "2026-08-24T12:00:00Z",
          nextReviewAt: "2026-09-06T12:00:00Z",
          confidence: 3,
          totalAttempts: 1
        }
      ]
    });

    render(<App />);

    expect(await screen.findByText("Valid Parentheses")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));

    expect(await screen.findByRole("heading", { name: "Attempt problem" })).toBeInTheDocument();
    expect(screen.getByLabelText("Approach")).toBeInTheDocument();
  });

  /**
   * Verifies that due flashcards from Overview open their learning session instead of the card editor.
   */
  it("opens a due flashcard through its learning session from Overview", async () => {
    vi.mocked(getDashboard).mockResolvedValueOnce({
      ...dashboard,
      dueReviewCount: 1,
      dueReviews: [
        {
          id: "flashcard-1",
          title: "CAP theorem",
          type: "Flashcard",
          lastPracticedAt: "2026-08-30T12:00:00Z",
          nextReviewAt: "2026-09-06T12:00:00Z",
          confidence: 2,
          learningSessionId: "deck-1",
          learningSessionName: "Interview flashcards"
        }
      ]
    });
    vi.mocked(getFlashcardDeck).mockResolvedValueOnce({
      ...flashcardDecks[0],
      cards: flashcards.slice(0, 1)
    });

    render(<App />);

    expect(await screen.findByText("CAP theorem")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open session" }));

    expect(getFlashcardDeck).toHaveBeenCalledWith("deck-1");
    expect(await screen.findByRole("heading", { name: "CAP theorem" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show answer" })).toBeInTheDocument();
  });

  /**
   * Verifies that Daily interview plan flashcards open their saved learning session.
   */
  it("opens a daily flashcard plan item through its learning session", async () => {
    vi.mocked(getDashboard).mockResolvedValueOnce({
      ...dashboard,
      interviewPlan: [
        {
          id: "flashcard-1",
          title: "CAP theorem",
          type: "Flashcard",
          tags: ["system-design"],
          reason: "Never practiced",
          lastPracticedAt: null,
          nextReviewAt: null,
          confidence: null,
          totalAttempts: 0,
          learningSessionId: "deck-1",
          learningSessionName: "Interview flashcards"
        }
      ]
    });
    vi.mocked(getFlashcardDeck).mockResolvedValueOnce({
      ...flashcardDecks[0],
      cards: flashcards.slice(0, 1)
    });

    render(<App />);

    expect(await screen.findByText("CAP theorem")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open session" }));

    expect(getFlashcardDeck).toHaveBeenCalledWith("deck-1");
    expect(await screen.findByRole("heading", { name: "CAP theorem" })).toBeInTheDocument();
  });

  /**
   * Verifies that the application shell can switch to dark mode.
   */
  it("toggles dark mode", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("repetitio-theme")).toBe("dark");
    expect(screen.getByRole("button", { name: "Switch to light mode" })).toBeInTheDocument();
  });

  it("selects both Vaporwave color modes in Settings without writing learning data", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("radio", { name: "Vaporwave" }));
    expect(document.documentElement.dataset.style).toBe("vaporwave");
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("repetitio-visual-style")).toBe("vaporwave");
    fireEvent.change(screen.getByRole("combobox", { name: "Motion preference" }), { target: { value: "reduced" } });
    expect(document.documentElement.dataset.motion).toBe("reduced");
    fireEvent.click(screen.getByRole("radio", { name: "Professional" }));
    expect(document.documentElement.dataset.style).toBe("professional");
    expect(updateWikiPage).not.toHaveBeenCalled();
    expect(createPracticeSession).not.toHaveBeenCalled();
    expect(importBackup).not.toHaveBeenCalled();
  });

  it("restores appearance preferences on startup and exposes current navigation", async () => {
    localStorage.setItem("repetitio-theme", "dark");
    localStorage.setItem("repetitio-visual-style", "vaporwave");
    render(<App />);
    expect(document.documentElement.dataset).toMatchObject({ style: "vaporwave", theme: "dark" });
    expect(screen.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("radio", { name: "Vaporwave" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Settings" })).toHaveAttribute("aria-current", "page");
  });

  /**
   * Verifies that pasted screenshots are uploaded into local wiki storage and embedded in markdown.
   */
  it("uploads pasted wiki screenshots into the article source", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Wiki" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit source" }));

    const editor = await screen.findByLabelText("Article source") as HTMLTextAreaElement;
    const imageFile = new File(["diagram"], "diagram.png", { type: "image/png" });
    editor.setSelectionRange(editor.value.length, editor.value.length);

    fireEvent.paste(editor, {
      clipboardData: {
        files: [imageFile],
        items: [
          {
            kind: "file",
            type: "image/png",
            getAsFile: () => imageFile
          }
        ]
      }
    });

    await waitFor(() => expect(uploadWikiImage).toHaveBeenCalledWith(imageFile));
    expect(editor.value).toContain("![diagram](wiki-image:11111111-1111-1111-1111-111111111111)");
    expect(getWikiImageUrl).toHaveBeenCalledWith("11111111-1111-1111-1111-111111111111");
    expect(await screen.findByAltText("diagram")).toHaveAttribute(
      "src",
      "http://localhost:5182/api/wiki/images/11111111-1111-1111-1111-111111111111"
    );
  });

  /**
   * Verifies that wiki quiz and flashcard JSON inserts are saved with the page.
   */
  it("stores copied web images locally instead of leaving a remote embed", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Wiki" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit source" }));
    const editor = await screen.findByLabelText("Article source") as HTMLTextAreaElement;
    editor.setSelectionRange(0, 0);
    fireEvent.paste(editor, { clipboardData: {
      files: [], items: [], getData: (format: string) => format === "text/html" ? '<img src="https://example.com/diagram.png">' : ""
    } });
    await waitFor(() => expect(importWikiImageUrl).toHaveBeenCalledWith("https://example.com/diagram.png"));
    expect(editor.value).toContain("wiki-image:11111111-1111-1111-1111-111111111111");
    expect(editor.value).not.toContain("https://example.com/diagram.png");
  });

  it("inserts and saves a YouTube video at the Wiki article cursor", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Wiki" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit source" }));
    const editor = await screen.findByLabelText("Article source") as HTMLTextAreaElement;
    editor.setSelectionRange(editor.value.length, editor.value.length);
    fireEvent.click(screen.getByRole("button", { name: /^Video$/ }));
    fireEvent.change(screen.getByLabelText("Video URL"), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: "Insert video" }));
    expect(screen.getByText("Use an HTTPS video URL without credentials.")).toBeInTheDocument();
    const url = "https://youtu.be/M7lc1UVf-VE?t=1m5s";
    fireEvent.change(screen.getByLabelText("Video URL"), { target: { value: url } });
    fireEvent.click(screen.getByRole("button", { name: "Insert video" }));
    expect(editor.value).toContain("\n```wiki-video\n" + url + "\n```");
    fireEvent.click(screen.getByRole("button", { name: "Save article" }));
    await waitFor(() => expect(updateWikiPage).toHaveBeenLastCalledWith("wiki-1",
      expect.objectContaining({ contentMarkdown: expect.stringContaining(url) })));
  });

  it("saves wiki quiz and flashcard inserts from JSON", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Wiki" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit source" }));
    fireEvent.change(await screen.findByLabelText("Quiz JSON"), {
      target: {
        value: JSON.stringify([
          {
            prompt: "Pick the invariant.",
            options: [
              { text: "The answer stays inside the search interval.", isCorrect: true },
              { text: "The array mutates every iteration.", isCorrect: false }
            ],
            explanation: "Binary search keeps narrowing a valid interval."
          }
        ])
      }
    });
    fireEvent.change(screen.getByLabelText("Flashcards JSON"), {
      target: {
        value: JSON.stringify([
          {
            front: "Binary search invariant",
            back: "The target boundary remains in the active range."
          }
        ])
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "Save article" }));

    await waitFor(() => {
      expect(updateWikiPage).toHaveBeenCalledWith(
        "wiki-1",
        expect.objectContaining({
          quizQuestions: [
            expect.objectContaining({
              prompt: "Pick the invariant.",
              options: [
                { text: "The answer stays inside the search interval.", isCorrect: true },
                { text: "The array mutates every iteration.", isCorrect: false }
              ]
            })
          ],
          flashcards: [
            {
              front: "Binary search invariant",
              back: "The target boundary remains in the active range."
            }
          ]
        })
      );
    });
  });

  /**
   * Verifies that System Design has its own dashboard.
   */
  it("renders the dedicated System Design dashboard", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Problems" }));

    expect(await screen.findByRole("heading", { name: "Problems" })).toBeInTheDocument();
    expect(await screen.findByText("Design a Rate Limiter")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Sort by" })).toHaveValue("never-first");
    expect(screen.getByRole("button", { name: "Add problem" })).toBeInTheDocument();
  });

  /**
   * Verifies that the System Design add flow opens one large markdown document editor.
   */
  it("opens the System Design add problem page", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Problems" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add problem" }));

    expect(await screen.findByRole("heading", { name: "Add problem" })).toBeInTheDocument();
    expect(screen.getByLabelText("Statement")).toHaveValue("");
    expect(screen.queryByLabelText("Markdown preview")).not.toBeInTheDocument();
  });

  /**
   * Verifies that the System Design detail page includes practice reflection and previous attempts.
   */
  it("opens System Design detail with reflection and previous attempts", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Problems" }));
    fireEvent.click(await screen.findByText("Design a Rate Limiter"));

    expect(await screen.findByRole("heading", { name: "Practice attempt" })).toBeInTheDocument();
    expect(screen.getByLabelText("Prompt")).toHaveValue("");
    expect(screen.getByLabelText("Reflection")).toHaveValue("");
    expect(screen.getByText("History")).toBeInTheDocument();
    expect(screen.getByText("Last practiced")).toBeInTheDocument();
    expect(screen.getAllByText("Next review").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("3/5 · 45 min"));
    expect(screen.getByText("Design a distributed rate limiter for user API requests.")).toBeInTheDocument();
    expect(screen.getByText("Covered core flow.")).toBeInTheDocument();
    expect(screen.getAllByText("Practice global limits.").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Use prompt" }));

    expect(screen.getByLabelText("Prompt")).toHaveValue("Design a distributed rate limiter for user API requests.");
  });

  it("filters and sorts problems by hashtag and peeks at the saved Markdown answer", async () => {
    const [existing] = systemDesignProblems;
    vi.mocked(getSystemDesignProblems).mockResolvedValue([
      { ...existing, tags: ["z-systems"], sampleSolutionMarkdown: "**Use a token bucket.**" },
      { ...existing, id: "probability-1", title: "Bayes theorem", tags: ["probability"] }
    ]);
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Problems" }));
    const peek = await screen.findByRole("button", { name: "Peek at Design a Rate Limiter" });
    expect(screen.queryByText("Use a token bucket.")).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox", { name: "Sort by" }), { target: { value: "tag" } });
    expect(screen.getAllByRole("button", { name: /^Peek at/ })[0]).toHaveAccessibleName("Peek at Bayes theorem");
    fireEvent.change(screen.getByRole("combobox", { name: "Hashtag" }), { target: { value: "z-systems" } });
    expect(screen.queryByText("Bayes theorem")).not.toBeInTheDocument();
    fireEvent.click(peek);
    expect((await screen.findByText("Use a token bucket.")).tagName).toBe("STRONG");
    fireEvent.click(screen.getByRole("button", { name: "Edit problem" }));
    fireEvent.click(screen.getByText("Sample solution", { selector: "summary" }));
    fireEvent.change(screen.getByLabelText("Edit sample solution"), { target: { value: "Use a sliding log." } });
    fireEvent.click(screen.getByRole("button", { name: "Save problem" }));
    await waitFor(() => expect(updateSystemDesignProblem).toHaveBeenLastCalledWith(
      existing.id, expect.objectContaining({ sampleSolutionMarkdown: "Use a sliding log." })
    ));
  });

  it("edits System Design tags from the detail page", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Problems" }));
    fireEvent.click(await screen.findByText("Design a Rate Limiter"));

    const tagsInput = await screen.findByLabelText("Tags");
    fireEvent.change(tagsInput, { target: { value: "redis, consistency, queues" } });
    fireEvent.click(screen.getByRole("button", { name: "Save problem" }));

    await waitFor(() => {
      expect(updateSystemDesignProblem).toHaveBeenLastCalledWith(
        "system-1",
        expect.objectContaining({
          tags: ["redis", "consistency", "queues"]
        })
      );
    });
  });

  /**
   * Verifies that the DSA page can be opened from navigation.
   */
  it("renders the dedicated DSA tracker page", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "DSA" }));

    expect(await screen.findByRole("heading", { name: "Problems" })).toBeInTheDocument();
    expect(await screen.findByText("Valid Parentheses")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Sort by" })).toHaveValue("never-first");
    expect(screen.getByText("Due now")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add problem" })).toBeInTheDocument();
  });

  /**
   * Verifies that the DSA dashboard paginates long problem lists.
   */
  it("paginates DSA dashboard problems", async () => {
    vi.mocked(getDsaProblems).mockResolvedValueOnce(
      Array.from({ length: 12 }, (_, index) => ({
        ...dsaProblems[0],
        id: `dsa-generated-${index + 1}`,
        title: `Generated DSA ${index + 1}`,
        practiceSessions: []
      }))
    );

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "DSA" }));

    expect(await screen.findByText("Showing 1-10 of 12")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Generated DSA 11/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    expect(screen.getByRole("button", { name: /Generated DSA 11/i })).toBeInTheDocument();
  });

  /**
   * Verifies that DSA tags can be edited from the detail page.
   */
  it("edits DSA tags from the detail page", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "DSA" }));
    fireEvent.click(await screen.findByText("Valid Parentheses"));

    const tagsInput = await screen.findByLabelText("Tags");
    fireEvent.change(tagsInput, { target: { value: "stack, strings, easy" } });
    fireEvent.click(screen.getByRole("button", { name: "Save metadata" }));

    await waitFor(() => {
      expect(updateDsaProblem).toHaveBeenLastCalledWith(
        "dsa-1",
        expect.objectContaining({
          tags: ["stack", "strings", "easy"]
        })
      );
    });
  });

  /**
   * Verifies that cancelling the delete confirmation keeps a DSA problem.
   */
  it("does not delete a DSA problem when confirmation is cancelled", async () => {
    vi.stubGlobal("confirm", vi.fn(() => false));
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "DSA" }));
    fireEvent.click(await screen.findByText("Valid Parentheses"));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Are you sure you want to delete"));
    expect(deleteDsaProblem).not.toHaveBeenCalled();
  });

  /**
   * Verifies that the default review schedule setting prefills new practice attempts.
   */
  it("uses the selected default review schedule for new attempts", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.change(await screen.findByLabelText("Default next review"), { target: { value: "two-weeks" } });

    await waitFor(() => expect(localStorage.getItem("repetitio-review-schedule")).toBe("two-weeks"));

    fireEvent.click(screen.getByRole("button", { name: "DSA" }));
    fireEvent.click(await screen.findByText("Valid Parentheses"));

    expect(screen.getByLabelText("Next review")).toHaveValue(createDefaultNextReviewDate("two-weeks"));
  });

  /**
   * Verifies that DSA repeat attempts start fresh while history keeps prior reflection.
   */
  it("opens DSA detail with a fresh attempt and full prior attempt history", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "DSA" }));
    fireEvent.click(await screen.findByText("Valid Parentheses"));

    expect(await screen.findByRole("heading", { name: "Attempt problem" })).toBeInTheDocument();
    expect(screen.getByLabelText("Approach")).toHaveValue("");
    expect(screen.getByLabelText("Notes")).toHaveValue("");
    expect(screen.queryByText("Reveal saved approach and notes")).not.toBeInTheDocument();
    expect(screen.getByText("Saved problem notes")).toBeInTheDocument();
    expect(screen.getByText("Use stack pop checks for every closer.")).toBeInTheDocument();
    expect(screen.getByText("Missed the odd length shortcut.")).toBeInTheDocument();
    expect(screen.getByText("public bool IsValid(string s) => true;")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Approach"), { target: { value: "Scan and push open brackets." } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Fresh repeat notes." } });
    const codeView = EditorView.findFromDOM(screen.getByRole("textbox", { name: "Source code" }))!;
    act(() => codeView.dispatch({ changes: { from: 0, to: codeView.state.doc.length, insert: "public bool IsValid(string s) => false;" } }));
    fireEvent.click(screen.getByRole("button", { name: "Save attempt" }));

    await waitFor(() => {
      expect(createPracticeSession).toHaveBeenCalledWith(
        expect.objectContaining({
          learningItemId: "dsa-1",
          approach: "Scan and push open brackets.",
          notes: "Fresh repeat notes.",
          sourceCode: "public bool IsValid(string s) => false;"
        })
      );
    });
  });

  /**
   * Verifies that the Flashcards page exposes cards and saved learning sessions.
   */
  it("renders flashcards and starts a learning session", async () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);
    vi.mocked(getFlashcardDeck).mockResolvedValueOnce({
      ...flashcardDecks[0],
      cards: flashcards.slice(0, 2)
    });

    try {
      render(<App />);

      fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));

      expect(await screen.findByRole("heading", { name: "Cards" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("tab", { name: "Flashcards" }));
      expect(screen.getByRole("button", { name: /CAP theorem/i })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("tab", { name: "Learning sessions" }));
      expect(screen.getByText("Interview flashcards")).toBeInTheDocument();

      expect(screen.getByRole("checkbox", { name: "Shuffle" })).toBeChecked();
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));

      expect(screen.getByText(/low-high search interval/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Knew it" }));
      fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
      expect(screen.getByText(/consistency, availability, and partition tolerance/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Knew it" }));

      expect(completeFlashcardSession).toHaveBeenCalledWith({
        deckId: "deck-1",
        reviews: [
          {
            flashcardId: "flashcard-2",
            knewAnswer: true,
            confidence: 4
          },
          {
            flashcardId: "flashcard-1",
            knewAnswer: true,
            confidence: 4
          }
        ]
      });
    } finally {
      randomSpy.mockRestore();
    }
  });

  it("jumps between questions and resumes in the saved order after remounting", async () => {
    const deck = { ...flashcardDecks[0], cards: flashcards.slice(0, 3) };
    vi.mocked(getFlashcardDeck).mockResolvedValue(deck);
    function openFlashcards() {
      fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    }
    const first = render(<App />);
    openFlashcards();
    fireEvent.click(await screen.findByLabelText("Actions for Interview flashcards"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Shuffle" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(await screen.findByRole("button", { name: /Questions · 1\/3/ }));
    fireEvent.click(screen.getByRole("button", { name: `3. ${deck.cards[2].title}` }));
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    fireEvent.click(screen.getByRole("button", { name: "Knew it" }));
    expect(screen.getByText("1 known")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Questions · 1\/3/ }));
    fireEvent.click(screen.getByRole("button", { name: `2. ${deck.cards[1].title}` }));
    first.unmount();

    render(<App />);
    openFlashcards();
    fireEvent.click(await screen.findByRole("button", { name: "Continue session" }));
    expect(await screen.findByText(/Card 2\/3/)).toBeInTheDocument();
    expect(screen.getByText("1 known")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    fireEvent.click(screen.getByRole("button", { name: "Knew it" }));
    expect(screen.getByText(/Card 1\/3/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    fireEvent.click(screen.getByRole("button", { name: "Knew it" }));
    await screen.findByRole("heading", { name: "Cards" });
    expect(screen.queryByRole("button", { name: "Continue session" })).not.toBeInTheDocument();
    expect(completeFlashcardSession).toHaveBeenLastCalledWith({
      deckId: deck.id,
      reviews: [deck.cards[2], deck.cards[1], deck.cards[0]].map(card => ({
        flashcardId: card.id, knewAnswer: true, confidence: 4
      }))
    });
  });

  it("shares library search and loads the pinned and due queues independently", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    fireEvent.click(await screen.findByLabelText("Actions for Interview flashcards"));
    fireEvent.click(screen.getByRole("button", { name: "Pin session" }));
    fireEvent.click(screen.getByRole("button", { name: "Study" }));
    await waitFor(() => expect(getFlashcardDecks).toHaveBeenLastCalledWith(expect.objectContaining({ due: true })));
    fireEvent.click(screen.getByRole("button", { name: "Pinned sessions" }));
    await waitFor(() => expect(getFlashcardDecks).toHaveBeenLastCalledWith(expect.objectContaining({ pinnedIds: ["deck-1"] })));
    fireEvent.click(screen.getByRole("button", { name: "Library" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search sessions and flashcards" }), {
      target: { value: "partition" }
    });
    await waitFor(() => {
      expect(getFlashcardDecks).toHaveBeenLastCalledWith(expect.objectContaining({ search: "partition" }));
      expect(getFlashcards).toHaveBeenLastCalledWith(expect.objectContaining({ search: "partition" }));
    });
    expect(await screen.findByRole("tab", { name: "Flashcards (1)" })).toBeInTheDocument();
  });

  it("edits a card in place and preserves the earlier study result", async () => {
    vi.mocked(getFlashcardDeck).mockResolvedValueOnce({ ...flashcardDecks[0], cards: flashcards.slice(0, 2) });
    vi.mocked(updateFlashcard).mockResolvedValueOnce({ ...flashcards[1], explanation: "Revised explanation" });
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Shuffle" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
    fireEvent.click(screen.getByRole("button", { name: "Knew it" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit flashcard" }));
    fireEvent.change(screen.getByLabelText("Explanation"), { target: { value: "Revised explanation" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(await screen.findByText(/Card 2\/2/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    expect(screen.getByText("Revised explanation")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Knew it" }));
    expect(completeFlashcardSession).toHaveBeenCalledWith({
      deckId: "deck-1",
      reviews: [
        { flashcardId: "flashcard-1", knewAnswer: true, confidence: 4 },
        { flashcardId: "flashcard-2", knewAnswer: true, confidence: 4 }
      ]
    });
  });

  it("retries saving the run without deleting the last card a second time", async () => {
    vi.mocked(getFlashcardDeck).mockResolvedValueOnce({ ...flashcardDecks[0], cards: flashcards.slice(0, 2) });
    vi.mocked(completeFlashcardSession).mockRejectedValueOnce(new Error("Cannot save right now"));
    const confirmation = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
      render(<App />);
      fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
      fireEvent.click(await screen.findByRole("checkbox", { name: "Shuffle" }));
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
      fireEvent.click(screen.getByRole("button", { name: "Knew it" }));
      fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
      expect(deleteFlashcard).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Cannot save right now");
      expect(screen.queryByRole("button", { name: "Delete permanently" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Finish session" }));
      await screen.findByRole("heading", { name: "Cards" });
      expect(deleteFlashcard).toHaveBeenCalledExactlyOnceWith("flashcard-2");
      expect(completeFlashcardSession).toHaveBeenLastCalledWith({
        deckId: "deck-1",
        reviews: [{ flashcardId: "flashcard-1", knewAnswer: true, confidence: 4 }]
      });
    } finally {
      confirmation.mockRestore();
    }
  });

  /**
   * Verifies that saved Flashcard learning sessions can run in their saved order.
   */
  it("starts a learning session without shuffling", async () => {
    vi.mocked(getFlashcardDeck).mockResolvedValueOnce({
      ...flashcardDecks[0],
      cards: flashcards.slice(0, 2)
    });

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));

    expect(await screen.findByText("Interview flashcards")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Shuffle" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));

    expect(screen.getByText(/consistency, availability, and partition tolerance/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Knew it" }));
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    expect(screen.getByText(/low-high search interval/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Knew it" }));

    expect(completeFlashcardSession).toHaveBeenCalledWith({
      deckId: "deck-1",
      reviews: [
        {
          flashcardId: "flashcard-1",
          knewAnswer: true,
          confidence: 4
        },
        {
          flashcardId: "flashcard-2",
          knewAnswer: true,
          confidence: 4
        }
      ]
    });
  });

  /**
   * Verifies that missed flashcards run as a temporary review of the source learning session.
   */
  it("starts a missed-card review without creating a new learning session", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));

    expect(await screen.findByText("Interview flashcards")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Review missed" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));

    expect(createMissedFlashcardDeckSession).toHaveBeenCalledWith("deck-1");
    expect(screen.getByText(/consistency, availability, and partition tolerance/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Knew it" }));

    expect(completeFlashcardSession).toHaveBeenCalledWith({
      deckId: "deck-1",
      reviews: [
        {
          flashcardId: "flashcard-1",
          knewAnswer: true,
          confidence: 4
        }
      ]
    });
  });

  /**
   * Verifies that the Notes page supports notebook pages.
   */
  it("renders and creates notebook pages", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Notes" }));

    expect(await screen.findByRole("heading", { name: "Notebook" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "DSA Notes" })).toBeInTheDocument();
    expect(screen.getByDisplayValue(/Remember invariants/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "New page" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Two pointers" } });
    fireEvent.change(screen.getByLabelText("Page"), { target: { value: "Fast and slow pointer reminders." } });
    fireEvent.click(screen.getByRole("button", { name: "Save page" }));

    expect(createNotePage).toHaveBeenCalledWith({
      area: "Dsa",
      title: "Two pointers",
      contentMarkdown: "Fast and slow pointer reminders."
    });
  });

  /**
   * Verifies that a long note can be split into smaller note pages.
   */
  it("splits a long note into multiple pages", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Notes" }));

    const longNote = `## Part one\n\n${"A".repeat(13000)}\n\n## Part two\n\n${"B".repeat(1000)}`;
    fireEvent.change(await screen.findByLabelText("Page"), { target: { value: longNote } });
    fireEvent.click(screen.getByRole("button", { name: "Split page" }));

    await waitFor(() => expect(createNotePage).toHaveBeenCalled());
    expect(updateNotePage).toHaveBeenCalledWith(
      "note-dsa",
      expect.objectContaining({
        contentMarkdown: expect.stringContaining("Part one")
      })
    );
  });

  /**
   * Verifies that the global Notes companion can be opened from any page.
   */
  it("opens the global notes companion", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Open notes companion" }));

    expect(await screen.findByRole("complementary", { name: "Global notes" })).toBeInTheDocument();
    expect(screen.getByDisplayValue(/Remember invariants/i)).toBeInTheDocument();
  });

  /**
   * Verifies that the Flashcards page can create a new card and saved learning session.
   */
  it("creates flashcards and saved learning sessions", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add flashcard" }));

    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Redis eviction" } });
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "What is LRU?" } });
    fireEvent.change(screen.getByLabelText("Explanation"), { target: { value: "Least recently used eviction." } });
    fireEvent.click(screen.getByRole("button", { name: "Save flashcard" }));

    expect(createFlashcard).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Redis eviction",
        question: "What is LRU?",
        explanation: "Least recently used eviction."
      })
    );

    fireEvent.click(await screen.findByRole("button", { name: "Create learning session" }));
    fireEvent.change(screen.getByLabelText("Session name"), { target: { value: "System Design deck" } });
    fireEvent.click(await screen.findByRole("checkbox", { name: /CAP theorem/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save learning session" }));

    expect(createFlashcardDeck).toHaveBeenCalledWith({
      name: "System Design deck",
      description: "",
      defaultSessionSize: 25,
      flashcardIds: ["flashcard-1"]
    });
  });

  it("links a learning session to a Wiki root while saving the deck", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const summary = await screen.findByText("Linked Wiki topic");
    const details = summary.closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    await screen.findByRole("option", { name: "Algorithm" });
    fireEvent.change(screen.getByRole("combobox", { name: "Wiki topic" }), { target: { value: "wiki-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save learning session" }));
    expect(updateFlashcardDeck).toHaveBeenCalledWith(
      "deck-1", expect.objectContaining({ wikiPageId: "wiki-1" })
    );
  });

  it("opens a linked learning session from the Wiki article", async () => {
    const listDecks = vi.mocked(getFlashcardDecks).getMockImplementation()!;
    vi.mocked(getFlashcardDecks).mockImplementation(filters =>
      filters?.wikiPageId === "wiki-1" ? Promise.resolve({
        items: [{ ...flashcardDeckSummaries[0], wikiLink: { id: "wiki-1", title: "Algorithm" } }],
        page: 1, pageSize: 5, tags: [], totalCount: 1
      }) : listDecks(filters));
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Wiki" }));
    fireEvent.click(await screen.findByRole("button", { name: "Study Interview flashcards" }));
    await screen.findByRole("button", { name: "Show answer" });
    expect(getFlashcardDeck).toHaveBeenCalledWith("deck-1");
  });

  it("adds a new card and JSON cards directly to a saved learning session", async () => {
    vi.mocked(getFlashcardDeck).mockResolvedValueOnce({ ...flashcardDecks[0], cards: flashcards.slice(0, 2) });
    vi.mocked(createFlashcard).mockClear();
    vi.mocked(importFlashcardsBatch).mockClear();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(await screen.findByRole("button", { name: "New card" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "New session card" } });
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "What is new?" } });
    fireEvent.change(screen.getByLabelText("Explanation"), { target: { value: "A new answer" } });
    fireEvent.click(screen.getByRole("button", { name: "Add card to session draft" }));
    expect(await screen.findByRole("button", { name: "Selected (3)" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Import JSON" }));
    const cards = [
      { title: "Imported session card", question: "Imported question", explanation: "Imported answer" },
      { title: "Discard this card", question: "Unused question", explanation: "Unused answer" }
    ];
    fireEvent.change(screen.getByLabelText("Or paste JSON"), { target: { value: JSON.stringify({ flashcards: cards }) } });
    fireEvent.click(screen.getByRole("button", { name: "Review pasted JSON" }));
    fireEvent.click(screen.getByRole("button", { name: "Add to session draft" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove Discard this card from selection" }));
    fireEvent.click(screen.getByRole("button", { name: "Save learning session" }));

    expect(updateFlashcardDeck).toHaveBeenCalledWith("deck-1", expect.objectContaining({
      flashcardIds: ["flashcard-1", "flashcard-2"],
      newFlashcards: [
        expect.objectContaining({ title: "New session card" }),
        expect.objectContaining({ title: "Imported session card" })
      ]
    }));
    expect(createFlashcard).not.toHaveBeenCalled();
    expect(importFlashcardsBatch).not.toHaveBeenCalled();
  });

  /**
   * Verifies that Flashcards can import a batch JSON file.
   */
  it("imports flashcards from a JSON file", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    fireEvent.click(await screen.findByRole("button", { name: "JSON structure" }));

    expect(screen.getByRole("heading", { name: "JSON structure" })).toBeInTheDocument();
    expect(screen.getByText(/"flashcards"/i)).toBeInTheDocument();

    const file = new File(
      [
        JSON.stringify({
          flashcards: [
            {
              title: "TCP handshake",
              question: "What are the TCP handshake steps?",
              explanation: "SYN, SYN-ACK, ACK.",
              source: "Networking",
              difficulty: "Medium",
              tags: ["networking", "tcp"]
            },
            {
              title: "Throwaway card",
              question: "Should this be imported?",
              explanation: "No.",
              difficulty: "Easy",
              tags: ["scratch"]
            }
          ]
        })
      ],
      "flashcards.json",
      { type: "application/json" }
    );

    fireEvent.change(screen.getByLabelText("Batch import"), { target: { files: [file] } });

    expect(await screen.findByText(/Loaded 2 flashcards/i)).toBeInTheDocument();

    fireEvent.change(screen.getByDisplayValue("TCP handshake"), {
      target: { value: "TCP three-way handshake" }
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    fireEvent.click(screen.getByRole("button", { name: "Import reviewed flashcards" }));

    expect(await screen.findByText(/Imported 1 flashcard/i)).toBeInTheDocument();
    expect(importFlashcardsBatch).toHaveBeenCalledWith({
      flashcards: [
        {
          title: "TCP three-way handshake",
          question: "What are the TCP handshake steps?",
          explanation: "SYN, SYN-ACK, ACK.",
          source: "Networking",
          description: "",
          difficulty: "Medium",
          tags: ["networking", "tcp"]
        }
      ],
      createLearningSessions: false,
      learningSessionName: "Imported flashcards",
      learningSessionSize: 50
    });
  });

  /**
   * Verifies that Flashcard batch imports can create split learning sessions.
   */
  it("creates split learning sessions from imported flashcards", async () => {
    vi.mocked(importFlashcardsBatch).mockResolvedValueOnce({
      requestedCount: 2,
      importedCount: 2,
      flashcardIds: ["flashcard-imported-1", "flashcard-imported-2"],
      createdLearningSessions: [
        {
          id: "deck-import-1",
          name: "Imported interview-cards 1",
          description: "Created from batch import on 2026-09-03.",
          cardCount: 1,
          defaultSessionSize: 1,
          totalRuns: 0,
          totalReviews: 0,
          knownReviews: 0,
          lastPracticedAt: null,
          nextReviewAt: null,
          createdAt: "2026-09-03T12:00:00Z",
          updatedAt: "2026-09-03T12:00:00Z",
          tags: ["networking"]
        },
        {
          id: "deck-import-2",
          name: "Imported interview-cards 2",
          description: "Created from batch import on 2026-09-03.",
          cardCount: 1,
          defaultSessionSize: 1,
          totalRuns: 0,
          totalReviews: 0,
          knownReviews: 0,
          lastPracticedAt: null,
          nextReviewAt: null,
          createdAt: "2026-09-03T12:00:00Z",
          updatedAt: "2026-09-03T12:00:00Z",
          tags: ["networking"]
        }
      ]
    });

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));

    const file = new File(
      [
        JSON.stringify([
          {
            title: "DNS",
            question: "What does DNS resolve?",
            explanation: "Names to addresses.",
            difficulty: "Easy"
          },
          {
            title: "TLS",
            question: "What does TLS protect?",
            explanation: "Transport confidentiality and integrity.",
            difficulty: "Medium"
          }
        ])
      ],
      "interview-cards.json",
      { type: "application/json" }
    );

    fireEvent.change(screen.getByLabelText("Batch import"), { target: { files: [file] } });

    fireEvent.click(await screen.findByRole("checkbox", { name: "Create learning session from this import" }));
    fireEvent.change(screen.getByLabelText("Cards per session"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Import reviewed flashcards" }));

    expect(await screen.findByText(/Created 2 learning sessions/i)).toBeInTheDocument();
    expect(importFlashcardsBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        createLearningSessions: true,
        learningSessionName: "Imported interview-cards",
        learningSessionSize: 1
      })
    );
  });

  /**
   * Verifies that the Flashcards dashboard paginates card records.
   */
  it("paginates flashcards", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    fireEvent.click(await screen.findByRole("tab", { name: "Flashcards" }));

    expect(await screen.findByText("Showing 1-10 of 13")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Generated Flashcard 9/i })).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("navigation", { name: "Flashcards pagination" }).querySelector("button:not([disabled]):last-child") as HTMLButtonElement
    );

    expect(await screen.findByRole("button", { name: /Generated Flashcard 9/i })).toBeInTheDocument();
  });

  /**
   * Verifies that saved Flashcard learning sessions can be edited and deleted.
   */
  it("edits and deletes saved flashcard learning sessions", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("heading", { name: "Edit learning session" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Session name"), { target: { value: "Core interview cards" } });
    fireEvent.click(screen.getByRole("button", { name: "Save learning session" }));

    expect(updateFlashcardDeck).toHaveBeenCalledWith(
      "deck-1",
      expect.objectContaining({
        name: "Core interview cards",
        defaultSessionSize: 25,
        flashcardIds: expect.arrayContaining(["flashcard-1", "flashcard-2"])
      })
    );

    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("heading", { name: "Edit learning session" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(deleteFlashcardDeck).toHaveBeenCalledWith("deck-1", false);
  });

  /**
   * Verifies that deleting a saved learning session can also delete its flashcards.
   */
  it("deletes a saved flashcard learning session with its cards when selected", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("heading", { name: "Edit learning session" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Also delete the flashcards in this session" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(deleteFlashcardDeck).toHaveBeenCalledWith("deck-1", true);
  });

  /**
   * Verifies that the DSA add flow opens a dedicated page.
   */
  it("opens the DSA add problem page", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "DSA" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add problem" }));

    expect(await screen.findByRole("heading", { name: "Add problem" })).toBeInTheDocument();
    expect(screen.getByLabelText("Problem statement")).toBeInTheDocument();
  });

  /**
   * Verifies that DSA problems can be imported from batch JSON.
   */
  it("confirms remote Wiki images and stores local image references in the batch", async () => {
    vi.mocked(importWikiPages).mockClear();
    vi.mocked(importWikiImageUrl).mockClear();
    const sourceUrl = "https://media.geeksforgeeks.org/strings.webp";
    const json = JSON.stringify({ pages: [{
      title: "Strings",
      children: [{ title: "Memory", sections: [{ heading: "Strings on the heap", blocks: [
        { type: "image", sourceUrl, alt: "String in memory", caption: "GeeksforGeeks" },
        { type: "image", sourceUrl, alt: "Same file" }
      ] }] }]
    }] });
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Wiki" }));
    fireEvent.click(await screen.findByRole("button", { name: "Batch import" }));
    fireEvent.change(screen.getByLabelText(/JSON tree/), { target: { value: json } });
    fireEvent.click(screen.getByRole("button", { name: "Import tree" }));
    expect(await screen.findByText(/Download 1 image from media.geeksforgeeks.org/)).toBeInTheDocument();
    expect(importWikiImageUrl).not.toHaveBeenCalled();
    expect(importWikiPages).not.toHaveBeenCalled();

    vi.mocked(importWikiImageUrl).mockRejectedValueOnce(new Error("Host refused download"));
    fireEvent.click(screen.getByRole("button", { name: "Download images and import" }));
    expect(await screen.findByText(/Could not import image/)).toBeInTheDocument();
    expect(screen.getByLabelText(/JSON tree/)).toHaveValue(json);
    expect(importWikiPages).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Download images and import" }));
    await waitFor(() => expect(importWikiPages).toHaveBeenCalledTimes(1));
    expect(importWikiImageUrl).toHaveBeenCalledTimes(2);
    expect(importWikiImageUrl).toHaveBeenLastCalledWith(sourceUrl, true);
    const markdown = vi.mocked(importWikiPages).mock.calls[0][0].pages[0].children?.[0].contentMarkdown;
    expect(markdown).toContain(`![String in memory](wiki-image:${wikiImage.id})\n\nGeeksforGeeks`);
    expect(markdown).toContain(":::image-figure");
    expect(markdown).toContain(`![Same file](wiki-image:${wikiImage.id})`);
  });

  it("shows the ZIP template and uploads a packaged image before saving wiki pages", async () => {
    vi.mocked(importWikiPages).mockClear();
    vi.mocked(uploadWikiImage).mockClear();
    const path = "images/chapter-01.png";
    const json = JSON.stringify({ pages: [{ title: "Probability", blocks: [{ type: "image", assetPath: path, alt: "Probability tree" }] }] });
    const asset = new File(["image bytes"], "chapter-01.png", { type: "image/png" });
    const zip = await import("./wikiZipImport");
    const readAsset = vi.fn().mockResolvedValue(asset);
    const read = vi.spyOn(zip, "readWikiZip").mockResolvedValueOnce({ json, assets: new Map([[path, readAsset]]) });
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Wiki" }));
    fireEvent.click(await screen.findByRole("button", { name: "Batch import" }));
    fireEvent.click(screen.getByRole("button", { name: "JSON / ZIP structure" }));
    expect(screen.getByText("ZIP structure", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText(/book\.zip/)).toHaveTextContent("wiki.json");
    fireEvent.change(screen.getByLabelText("Choose JSON or ZIP"), { target: { files: [new File([], "book.zip")] } });
    expect(await screen.findByText(/Loaded file: book.zip/)).toBeInTheDocument();
    expect(readAsset).not.toHaveBeenCalled();
    expect(uploadWikiImage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Import tree" }));
    await waitFor(() => expect(importWikiPages).toHaveBeenCalledTimes(1));
    expect(uploadWikiImage).toHaveBeenCalledExactlyOnceWith(asset);
    expect(vi.mocked(importWikiPages).mock.calls[0][0].pages[0].contentMarkdown).toContain(`wiki-image:${wikiImage.id}`);
    read.mockRestore();
  });

  it("imports DSA problems from batch JSON", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "DSA" }));
    fireEvent.click(await screen.findByRole("button", { name: "Batch import" }));

    expect(await screen.findByRole("heading", { name: "Import problems" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "JSON structure" }));
    expect(screen.getAllByText(/expectedTimeComplexity/i).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("JSON problems"), {
      target: {
        value: JSON.stringify({
          problems: [
            {
              title: "Two Sum",
              difficulty: "Easy",
              tags: "arrays, hash-map",
              problemStatement: "Find two numbers adding to target.",
              expectedTimeComplexity: "O(n)",
              expectedSpaceComplexity: "O(n)"
            },
            {
              title: "Maximum Subarray",
              difficulty: "Medium",
              tags: ["arrays", "kadane"]
            }
          ]
        })
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "Import problems" }));

    await waitFor(() => {
      expect(importDsaProblems).toHaveBeenCalledWith({
        problems: [
          expect.objectContaining({
            title: "Two Sum",
            difficulty: "Easy",
            tags: ["arrays", "hash-map"],
            problemStatement: "Find two numbers adding to target.",
            expectedTimeComplexity: "O(n)",
            expectedSpaceComplexity: "O(n)"
          }),
          expect.objectContaining({
            title: "Maximum Subarray",
            difficulty: "Medium",
            tags: ["arrays", "kadane"]
          })
        ]
      });
    });
    expect(await screen.findByText("Imported 2 DSA problems.")).toBeInTheDocument();
  });

  /**
   * Verifies that built-in Basics exercises use the tracker-style dashboard and detail page.
   */
  it("renders built-in Basics as a dashboard with a detail page", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Basics" }));

    expect(await screen.findByRole("heading", { name: "Exercises" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reverse Linked List" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("Reverse Linked List"));

    expect(screen.getByText("Peek solution")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Practice exercise" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run tests" })).toBeInTheDocument();
  });

  /**
   * Verifies that Basics dashboard search, hashtag filtering, and pagination work together.
   */
  it("filters and paginates the Basics dashboard", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Basics" }));

    expect(await screen.findByRole("heading", { name: "Exercises" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Last practiced" })).toHaveValue("never-first");
    expect(screen.getByText("Showing 1-10 of 13")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generated Basic 10" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    expect(screen.getByRole("button", { name: "Generated Basic 10" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "Generated Basic 12" } });

    expect(screen.getByRole("button", { name: "Generated Basic 12" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reverse Linked List" })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "#linked-list" }));

    expect(screen.getByRole("button", { name: "Reverse Linked List" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generated Basic 1" })).not.toBeInTheDocument();
  });

  /**
   * Verifies that Basics dashboard can surface never-practiced exercises first or newest practice first.
   */
  it("sorts the Basics dashboard by last practiced", async () => {
    vi.mocked(getBasicExercises).mockResolvedValueOnce([
      createBasicExercise({
        slug: "old-basic",
        learningItemId: "old-basic",
        title: "Old Basic",
        lastPracticedAt: "2026-08-01T12:00:00Z"
      }),
      createBasicExercise({
        slug: "recent-basic",
        learningItemId: "recent-basic",
        title: "Recent Basic",
        lastPracticedAt: "2026-09-01T12:00:00Z"
      }),
      createBasicExercise({
        slug: "never-basic",
        learningItemId: "never-basic",
        title: "Never Basic",
        lastPracticedAt: null
      })
    ]);

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Basics" }));

    expect(await screen.findByRole("button", { name: "Never Basic" })).toBeInTheDocument();
    let rows = Array.from(document.querySelectorAll(".basics-title-table .record-row")).map(
      (row) => row.textContent ?? ""
    );
    expect(rows[0]).toContain("Never Basic");

    fireEvent.change(screen.getByRole("combobox", { name: "Last practiced" }), { target: { value: "newest" } });

    rows = Array.from(document.querySelectorAll(".basics-title-table .record-row")).map((row) => row.textContent ?? "");
    expect(rows[0]).toContain("Recent Basic");
  });

  /**
   * Verifies that Basics prompt tabs switch between examples and constraints.
   */
  it("switches Basics prompt tabs", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Basics" }));
    fireEvent.click(await screen.findByText("Reverse Linked List"));
    fireEvent.click(screen.getByRole("tab", { name: "Examples" }));

    expect(screen.getByText(/Example panel content/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Constraints" }));

    expect(screen.getByText(/Constraint panel content/i)).toBeInTheDocument();
  });

  /**
   * Verifies that Basics can execute automated tests from the detail page.
   */
  it("runs Basics automated tests from the code editor", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Basics" }));
    fireEvent.click(await screen.findByText("Reverse Linked List"));
    fireEvent.click(screen.getByRole("button", { name: "Run tests" }));

    expect(await screen.findByText("All tests passed")).toBeInTheDocument();
    expect(screen.getByText("two nodes")).toBeInTheDocument();
  });

  it("records Basics completions explicitly without an outcome form or a six-completion cap", async () => {
    vi.mocked(createPracticeSession).mockClear();
    vi.mocked(getBasicExercises).mockResolvedValue([createBasicExercise({ successfulAttempts: 8, totalAttempts: 10 })]);
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Basics" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reverse Linked List" }));
    expect(screen.getByText("Times completed").nextElementSibling).toHaveTextContent("8");
    for (const label of ["Outcome", "Confidence", "Duration minutes", "Next review", "Notes", "What helped", "What was difficult", "Improve next"])
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Attempt scorecard" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run tests" }));
    await screen.findByText("All tests passed");
    expect(createPracticeSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Mark completed" }));
    await waitFor(() => expect(createPracticeSession).toHaveBeenCalledWith({
      learningItemId: "basic-1", outcome: "Completed", nextReviewAt: expect.any(String), sourceCode: basics[0].starterCode
    }));
    expect(EditorView.findFromDOM(screen.getByRole("textbox", { name: "Code" }))!.state.doc.toString()).toBe(basics[0].starterCode);
  });

  it("filters Basics by inactivity while retaining never-practised exercises", async () => {
    vi.mocked(getBasicExercises).mockResolvedValue([
      createBasicExercise({ title: "Never", slug: "never", learningItemId: "never" }),
      createBasicExercise({ title: "Old", slug: "old", learningItemId: "old", lastPracticedAt: new Date(Date.now() - 40 * 86400000).toISOString() }),
      createBasicExercise({ title: "Recent", slug: "recent", learningItemId: "recent", lastPracticedAt: new Date().toISOString() })
    ]);
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Basics" }));
    await screen.findByRole("button", { name: "Recent" });
    fireEvent.change(screen.getByRole("combobox", { name: "Practice activity" }), { target: { value: "30" } });
    expect(screen.getByRole("button", { name: "Old" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Never" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Recent" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Practice activity" }), { target: { value: "never" } });
    expect(screen.queryByRole("button", { name: "Old" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Never" })).toBeInTheDocument();
  });

  /**
   * Verifies that the Basics code editor handles Tab as indentation.
   */
  it("inserts indentation when Tab is pressed in the Basics code editor", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Basics" }));
    fireEvent.click(await screen.findByText("Reverse Linked List"));

    const editor = screen.getByRole("textbox", { name: "Code" });
    const view = EditorView.findFromDOM(editor)!;
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "public static class Solution\n{\n}" },
      selection: { anchor: "public static class Solution\n{\n".length } }));
    fireEvent.keyDown(editor, { key: "Tab" });

    expect(view.state.doc.toString()).toContain("{\n    }");
  });
});
