import type {
  BackupStatus,
  BackupValidation,
  BasicExercise,
  CompleteFlashcardSessionRequest,
  CompleteFlashcardSessionResponse,
  CreateDsaProblemRequest,
  CreateDsaSolutionRequest,
  CreateFlashcardRequest,
  CreateLearningItemRequest,
  CreatePracticeSessionRequest,
  CreateSystemDesignProblemRequest,
  Dashboard,
  DsaProblem,
  DsaProblemTemplate,
  DsaSolution,
  ExecuteBasicExerciseRequest,
  ExecuteBasicExerciseResponse,
  Flashcard,
  FlashcardDeck,
  HealthStatus,
  ImportDsaProblemsRequest,
  ImportDsaProblemsResponse,
  ImportFlashcardBatchRequest,
  ImportFlashcardBatchResponse,
  LearningDifficulty,
  LearningItem,
  LearningItemStatus,
  PracticeSession,
  SaveFlashcardDeckRequest,
  SystemDesignProblem,
  SystemDesignProblemTemplate,
  ImportBackupResult,
  ImportWikiPagesRequest,
  ImportWikiPagesResponse,
  CreateNotePageRequest,
  PagedFlashcardDeckResponse,
  PagedFlashcardResponse,
  PagedWikiPageResponse,
  NoteArea,
  NotePage,
  UpdateDsaProblemRequest,
  UpdateFlashcardRequest,
  UpdateNotePageRequest,
  UpdateSystemDesignProblemRequest,
  CreateWikiPageRequest,
  UpdateWikiPageRequest,
  UpdateWikiPracticeRequest,
  WikiImage,
  WikiPage,
  WikiTreeNode
} from "./types";
import type { WikiStudyOverview, WikiStudyAnswerRequest, WikiJsonDocument, WikiJsonUpdateRequest } from "./types";
import { fetchRead } from "./readRequest";

/**
 * Base URL used for backend API requests.
 */
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:5182";

/**
 * Sends a JSON request to the backend API.
 *
 * @param path - API path beginning with a slash.
 * @param init - Optional request initialization.
 * @returns Parsed JSON response.
 */
async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const send = !init?.method || init.method.toUpperCase() === "GET" ? fetchRead : fetch;
  const response = await send(`${apiBaseUrl}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...init?.headers
    },
    ...init
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export function getWikiStudy(): Promise<WikiStudyOverview> {
  return requestJson("/api/wiki/study");
}

export async function playgroundRequest<T>(payload: object, keepalive = false): Promise<T> {
  const response = await fetch(`${apiBaseUrl}/api/playground/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    keepalive
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? "The C# playground is unavailable.");
  return result as T;
}

export function getPlaygroundStatus(): Promise<{ available: boolean }> {
  return requestJson("/api/playground/status");
}

export function getBasicsDebugProgram(slug: string, sourceCode: string): Promise<{ source: string; lineOffset: number }> {
  return requestJson(`/api/basics/${encodeURIComponent(slug)}/debug-program`, {
    method: "POST", body: JSON.stringify({ sourceCode })
  });
}

export function getWikiJson(id: string, includeChildren: boolean): Promise<WikiJsonDocument> {
  return requestJson(`/api/wiki/${id}/json?includeChildren=${includeChildren}`);
}

export function updateWikiJson(id: string, request: WikiJsonUpdateRequest): Promise<{ updatedCount: number }> {
  return requestJson(`/api/wiki/${id}/json`, { method: "PUT", body: JSON.stringify(request) });
}

export function saveWikiStudy(id: string, answers: WikiStudyAnswerRequest[]): Promise<WikiStudyOverview> {
  return requestJson("/api/wiki/study", { method: "POST", body: JSON.stringify({ id, answers }) });
}

export function saveWikiStudySettings(intervalDays: number) {
  return requestJson("/api/wiki/study/settings", { method: "PUT", body: JSON.stringify({ intervalDays }) });
}

export async function saveWikiReviewPreference(id: string, enabled: boolean, includeDescendants: boolean, intervalDays: number | null) {
  const response = await fetch(`${apiBaseUrl}/api/wiki/${id}/review-preference`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled, includeDescendants, intervalDays })
  });
  if (!response.ok) throw new Error(await response.text());
}

export function importWikiImageUrl(url: string, httpsOnly?: boolean): Promise<WikiImage> {
  return requestJson("/api/wiki/images/remote", { method: "POST", body: JSON.stringify({ url, httpsOnly }) });
}

/**
 * Loads the dashboard overview.
 *
 * @returns Dashboard metrics and recent practice data.
 */
export function getDashboard(): Promise<Dashboard> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return requestJson<Dashboard>(`/api/dashboard?timeZone=${encodeURIComponent(timeZone)}`);
}

/**
 * Loads all learning items.
 *
 * @returns Learning items sorted by review status and title.
 */
export function getLearningItems(): Promise<LearningItem[]> {
  return requestJson<LearningItem[]>("/api/items");
}

/**
 * Loads the built-in Basics exercise catalog.
 *
 * @returns Built-in Basics exercises.
 */
export function getBasicExercises(): Promise<BasicExercise[]> {
  return requestJson<BasicExercise[]>("/api/basics");
}

/**
 * Checks whether the API can reach the database.
 *
 * @returns Current API and database health status.
 */
export async function getHealthStatus(): Promise<HealthStatus> {
  const response = await fetch(`${apiBaseUrl}/api/health`);

  if (!response.ok && response.status !== 503) {
    const message = await response.text();
    throw new Error(message || `Request failed with ${response.status}`);
  }

  return response.json() as Promise<HealthStatus>;
}

/**
 * Compiles and runs automated tests for a built-in Basics exercise.
 *
 * @param slug - Basics exercise slug.
 * @param request - Code execution payload.
 * @returns Compilation and automated test results.
 */
export function executeBasicExercise(
  slug: string,
  request: ExecuteBasicExerciseRequest
): Promise<ExecuteBasicExerciseResponse> {
  return requestJson<ExecuteBasicExerciseResponse>(`/api/basics/${slug}/execute`, {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Creates a learning item.
 *
 * @param request - Learning item creation payload.
 * @returns The created learning item.
 */
export function createLearningItem(request: CreateLearningItemRequest): Promise<LearningItem> {
  return requestJson<LearningItem>("/api/items", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Records a practice session.
 *
 * @param request - Practice session creation payload.
 * @returns The created practice session.
 */
export function createPracticeSession(request: CreatePracticeSessionRequest): Promise<PracticeSession> {
  return requestJson<PracticeSession>("/api/practice", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Loads DSA problems with optional filters.
 *
 * @param filters - Optional DSA list filters.
 * @returns DSA problems sorted by review status and title.
 */
export function getDsaProblems(filters: {
  status?: LearningItemStatus | "";
  difficulty?: LearningDifficulty | "";
  search?: string;
} = {}): Promise<DsaProblem[]> {
  const query = new URLSearchParams();

  if (filters.status) {
    query.set("status", filters.status);
  }

  if (filters.difficulty) {
    query.set("difficulty", filters.difficulty);
  }

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }

  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return requestJson<DsaProblem[]>(`/api/dsa${suffix}`);
}

/**
 * Loads a single DSA problem.
 *
 * @param id - DSA problem identifier.
 * @returns The matching DSA problem.
 */
export function getDsaProblem(id: string): Promise<DsaProblem> {
  return requestJson<DsaProblem>(`/api/dsa/${id}`);
}

/**
 * Loads the default DSA reflection template.
 *
 * @returns The DSA problem template.
 */
export function getDsaProblemTemplate(): Promise<DsaProblemTemplate> {
  return requestJson<DsaProblemTemplate>("/api/dsa/template");
}

/**
 * Creates a DSA problem.
 *
 * @param request - DSA problem creation payload.
 * @returns The created DSA problem.
 */
export function createDsaProblem(request: CreateDsaProblemRequest): Promise<DsaProblem> {
  return requestJson<DsaProblem>("/api/dsa", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Imports many DSA problems from one JSON payload.
 *
 * @param request - Batch import payload.
 * @returns Batch import summary.
 */
export function importDsaProblems(request: ImportDsaProblemsRequest): Promise<ImportDsaProblemsResponse> {
  return requestJson<ImportDsaProblemsResponse>("/api/dsa/batch", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Updates a DSA problem.
 *
 * @param id - DSA problem identifier.
 * @param request - DSA problem update payload.
 * @returns The updated DSA problem.
 */
export function updateDsaProblem(id: string, request: UpdateDsaProblemRequest): Promise<DsaProblem> {
  return requestJson<DsaProblem>(`/api/dsa/${id}`, {
    method: "PUT",
    body: JSON.stringify(request)
  });
}

/**
 * Deletes a DSA problem.
 *
 * @param id - DSA problem identifier.
 * @returns A promise that resolves when deletion completes.
 */
export async function deleteDsaProblem(id: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/dsa/${id}`, {
    method: "DELETE"
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with ${response.status}`);
  }
}

/**
 * Saves a DSA solution for a problem.
 *
 * @param id - DSA problem identifier.
 * @param request - DSA solution creation payload.
 * @returns The created DSA solution.
 */
export function createDsaSolution(id: string, request: CreateDsaSolutionRequest): Promise<DsaSolution> {
  return requestJson<DsaSolution>(`/api/dsa/${id}/solutions`, {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Loads flashcards with optional filters.
 *
 * @param filters - Optional flashcard list filters.
 * @returns Flashcards sorted by review status and title.
 */
export function getFlashcards(filters: {
  archived?: boolean;
  status?: LearningItemStatus | "";
  difficulty?: LearningDifficulty | "";
  search?: string;
  tag?: string;
  sort?: "priority" | "last-practiced-oldest" | "last-practiced-newest" | "created-newest" | "title";
  page?: number;
  pageSize?: number;
} = {}): Promise<PagedFlashcardResponse> {
  const query = new URLSearchParams();
  if (filters.archived) query.set("archived", "true");

  if (filters.status) {
    query.set("status", filters.status);
  }

  if (filters.difficulty) {
    query.set("difficulty", filters.difficulty);
  }

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }

  if (filters.tag?.trim()) {
    query.set("tag", filters.tag.trim());
  }

  if (filters.sort) {
    query.set("sort", filters.sort);
  }

  if (filters.page) {
    query.set("page", String(filters.page));
  }

  if (filters.pageSize) {
    query.set("pageSize", String(filters.pageSize));
  }

  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return requestJson<PagedFlashcardResponse>(`/api/flashcards${suffix}`);
}

/**
 * Creates a flashcard.
 *
 * @param request - Flashcard creation payload.
 * @returns The created flashcard.
 */
export function createFlashcard(request: CreateFlashcardRequest): Promise<Flashcard> {
  return requestJson<Flashcard>("/api/flashcards", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Loads one flashcard.
 *
 * @param id - Flashcard identifier.
 * @returns The matching flashcard.
 */
export function getFlashcard(id: string): Promise<Flashcard> {
  return requestJson<Flashcard>(`/api/flashcards/${id}`);
}

/**
 * Imports many flashcards from one JSON payload.
 *
 * @param request - Batch import payload.
 * @returns Batch import summary.
 */
export function importFlashcardsBatch(request: ImportFlashcardBatchRequest): Promise<ImportFlashcardBatchResponse> {
  return requestJson<ImportFlashcardBatchResponse>("/api/flashcards/batch", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Updates a flashcard.
 *
 * @param id - Flashcard identifier.
 * @param request - Flashcard update payload.
 * @returns The updated flashcard.
 */
export function updateFlashcard(id: string, request: UpdateFlashcardRequest): Promise<Flashcard> {
  return requestJson<Flashcard>(`/api/flashcards/${id}`, {
    method: "PUT",
    body: JSON.stringify(request)
  });
}

/**
 * Deletes a flashcard.
 *
 * @param id - Flashcard identifier.
 * @returns A promise that resolves when deletion completes.
 */
export async function deleteFlashcard(id: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/flashcards/${id}`, {
    method: "DELETE"
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with ${response.status}`);
  }
}

/**
 * Loads saved flashcard decks with optional search and pagination.
 *
 * @param filters - Optional saved session list filters.
 * @returns Paged saved flashcard decks.
 */
export function getFlashcardDecks(filters: {
  archived?: boolean;
  due?: boolean;
  pinnedIds?: string[];
  wikiPageId?: string;
  unlinked?: boolean;
  search?: string;
  tag?: string;
  sort?: "priority" | "last-practiced-oldest" | "last-practiced-newest" | "created-newest" | "name" | "wiki";
  page?: number;
  pageSize?: number;
} = {}): Promise<PagedFlashcardDeckResponse> {
  const query = new URLSearchParams();
  if (filters.archived) query.set("archived", "true");
  if (filters.due) query.set("due", "true");
  if (filters.pinnedIds) query.set("pinnedIds", filters.pinnedIds.join(","));
  if (filters.wikiPageId) query.set("wikiPageId", filters.wikiPageId);
  if (filters.unlinked) query.set("unlinked", "true");

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }

  if (filters.tag?.trim()) {
    query.set("tag", filters.tag.trim());
  }

  if (filters.sort) {
    query.set("sort", filters.sort);
  }

  if (filters.page) {
    query.set("page", String(filters.page));
  }

  if (filters.pageSize) {
    query.set("pageSize", String(filters.pageSize));
  }

  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return requestJson<PagedFlashcardDeckResponse>(`/api/flashcards/decks${suffix}`);
}

/**
 * Loads one saved flashcard deck with selected flashcards.
 *
 * @param id - Deck identifier.
 * @returns Saved flashcard deck.
 */
export function getFlashcardDeck(id: string): Promise<FlashcardDeck> {
  return requestJson<FlashcardDeck>(`/api/flashcards/decks/${id}`);
}

/**
 * Creates a saved flashcard deck.
 *
 * @param request - Deck creation payload.
 * @returns The created flashcard deck.
 */
export function createFlashcardDeck(request: SaveFlashcardDeckRequest): Promise<FlashcardDeck> {
  return requestJson<FlashcardDeck>("/api/flashcards/decks", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Creates a saved learning session from cards previously missed in a deck.
 *
 * @param id - Source deck identifier.
 * @returns The created missed-card learning session.
 */
export function createMissedFlashcardDeckSession(id: string): Promise<FlashcardDeck> {
  return requestJson<FlashcardDeck>(`/api/flashcards/decks/${id}/missed-session`, {
    method: "POST"
  });
}

/**
 * Updates a saved flashcard deck.
 *
 * @param id - Deck identifier.
 * @param request - Deck update payload.
 * @returns The updated flashcard deck.
 */
export async function changeFlashcardArchive(id: string, archived: boolean, type: "card" | "deck") {
  const resource = type === "deck" ? `decks/${id}` : id;
  await mutateFlashcard(`${resource}/archive?archived=${archived}`, "PUT");
}

export function removeFlashcardFromDeck(deckId: string, cardId: string) {
  return mutateFlashcard(`decks/${deckId}/cards/${cardId}`, "DELETE");
}

async function mutateFlashcard(path: string, method: "PUT" | "DELETE") {
  const response = await fetch(`${apiBaseUrl}/api/flashcards/${path}`, { method });
  if (!response.ok) throw new Error(await response.text() || `Request failed with ${response.status}`);
}

export function updateFlashcardDeck(id: string, request: SaveFlashcardDeckRequest): Promise<FlashcardDeck> {
  return requestJson<FlashcardDeck>(`/api/flashcards/decks/${id}`, {
    method: "PUT",
    body: JSON.stringify(request)
  });
}

/**
 * Deletes a saved flashcard deck.
 *
 * @param id - Deck identifier.
 * @param deleteCards - Whether to also delete every flashcard selected in the deck.
 * @returns A promise that resolves when deletion completes.
 */
export async function deleteFlashcardDeck(id: string, deleteCards = false): Promise<void> {
  const query = deleteCards ? "?deleteCards=true" : "";
  const response = await fetch(`${apiBaseUrl}/api/flashcards/decks/${id}${query}`, {
    method: "DELETE"
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with ${response.status}`);
  }
}

/**
 * Loads note pages with optional filters.
 *
 * @param filters - Optional note page filters.
 * @returns Matching note pages.
 */
export function getNotePages(filters: { area?: NoteArea | ""; search?: string } = {}): Promise<NotePage[]> {
  const query = new URLSearchParams();

  if (filters.area) {
    query.set("area", filters.area);
  }

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }

  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return requestJson<NotePage[]>(`/api/notes${suffix}`);
}

/**
 * Creates a note page.
 *
 * @param request - Note page creation payload.
 * @returns The created note page.
 */
export function createNotePage(request: CreateNotePageRequest): Promise<NotePage> {
  return requestJson<NotePage>("/api/notes", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Updates a note page.
 *
 * @param id - Note page identifier.
 * @param request - Note page update payload.
 * @returns The updated note page.
 */
export function updateNotePage(id: string, request: UpdateNotePageRequest): Promise<NotePage> {
  return requestJson<NotePage>(`/api/notes/${id}`, {
    method: "PUT",
    body: JSON.stringify(request)
  });
}

/**
 * Deletes a note page.
 *
 * @param id - Note page identifier.
 * @returns A promise that resolves when deletion completes.
 */
export async function deleteNotePage(id: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/notes/${id}`, {
    method: "DELETE"
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with ${response.status}`);
  }
}

/**
 * Loads wiki pages with optional search, filters, sorting, and pagination.
 *
 * @param filters - Optional wiki page filters.
 * @returns Paged wiki pages.
 */
export function getWikiPages(filters: {
  search?: string;
  parentId?: string | null;
  includeArchived?: boolean;
  sort?: "updated-newest" | "updated-oldest" | "title" | "tree";
  page?: number;
  pageSize?: number;
} = {}): Promise<PagedWikiPageResponse> {
  const query = new URLSearchParams();

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }

  if (filters.parentId) {
    query.set("parentId", filters.parentId);
  }

  if (filters.includeArchived) {
    query.set("includeArchived", "true");
  }

  if (filters.sort) {
    query.set("sort", filters.sort);
  }

  if (filters.page) {
    query.set("page", String(filters.page));
  }

  if (filters.pageSize) {
    query.set("pageSize", String(filters.pageSize));
  }

  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return requestJson<PagedWikiPageResponse>(`/api/wiki${suffix}`);
}

/**
 * Loads the wiki navigation tree.
 *
 * @param includeArchived - Whether archived pages should be included.
 * @returns Wiki tree nodes.
 */
export function getWikiTree(includeArchived = false): Promise<WikiTreeNode[]> {
  const suffix = includeArchived ? "?includeArchived=true" : "";
  return requestJson<WikiTreeNode[]>(`/api/wiki/tree${suffix}`);
}

/**
 * Loads one wiki page.
 *
 * @param id - Wiki page identifier.
 * @returns The matching wiki page.
 */
export function getWikiPage(id: string): Promise<WikiPage> {
  return requestJson<WikiPage>(`/api/wiki/${id}`);
}

/**
 * Builds the local API URL for a stored wiki image.
 *
 * @param id - Wiki image identifier.
 * @returns Absolute image URL.
 */
export function getWikiImageUrl(id: string): string {
  return `${apiBaseUrl}/api/wiki/images/${id}`;
}

/**
 * Uploads an image into local wiki storage.
 *
 * @param file - Image file selected or pasted by the user.
 * @returns Stored image metadata and markdown snippet.
 */
export async function uploadWikiImage(file: File): Promise<WikiImage> {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${apiBaseUrl}/api/wiki/images`, {
    method: "POST",
    body: formData
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with ${response.status}`);
  }

  return response.json() as Promise<WikiImage>;
}

/**
 * Creates a wiki page.
 *
 * @param request - Wiki page creation payload.
 * @returns The created wiki page.
 */
export function createWikiPage(request: CreateWikiPageRequest): Promise<WikiPage> {
  return requestJson<WikiPage>("/api/wiki", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Imports a nested wiki page tree.
 *
 * @param request - Batch wiki import payload.
 * @returns Batch import summary.
 */
export function importWikiPages(request: ImportWikiPagesRequest): Promise<ImportWikiPagesResponse> {
  return requestJson<ImportWikiPagesResponse>("/api/wiki/batch", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Updates a wiki page.
 *
 * @param id - Wiki page identifier.
 * @param request - Wiki page update payload.
 * @returns The updated wiki page.
 */
export function updateWikiPage(id: string, request: UpdateWikiPageRequest): Promise<WikiPage> {
  return requestJson<WikiPage>(`/api/wiki/${id}`, {
    method: "PUT",
    body: JSON.stringify(request)
  });
}

export function setWikiGolden(id: string, isGolden: boolean): Promise<{ isGolden: boolean }> {
  return requestJson(`/api/wiki/${id}/golden`, {
    method: "PATCH",
    body: JSON.stringify({ isGolden })
  });
}

/** Updates only the manual studied marker, leaving the article and practice history intact. */
export function setWikiStudied(id: string, isStudied: boolean): Promise<{ isStudied: boolean }> {
  return requestJson(`/api/wiki/${id}/studied`, {
    method: "PATCH",
    body: JSON.stringify({ isStudied })
  });
}

/** Saves only quiz questions and flashcards, checking that the article has not changed. */
export function updateWikiPractice(id: string, request: UpdateWikiPracticeRequest): Promise<WikiPage> {
  return requestJson(`/api/wiki/${id}/practice`, {
    method: "PUT",
    body: JSON.stringify(request)
  });
}

export function formatCSharp(sourceCode: string): Promise<{ sourceCode: string }> {
  return requestJson("/api/code/format-csharp", { method: "POST", body: JSON.stringify({ sourceCode }) });
}

export interface WikiPracticeItemChange {
  expectedUpdatedAt: string;
  delete: boolean;
  question?: WikiPage["quizQuestions"][number] | { prompt: string; explanation: string; options: { text: string; isCorrect: boolean }[] };
  flashcard?: { front: string; back: string };
}

export function changeWikiPracticeItem(pageId: string, kind: "quiz" | "flashcard", itemId: string, request: WikiPracticeItemChange): Promise<{ page: WikiPage; replacementItemId: string | null }> {
  return requestJson(`/api/wiki/${pageId}/practice/${kind}/${itemId}/change`, { method: "POST", body: JSON.stringify(request) });
}

/**
 * Deletes a wiki page and its descendants.
 *
 * @param id - Wiki page identifier.
 * @returns A promise that resolves when deletion completes.
 */
export async function deleteWikiPage(id: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/wiki/${id}`, {
    method: "DELETE"
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with ${response.status}`);
  }
}

/**
 * Saves completed flashcard review results.
 *
 * @param request - Completed flashcard session payload.
 * @returns Saved session summary.
 */
export function completeFlashcardSession(
  request: CompleteFlashcardSessionRequest
): Promise<CompleteFlashcardSessionResponse> {
  return requestJson<CompleteFlashcardSessionResponse>("/api/flashcards/sessions/complete", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Loads System Design problems with optional filters.
 *
 * @param filters - Optional System Design list filters.
 * @returns System Design problems sorted by review status and title.
 */
export function getSystemDesignProblems(filters: {
  status?: LearningItemStatus | "";
  difficulty?: LearningDifficulty | "";
  search?: string;
} = {}): Promise<SystemDesignProblem[]> {
  const query = new URLSearchParams();

  if (filters.status) {
    query.set("status", filters.status);
  }

  if (filters.difficulty) {
    query.set("difficulty", filters.difficulty);
  }

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }

  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return requestJson<SystemDesignProblem[]>(`/api/system-design${suffix}`);
}

/**
 * Loads the default System Design markdown template.
 *
 * @returns The System Design problem template.
 */
export function getSystemDesignProblemTemplate(): Promise<SystemDesignProblemTemplate> {
  return requestJson<SystemDesignProblemTemplate>("/api/system-design/template");
}

/**
 * Creates a System Design problem.
 *
 * @param request - System Design problem creation payload.
 * @returns The created System Design problem.
 */
export function createSystemDesignProblem(
  request: CreateSystemDesignProblemRequest
): Promise<SystemDesignProblem> {
  return requestJson<SystemDesignProblem>("/api/system-design", {
    method: "POST",
    body: JSON.stringify(request)
  });
}

/**
 * Updates a System Design problem.
 *
 * @param id - System Design problem identifier.
 * @param request - System Design problem update payload.
 * @returns The updated System Design problem.
 */
export function updateSystemDesignProblem(
  id: string,
  request: UpdateSystemDesignProblemRequest
): Promise<SystemDesignProblem> {
  return requestJson<SystemDesignProblem>(`/api/system-design/${id}`, {
    method: "PUT",
    body: JSON.stringify(request)
  });
}

/**
 * Deletes a System Design problem.
 *
 * @param id - System Design problem identifier.
 * @returns A promise that resolves when deletion completes.
 */
export async function deleteSystemDesignProblem(id: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/api/system-design/${id}`, {
    method: "DELETE"
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with ${response.status}`);
  }
}

/**
 * Loads the current backup system status.
 *
 * @returns Backup system status.
 */
export function getBackupStatus(): Promise<BackupStatus> {
  return requestJson<BackupStatus>("/api/backup/status");
}

export const backupDownloadUrl = `${apiBaseUrl}/api/backup/export`;

export type BackupUploadProgress = number | null;

/**
 * Validates a backup file without importing it.
 *
 * @param file - Backup zip file selected by the user.
 * @returns Backup validation result.
 */
export function validateBackup(file: File, onProgress?: (progress: BackupUploadProgress) => void): Promise<BackupValidation> {
  return postBackupFile<BackupValidation>("/api/backup/validate", file, onProgress);
}

/**
 * Imports a validated backup file.
 *
 * @param file - Backup zip file selected by the user.
 * @returns Backup import result.
 */
export function importBackup(file: File, onProgress?: (progress: BackupUploadProgress) => void): Promise<ImportBackupResult> {
  return postBackupFile<ImportBackupResult>("/api/backup/import", file, onProgress);
}

/**
 * Uploads a backup file to an API endpoint.
 *
 * @param path - API path beginning with a slash.
 * @param file - Backup zip file selected by the user.
 * @returns Parsed JSON response.
 */
function postBackupFile<T>(path: string, file: File, onProgress?: (progress: BackupUploadProgress) => void): Promise<T> {
  const formData = new FormData();
  formData.append("file", file);

  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `${apiBaseUrl}${path}`);
    request.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) onProgress?.(event.loaded / event.total);
    };
    request.upload.onload = () => onProgress?.(1);
    request.onerror = () => reject(new Error("Connection lost while processing the backup."));
    request.onabort = () => reject(new Error("Backup request was canceled."));
    request.onload = () => {
      if (request.status < 200 || request.status >= 300) {
        const tooLarge = request.status === 413;
        reject(new Error(tooLarge
          ? "This server rejected the backup size. For large backups, use offline recovery on the server."
          : request.responseText || `Request failed with ${request.status}`));
        return;
      }
      try {
        resolve(JSON.parse(request.responseText) as T);
      } catch {
        reject(new Error("The server returned an invalid backup response."));
      }
    };
    request.send(formData);
  });
}
