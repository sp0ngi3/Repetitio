import { ActionIcon } from "./ActionIcon";
import { FlashcardText, FlashcardPlaygroundLinks } from "./Playground";
import { ChangeEvent, FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import "./flashcardSessionEditor.css";
import "./flashcardWorkspace.css";
import { WikiTopicPicker } from "./WikiTopicPicker";
import {
  completeFlashcardSession,
  createFlashcard,
  changeFlashcardArchive,
  removeFlashcardFromDeck,
  createFlashcardDeck,
  createMissedFlashcardDeckSession,
  deleteFlashcard,
  deleteFlashcardDeck,
  getFlashcard,
  getFlashcardDeck,
  getFlashcardDecks,
  getFlashcards,
  importFlashcardsBatch,
  updateFlashcard,
  updateFlashcardDeck
} from "./api";
import { confirmDelete } from "./confirmDelete";
import type {
  CompleteFlashcardReviewRequest,
  CreateFlashcardRequest,
  Flashcard,
  FlashcardDeck,
  FlashcardDeckSummary,
  ImportFlashcardBatchRequest,
  LearningDifficulty,
  LearningItemStatus,
  UpdateFlashcardRequest
} from "./types";

/**
 * Flashcard page view modes.
 */
type FlashcardView = "dashboard" | "new-card" | "edit-card" | "new-deck" | "edit-deck" | "study";

/**
 * Dashboard sub-views.
 */
type FlashcardsDashboardMode = "study" | "sessions" | "cards";
type StudyQueue = "due" | "pinned";

const resumeKey = "repetitio.flashcards.study.v1";
const pinsKey = "repetitio.flashcards.pins.v1";
const filtersKey = "repetitio.flashcards.filters.v1";

function readPreference<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}

function writePreference(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Study remains available when this browser disallows storage.
  }
}

/**
 * Flashcard sort modes supported by the API.
 */
type FlashcardSort = "priority" | "last-practiced-oldest" | "last-practiced-newest" | "created-newest" | "title";

/**
 * Saved learning session sort modes supported by the API.
 */
type LearningSessionSort = "priority" | "last-practiced-oldest" | "last-practiced-newest" | "created-newest" | "name" | "wiki";

/**
 * Number of flashcards shown on one dashboard page.
 */
const flashcardsPageSize = 10;

/**
 * Number of saved learning sessions shown on one dashboard page.
 */
const decksPageSize = 10;

/**
 * Number of flashcards shown in the learning session card picker.
 */
const deckPickerPageSize = 20;
const maxFlashcardImportSize = 1000;

/**
 * Delay used for server-backed search fields.
 */
const searchDebounceMs = 250;

/**
 * Editable flashcard form state.
 */
interface FlashcardForm {
  /** Flashcard title. */
  title: string;
  /** Question shown before flipping. */
  question: string;
  /** Explanation shown after flipping. */
  explanation: string;
  /** Optional source. */
  source: string;
  /** Optional short description. */
  description: string;
  /** Difficulty value. */
  difficulty: LearningDifficulty;
  /** Comma-separated tags. */
  tagsText: string;
}

/**
 * Editable saved deck form state.
 */
interface FlashcardDeckForm {
  wikiPageId: string;
  /** Deck name. */
  name: string;
  /** Optional deck description. */
  description: string;
  /** Default number of cards to review in one run. */
  defaultSessionSize: string;
  /** Selected flashcard identifiers. */
  selectedCardIds: string[];
  /** Whether deleting the saved session should also delete its flashcards. */
  deleteCardsWithSession: boolean;
}

/**
 * Flashcard list filters.
 */
interface FlashcardFilters {
  /** Status filter. */
  status: LearningItemStatus | "";
  /** Difficulty filter. */
  difficulty: LearningDifficulty | "";
  /** Tag filter. */
  tag: string;
  /** Sort mode. */
  sort: FlashcardSort;
}

/**
 * Saved learning session list filters.
 */
interface LearningSessionFilters {
  /** Tag filter. */
  tag: string;
  /** Sort mode. */
  sort: LearningSessionSort;
}

/**
 * Editable imported flashcard draft.
 */
interface FlashcardImportDraft extends FlashcardForm {
  /** Stable local identifier used before the flashcard is saved. */
  id: string;
}

/**
 * Batch import saved learning session options.
 */
interface FlashcardImportSessionForm {
  /** Whether to create saved learning sessions from imported cards. */
  createLearningSessions: boolean;
  /** Base name used for automatically created saved learning sessions. */
  learningSessionName: string;
  /** Maximum number of imported cards per saved learning session. */
  learningSessionSize: string;
}

/**
 * Active study session state.
 */
interface StudyCheckpoint {
  deckId: string;
  deckName: string;
  order: string[];
  currentId: string | null;
  isShuffled: boolean;
  reviews: CompleteFlashcardReviewRequest[];
}

interface StudySession {
  /** Deck used for the session. */
  deck: FlashcardDeck;
  /** Cards selected for this run. */
  cards: Flashcard[];
  /** Whether cards were randomized for this run. */
  isShuffled: boolean;
  /** Current zero-based card index. */
  index: number;
  /** Whether the explanation side is visible. */
  isFlipped: boolean;
  /** Completed review results. */
  reviews: CompleteFlashcardReviewRequest[];
}

/**
 * Initial flashcard form values.
 */
const emptyFlashcardForm: FlashcardForm = {
  title: "",
  question: "",
  explanation: "",
  source: "",
  description: "",
  difficulty: "Unknown",
  tagsText: ""
};

/**
 * Initial saved deck form values.
 */
const emptyDeckForm: FlashcardDeckForm = {
  wikiPageId: "",
  name: "",
  description: "",
  defaultSessionSize: "25",
  selectedCardIds: [],
  deleteCardsWithSession: false
};

/**
 * Initial batch import saved learning session options.
 */
const emptyImportSessionForm: FlashcardImportSessionForm = {
  createLearningSessions: false,
  learningSessionName: "",
  learningSessionSize: "50"
};

/**
 * Status values available in flashcard filters.
 */
const statuses: LearningItemStatus[] = ["NotStarted", "InProgress", "Completed", "Mastered"];

/**
 * Difficulty values available in flashcard forms and filters.
 */
const difficulties: LearningDifficulty[] = ["Unknown", "Easy", "Medium", "Hard"];

/**
 * Example JSON shown in the batch import helper panel.
 */
const flashcardImportExample = JSON.stringify(
  {
    flashcards: [
      {
        title: "Binary search invariant",
        question: "What invariant should binary search preserve?",
        explanation: "The answer stays inside the current low-high search interval.\n\n```csharp\n// Compute the midpoint without adding both bounds.\nint low = 2, high = 8;\nint mid = low + (high - low) / 2;\nConsole.WriteLine(mid);\n```",
        source: "Basics",
        description: "Short reminder shown in the dashboard.",
        difficulty: "Easy",
        tags: ["binary-search", "invariants"]
      }
    ]
  },
  null,
  2
);

/**
 * Props accepted by the Flashcards page.
 */
interface FlashcardsPageProps {
  /** Flashcard id to open from the Overview page. */
  focusCardId?: string | null;
  /** Saved learning session id to start from the Overview page. */
  focusDeckId?: string | null;
  onOpenWiki?: (id: string) => void;
  /** Changes when the same focused card should be reopened. */
  focusNonce?: number | null;
  /** Called after flashcard practice changes global progress data. */
  onChanged: () => Promise<void> | void;
  /** Called after the focused card has been opened. */
  onFocusHandled?: () => void;
}

/**
 * Renders the flashcard dashboard, creation flow, and study session.
 *
 * @param props - Component props.
 * @returns The Flashcards page.
 */
export function FlashcardsPage(props: FlashcardsPageProps) {
  const [view, setView] = useState<FlashcardView>("dashboard");
  const [dashboardMode, setDashboardMode] = useState<FlashcardsDashboardMode>("sessions");
  const [search, setSearch] = useState("");
  const [studyQueue, setStudyQueue] = useState<StudyQueue>("due");
  const [pinnedIds, setPinnedIds] = useState(() => readPreference<string[]>(pinsKey, []));
  const [savedFilters, setSavedFilters] = useState(() => readPreference<string[]>(filtersKey, []));
  const [checkpoints, setCheckpoints] = useState(() => readPreference<StudyCheckpoint[]>(resumeKey, []));
  const checkpoint = checkpoints[0];
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [flashcardTotalCount, setFlashcardTotalCount] = useState(0);
  const [flashcardAvailableTags, setFlashcardAvailableTags] = useState<string[]>([]);
  const [showArchivedCards, setShowArchivedCards] = useState(false);
  const [showArchivedDecks, setShowArchivedDecks] = useState(false);
  const [wikiFilter, setWikiFilter] = useState("");
  const [showWikiPicker, setShowWikiPicker] = useState(false);
  const [previewDeckId, setPreviewDeckId] = useState<string | null>(null);
  const [decks, setDecks] = useState<FlashcardDeckSummary[]>([]);
  const [deckTotalCount, setDeckTotalCount] = useState(0);
  const [deckAvailableTags, setDeckAvailableTags] = useState<string[]>([]);
  const [filters, setFilters] = useState<FlashcardFilters>({
    status: "",
    difficulty: "",
    tag: "",
    sort: "priority"
  });
  const [deckFilters, setDeckFilters] = useState<LearningSessionFilters>({
    tag: "",
    sort: "last-practiced-oldest"
  });
  const [cardForm, setCardForm] = useState<FlashcardForm>(emptyFlashcardForm);
  const [deckForm, setDeckForm] = useState<FlashcardDeckForm>(emptyDeckForm);
  const [selectedCard, setSelectedCard] = useState<Flashcard | null>(null);
  const [selectedDeck, setSelectedDeck] = useState<FlashcardDeck | null>(null);
  const [selectedCardLookup, setSelectedCardLookup] = useState<Record<string, Flashcard>>({});
  const [pickerCards, setPickerCards] = useState<Flashcard[]>([]);
  const [pickerTotalCount, setPickerTotalCount] = useState(0);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerTag, setPickerTag] = useState("");
  const [pickerDifficulty, setPickerDifficulty] = useState<LearningDifficulty | "">("");
  const [pickerTags, setPickerTags] = useState<string[]>([]);
  const [deckComposer, setDeckComposer] = useState<"new" | "import" | null>(null);
  const [showDeckSelection, setShowDeckSelection] = useState(false);
  const [newDeckCards, setNewDeckCards] = useState<{ id: number; card: CreateFlashcardRequest }[]>([]);
  const nextDraftId = useRef(0);
  const [isEditingStudyCard, setIsEditingStudyCard] = useState(false);
  const [studySession, setStudySession] = useState<StudySession | null>(null);
  const [sessionShuffleModes, setSessionShuffleModes] = useState<Record<string, boolean>>({});
  const [currentPage, setCurrentPage] = useState(1);
  const [deckPage, setDeckPage] = useState(1);
  const [pickerPage, setPickerPage] = useState(1);
  const cardsRequest = useRef(0);
  const decksRequest = useRef(0);
  const [isLoadingCards, setIsLoadingCards] = useState(true);
  const [isLoadingDecks, setIsLoadingDecks] = useState(true);
  const [isLoadingPicker, setIsLoadingPicker] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importDrafts, setImportDrafts] = useState<FlashcardImportDraft[]>([]);
  const [importSessionForm, setImportSessionForm] = useState<FlashcardImportSessionForm>(emptyImportSessionForm);
  const [showImportExample, setShowImportExample] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debouncedSearch = useDebouncedValue(search, searchDebounceMs);
  const isStudyQueue = dashboardMode === "study";
  const debouncedPickerSearch = useDebouncedValue(pickerSearch, searchDebounceMs);

  const flashcardPageCount = Math.max(1, Math.ceil(flashcardTotalCount / flashcardsPageSize));
  const deckPageCount = Math.max(1, Math.ceil(deckTotalCount / decksPageSize));
  const pickerPageCount = Math.max(1, Math.ceil(pickerTotalCount / deckPickerPageSize));
  const selectedPickerCards = useMemo(
    () => deckForm.selectedCardIds.map((id) => selectedCardLookup[id]).filter(Boolean),
    [deckForm.selectedCardIds, selectedCardLookup]
  );
  const previewDeck = decks.find(deck => deck.id === previewDeckId);

  /**
   * Loads one page of flashcards from the API.
   */
  async function loadFlashcards() {
    const requestId = ++cardsRequest.current;
    setError(null);
    setIsLoadingCards(true);

    try {
      const response = await getFlashcards({
        ...filters,
        archived: showArchivedCards,
        search: debouncedSearch,
        page: currentPage,
        pageSize: flashcardsPageSize
      });
      if (requestId !== cardsRequest.current) return;
      setFlashcards(response.items);
      setFlashcardAvailableTags(response.tags);
      setFlashcardTotalCount(response.totalCount);
    } catch (requestError) {
      if (requestId !== cardsRequest.current) return;
      setError(requestError instanceof Error ? requestError.message : "Unable to load flashcards.");
    } finally {
      if (requestId === cardsRequest.current) setIsLoadingCards(false);
    }
  }

  /**
   * Loads one page of saved learning session summaries from the API.
   */
  async function loadDecks() {
    const requestId = ++decksRequest.current;
    setError(null);
    setIsLoadingDecks(true);

    try {
      const response = await getFlashcardDecks({
        archived: !isStudyQueue && showArchivedDecks,
        due: isStudyQueue && studyQueue === "due",
        pinnedIds: isStudyQueue && studyQueue === "pinned" ? pinnedIds : undefined,
        wikiPageId: wikiFilter && wikiFilter !== "unlinked" ? wikiFilter : undefined,
        unlinked: wikiFilter === "unlinked",
        search: debouncedSearch,
        tag: deckFilters.tag,
        sort: isStudyQueue ? "priority" : deckFilters.sort,
        page: deckPage,
        pageSize: decksPageSize
      });
      if (requestId !== decksRequest.current) return;
      setDecks(response.items);
      setDeckAvailableTags(response.tags);
      setDeckTotalCount(response.totalCount);
    } catch (requestError) {
      if (requestId !== decksRequest.current) return;
      setError(requestError instanceof Error ? requestError.message : "Unable to load flashcard sessions.");
    } finally {
      if (requestId === decksRequest.current) setIsLoadingDecks(false);
    }
  }

  /**
   * Loads one searchable page for the saved learning session card picker.
   */
  async function loadPickerCards(isCurrent: () => boolean) {
    setIsLoadingPicker(true);

    try {
      const response = await getFlashcards({
        search: debouncedPickerSearch,
        tag: pickerTag,
        difficulty: pickerDifficulty,
        sort: "priority",
        page: pickerPage,
        pageSize: deckPickerPageSize
      });
      if (!isCurrent()) return;
      setPickerCards(response.items);
      setPickerTags(response.tags);
      setPickerTotalCount(response.totalCount);
    } catch (requestError) {
      if (isCurrent()) {
        setPickerCards([]);
        setError(requestError instanceof Error ? requestError.message : "Unable to load flashcard picker.");
      }
    } finally {
      if (isCurrent()) setIsLoadingPicker(false);
    }
  }

  useEffect(() => {
    void loadFlashcards();
  }, [showArchivedCards, debouncedSearch, filters.status, filters.difficulty, filters.tag, filters.sort, currentPage]);

  useEffect(() => {
    void loadDecks();
  }, [showArchivedDecks, debouncedSearch, deckFilters.tag, deckFilters.sort, deckPage, isStudyQueue, studyQueue, pinnedIds, wikiFilter]);

  useEffect(() => {
    let active = true;
    if (view === "new-deck" || view === "edit-deck") {
      void loadPickerCards(() => active);
    }
    return () => { active = false; };
  }, [view, debouncedPickerSearch, pickerPage, pickerTag, pickerDifficulty]);

  useEffect(() => {
    if (!props.focusCardId) {
      return;
    }

    async function openFocusedCard() {
      setIsSaving(true);
      setError(null);

      try {
        const flashcard = await getFlashcard(props.focusCardId!);
        setDashboardMode("cards");
        openEditCard(flashcard);
        props.onFocusHandled?.();
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : "Unable to open flashcard.");
      } finally {
        setIsSaving(false);
      }
    }

    void openFocusedCard();
  }, [props.focusCardId, props.focusNonce]);

  useEffect(() => {
    if (!props.focusDeckId) {
      return;
    }

    async function openFocusedDeck() {
      await startStudyByDeckId(props.focusDeckId!);
      props.onFocusHandled?.();
    }

    void openFocusedDeck();
  }, [props.focusDeckId, props.focusNonce]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, flashcardPageCount));
  }, [flashcardPageCount]);

  useEffect(() => {
    setDeckPage((page) => Math.min(page, deckPageCount));
  }, [deckPageCount]);

  useEffect(() => {
    setPickerPage((page) => Math.min(page, pickerPageCount));
  }, [pickerPageCount]);

  /**
   * Opens the new flashcard form.
   */
  function openNewCard() {
    setCardForm(emptyFlashcardForm);
    setSelectedCard(null);
    setView("new-card");
    setError(null);
  }

  /**
   * Opens an existing flashcard for editing.
   *
   * @param flashcard - Flashcard to edit.
   */
  function openEditCard(flashcard: Flashcard) {
    setSelectedCard(flashcard);
    setCardForm(createFlashcardForm(flashcard));
    setView("edit-card");
    setError(null);
  }

  /**
   * Opens the saved learning session form.
   */
  function openNewDeck() {
    setDeckForm(emptyDeckForm);
    setSelectedDeck(null);
    setSelectedCardLookup({});
    resetDeckPicker();
    setView("new-deck");
    setError(null);
  }

  /**
   * Opens the saved learning session form for editing.
   *
   * @param deckSummary - Saved learning session summary to edit.
   */
  async function openEditDeck(deckSummary: FlashcardDeckSummary) {
    setIsSaving(true);
    setError(null);

    try {
      const deck = await getFlashcardDeck(deckSummary.id);
      setDeckForm(createFlashcardDeckForm(deck));
      setSelectedDeck(deck);
      setSelectedCardLookup(Object.fromEntries(deck.cards.map((card) => [card.id, card])));
      resetDeckPicker();
      setView("edit-deck");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to open flashcard session.");
    } finally {
      setIsSaving(false);
    }
  }

  function resetDeckPicker() {
    setPickerSearch("");
    setPickerTag("");
    setPickerDifficulty("");
    setPickerPage(1);
    setDeckComposer(null);
    setNewDeckCards([]);
    setShowDeckSelection(false);
  }

  function stageDeckCards(cards: CreateFlashcardRequest[]) {
    const staged = cards.map(card => ({ id: nextDraftId.current++, card }));
    setNewDeckCards(current => [...current, ...staged]);
    setDeckComposer(null);
    setShowDeckSelection(true);
    setError(null);
  }

  /**
   * Returns to the dashboard.
   */
  function returnToDashboard() {
    setIsEditingStudyCard(false);
    setView("dashboard");
    setStudySession(null);
    setSelectedCard(null);
    setSelectedDeck(null);
    setError(null);
  }

  /**
   * Updates one flashcard form field.
   *
   * @param key - Field to update.
   * @param value - New field value.
   */
  function updateCardForm<K extends keyof FlashcardForm>(key: K, value: FlashcardForm[K]) {
    setCardForm((current) => ({ ...current, [key]: value }));
  }

  /**
   * Updates one deck form field.
   *
   * @param key - Field to update.
   * @param value - New field value.
   */
  function updateDeckForm<K extends keyof FlashcardDeckForm>(key: K, value: FlashcardDeckForm[K]) {
    setDeckForm((current) => ({ ...current, [key]: value }));
  }

  /**
   * Updates one dashboard flashcard filter and resets pagination.
   *
   * @param patch - Filter values to change.
   */
  function updateFilters(patch: Partial<FlashcardFilters>) {
    setFilters((current) => ({ ...current, ...patch }));
    setCurrentPage(1);
  }

  /**
   * Updates saved learning session filters and resets pagination.
   *
   * @param patch - Filter values to change.
   */
  function updateDeckFilters(patch: Partial<LearningSessionFilters>) {
    setDeckFilters((current) => ({ ...current, ...patch }));
    setDeckPage(1);
  }

  /**
   * Updates card picker search and resets picker pagination.
   *
   * @param value - Search value.
   */
  function updatePickerSearch(value: string) {
    setPickerSearch(value);
    setPickerPage(1);
  }

  /**
   * Toggles a flashcard selection in the saved learning session form.
   *
   * @param flashcard - Flashcard to toggle.
   * @param isSelected - Whether the flashcard should be selected.
   */
  function toggleDeckCard(flashcard: Flashcard, isSelected: boolean) {
    setSelectedCardLookup((current) => ({ ...current, [flashcard.id]: flashcard }));
    setDeckForm((current) => ({
      ...current,
      selectedCardIds: isSelected
        ? [...current.selectedCardIds, flashcard.id].filter(onlyUnique)
        : current.selectedCardIds.filter((id) => id !== flashcard.id)
    }));
  }

  /**
   * Removes one selected card from the saved learning session form.
   *
   * @param flashcardId - Flashcard identifier to remove.
   */
  function removeSelectedDeckCard(flashcardId: string) {
    setDeckForm((current) => ({
      ...current,
      selectedCardIds: current.selectedCardIds.filter((id) => id !== flashcardId)
    }));
  }

  /**
   * Saves a new or existing flashcard.
   *
   * @param event - Form submit event.
   */
  async function handleCardSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setError(null);

    try {
      if (selectedCard) {
        await updateFlashcard(selectedCard.id, toUpdateFlashcardRequest(cardForm, selectedCard));
      } else {
        await createFlashcard(toCreateFlashcardRequest(cardForm));
      }

      await loadFlashcards();
      await props.onChanged();
      returnToDashboard();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save flashcard.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Deletes the currently selected flashcard.
   */
  async function handleDeleteCard() {
    if (!selectedCard) {
      return;
    }

    if (!confirmDelete(`flashcard "${selectedCard.title}"`)) {
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      await deleteFlashcard(selectedCard.id);
      await loadFlashcards();
      await loadDecks();
      await props.onChanged();
      returnToDashboard();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to delete flashcard.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Parses a JSON file into editable imported flashcard drafts.
   *
   * @param event - File input change event.
   */
  async function handleFlashcardImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    setImportFileName(file.name);
    setImportMessage(null);
    setError(null);

    try {
      const payload = parseFlashcardImport(await file.text());
      setImportDrafts(payload.flashcards.map((flashcard, index) => createImportDraft(flashcard, index)));
      setImportSessionForm({
        createLearningSessions: false,
        learningSessionName: createImportSessionName(file.name),
        learningSessionSize: "50"
      });
      setImportMessage(`Loaded ${formatCardCount(payload.flashcards.length)} from ${file.name}. Review before importing.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to import flashcards.");
    }
  }

  /**
   * Updates one imported flashcard draft field.
   *
   * @param draftId - Local draft identifier.
   * @param key - Field to update.
   * @param value - New field value.
   */
  function updateImportDraft<K extends keyof FlashcardForm>(
    draftId: string,
    key: K,
    value: FlashcardForm[K]
  ) {
    setImportDrafts((current) =>
      current.map((draft) => (draft.id === draftId ? { ...draft, [key]: value } : draft))
    );
  }

  /**
   * Removes one imported flashcard draft from the review queue.
   *
   * @param draftId - Local draft identifier.
   */
  function removeImportDraft(draftId: string) {
    setImportDrafts((current) => current.filter((draft) => draft.id !== draftId));
  }

  /**
   * Clears the current import review queue.
   */
  function clearImportDrafts() {
    setImportDrafts([]);
    setImportFileName(null);
    setImportMessage(null);
    setImportSessionForm(emptyImportSessionForm);
    setError(null);
  }

  /**
   * Updates one batch import saved learning session option.
   *
   * @param key - Field to update.
   * @param value - New field value.
   */
  function updateImportSessionForm<K extends keyof FlashcardImportSessionForm>(
    key: K,
    value: FlashcardImportSessionForm[K]
  ) {
    setImportSessionForm((current) => ({ ...current, [key]: value }));
  }

  /**
   * Saves reviewed imported flashcards.
   */
  async function saveImportDrafts() {
    if (importDrafts.length === 0) {
      setError("No flashcards are ready to import.");
      return;
    }

    setIsImporting(true);
    setImportMessage(null);
    setError(null);

    try {
      const result = await importFlashcardsBatch({
        flashcards: importDrafts.map(toCreateFlashcardRequest),
        ...toImportLearningSessionRequest(importSessionForm)
      });
      setImportMessage(formatImportMessage(result.importedCount, result.createdLearningSessions.length));
      setImportDrafts([]);
      setImportSessionForm(emptyImportSessionForm);
      setCurrentPage(1);
      setDeckPage(1);
      await loadFlashcards();
      await loadDecks();
      await props.onChanged();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to import flashcards.");
    } finally {
      setIsImporting(false);
    }
  }

  /**
   * Saves a selected-card learning session deck.
   *
   * @param event - Form submit event.
   */
  async function handleDeckSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setError(null);

    try {
      const request = toSaveFlashcardDeckRequest(deckForm, newDeckCards.map(({ card }) => card), selectedDeck);
      if (selectedDeck) {
        await updateFlashcardDeck(selectedDeck.id, request);
      } else {
        await createFlashcardDeck(request);
      }

      setView("dashboard");
      await Promise.all([loadDecks(), loadFlashcards(), props.onChanged()]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save flashcard session.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Deletes the currently selected saved learning session.
   */
  async function handleDeleteDeck() {
    if (!selectedDeck) {
      return;
    }

    const deleteDetail = deckForm.deleteCardsWithSession
      ? "This will delete the learning session and every flashcard inside it."
      : "This will delete only the learning session. The flashcards will stay in the database.";

    if (!confirmDelete(`learning session "${selectedDeck.name}"`, deleteDetail)) {
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      await deleteFlashcardDeck(selectedDeck.id, deckForm.deleteCardsWithSession);
      await loadFlashcards();
      await loadDecks();
      await props.onChanged();
      returnToDashboard();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to delete flashcard session.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Starts a study run from a saved deck identifier.
   *
   * @param deckId - Deck identifier to study.
   */
  function saveCheckpoint(session: StudySession) {
    const next: StudyCheckpoint = {
      deckId: session.deck.id,
      deckName: session.deck.name,
      order: session.cards.map(card => card.id),
      currentId: session.cards[session.index]?.id ?? null,
      isShuffled: session.isShuffled,
      reviews: session.reviews
    };
    storeCheckpoints([next, ...checkpoints.filter(item => item.deckId !== next.deckId)]);
  }

  function storeCheckpoints(next: StudyCheckpoint[]) {
    writePreference(resumeKey, next);
    setCheckpoints(next);
  }

  function discardCheckpoint(deckId: string) {
    storeCheckpoints(checkpoints.filter(item => item.deckId !== deckId));
  }

  function showStudySession(session: StudySession) {
    setStudySession(session);
    saveCheckpoint(session);
    setView("study");
  }

  function switchDashboard(mode: FlashcardsDashboardMode) {
    setDashboardMode(mode);
    setDeckPage(1);
    setPreviewDeckId(null);
  }

  function togglePin(id: string) {
    const next = pinnedIds.includes(id) ? pinnedIds.filter(item => item !== id) : [...pinnedIds, id];
    setPinnedIds(next);
    writePreference(pinsKey, next);
  }

  function toggleSavedTag(tag: string) {
    const next = savedFilters.includes(tag)
      ? savedFilters.filter(filter => filter !== tag)
      : [...savedFilters, tag];
    setSavedFilters(next);
    writePreference(filtersKey, next);
  }

  function applySharedTag(tag: string) {
    updateDeckFilters({ tag });
    updateFilters({ tag });
  }

  function jumpToStudyCard(index: number) {
    if (!studySession || isSaving) return;
    showStudySession({ ...studySession, index, isFlipped: false });
  }

  async function startStudyByDeckId(deckId: string, resume = true) {
    setIsSaving(true);
    setError(null);

    try {
      const deck = await getFlashcardDeck(deckId);
      if (deck.isArchived) {
        setError("Restore this learning session before studying.");
        return;
      }
      const saved = resume ? checkpoints.find(item => item.deckId === deckId) : undefined;
      const isShuffled = saved?.isShuffled ?? sessionShuffleModes[deck.id] ?? true;
      const activeCards = deck.cards.filter(card => !card.isArchived);
      const cardsById = new Map(activeCards.map(card => [card.id, card]));
      const cards = saved
        ? saved.order.flatMap(id => cardsById.get(id) ?? [])
        : selectStudyCards(activeCards, isShuffled);

      if (!cards.length) {
        if (saved) discardCheckpoint(deckId);
        setError("This saved session has no available flashcards.");
        return;
      }

      const reviews = saved?.reviews.filter(review => cardsById.has(review.flashcardId)) ?? [];
      const currentIndex = cards.findIndex(card => card.id === saved?.currentId);
      const firstPending = cards.findIndex(card => !reviews.some(review => review.flashcardId === card.id));
      showStudySession({
        deck, cards, isShuffled, reviews, isFlipped: false,
        index: currentIndex >= 0 ? currentIndex : firstPending >= 0 ? firstPending : cards.length
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to start flashcard session.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Creates and starts a normal learning session from cards missed in a saved deck.
   *
   * @param deckSummary - Source saved learning session summary.
   */
  async function startMissedStudy(deckSummary: FlashcardDeckSummary) {
    if (checkpoints.some(item => item.deckId === deckSummary.id) &&
      !window.confirm("Replace the paused run for this session with a missed-card review?")) return;
    setIsSaving(true);
    setError(null);

    try {
      const deck = await createMissedFlashcardDeckSession(deckSummary.id);
      const isShuffled = sessionShuffleModes[deckSummary.id] ?? true;
      const cards = selectStudyCards(deck.cards, isShuffled);

      if (cards.length === 0) {
        setError("This saved session has no previously missed flashcards.");
        return;
      }

      setSessionShuffleModes((current) => ({ ...current, [deck.id]: isShuffled }));
      await loadDecks();
      showStudySession({ deck, cards, isShuffled, index: 0, isFlipped: false, reviews: [] });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to start missed flashcards review.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Records the current card evaluation and advances the study session.
   *
   * @param knewAnswer - Whether the answer was known.
   */
  async function evaluateCurrentCard(knewAnswer: boolean) {
    if (!studySession || isSaving) return;

    const card = studySession.cards[studySession.index];
    if (!card) return;
    const nextReviews = [
      ...studySession.reviews.filter(review => review.flashcardId !== card.id),
      {
        flashcardId: card.id,
        knewAnswer,
        confidence: knewAnswer ? 4 : 2
      }
    ];

    const reviewedIds = new Set(nextReviews.map(review => review.flashcardId));
    const { cards, index } = studySession;
    const nextCard = cards.slice(index + 1).concat(cards.slice(0, index))
      .find(card => !reviewedIds.has(card.id));
    if (nextCard) {
      showStudySession({
        ...studySession,
        index: cards.indexOf(nextCard),
        isFlipped: false,
        reviews: nextReviews
      });
      return;
    }

    const finished = { ...studySession, index: cards.length, reviews: nextReviews };
    showStudySession(finished);
    await finishStudy(finished, nextReviews);
  }

  async function finishStudy(session: StudySession, reviews: StudySession["reviews"]) {
    setIsSaving(true);
    setError(null);

    try {
      if (reviews.length) await completeFlashcardSession({ deckId: session.deck.id, reviews });
      discardCheckpoint(session.deck.id);
      returnToDashboard();
      await refreshStudyLists();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save flashcard reviews.");
    } finally {
      setIsSaving(false);
    }
  }

  async function refreshStudyLists() {
    await Promise.all([loadDecks(), loadFlashcards(), props.onChanged()]);
  }

  async function removeCurrentStudyCard(permanently: boolean) {
    if (!studySession || isSaving) return;
    const { cards, index, deck } = studySession;
    const card = cards[index];
    if (!card) return;

    const confirmed = permanently
      ? confirmDelete(`flashcard "${card.title}"`, "This permanently deletes the card and its review history and removes it from every learning session.")
      : window.confirm(`Remove "${card.title}" from this session? The flashcard stays in your library.`);
    if (!confirmed) return;

    setIsSaving(true);
    setError(null);
    const remaining = cards.filter(item => item.id !== card.id);
    const reviews = studySession.reviews.filter(review => review.flashcardId !== card.id || !permanently);
    const nextIndex = index < remaining.length ? index : remaining.findIndex(item =>
      !reviews.some(review => review.flashcardId === item.id));
    const nextSession = { ...studySession, cards: remaining, reviews, index: nextIndex < 0 ? remaining.length : nextIndex, isFlipped: false };

    try {
      if (permanently) await deleteFlashcard(card.id);
      else await removeFlashcardFromDeck(deck.id, card.id);
      showStudySession(nextSession);
      if (nextSession.index === nextSession.cards.length) {
        await finishStudy(nextSession, nextSession.reviews);
      } else {
        await refreshStudyLists();
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to remove the flashcard.");
    } finally {
      setIsSaving(false);
    }
  }

  function editStudyCard(card: Flashcard) {
    setCardForm(createFlashcardForm(card));
    setError(null);
    setIsEditingStudyCard(true);
  }

  function closeStudyEditor() {
    setError(null);
    setIsEditingStudyCard(false);
  }

  async function saveStudyCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!studySession || isSaving) return;
    const card = studySession.cards[studySession.index];
    setIsSaving(true);
    setError(null);

    try {
      const updatedCard = await updateFlashcard(card.id, toUpdateFlashcardRequest(cardForm, card));
      setStudySession({
        ...studySession,
        cards: studySession.cards.map(item => item.id === card.id ? updatedCard : item)
      });
      closeStudyEditor();
      await refreshStudyLists();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save flashcard.");
    } finally {
      setIsSaving(false);
    }
  }

  async function toggleArchive(item: Flashcard | FlashcardDeck | FlashcardDeckSummary, type: "card" | "deck") {
    setIsSaving(true);
    setError(null);
    try {
      await changeFlashcardArchive(item.id, !item.isArchived, type);
      returnToDashboard();
      await Promise.all([loadFlashcards(), loadDecks(), props.onChanged()]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to change archive status.");
    } finally {
      setIsSaving(false);
    }
  }

  if (view === "new-card" || view === "edit-card") {
    return (
      <section className="tracker-page" aria-labelledby="flashcard-form-title">
        <PageHeading title={selectedCard ? "Edit flashcard" : "Add flashcard"} onBack={returnToDashboard} />
        {error ? <p className="error-banner">{error}</p> : null}
        {selectedCard && <div className="editor-actions">
          <button className="secondary-button" type="button" disabled={isSaving}
            onClick={() => void toggleArchive(selectedCard, "card")}>
            {selectedCard.isArchived ? "Restore flashcard" : "Archive flashcard"}
          </button>
        </div>}
        <FlashcardFormPanel
          form={cardForm}
          isSaving={isSaving}
          selectedCard={selectedCard}
          onChange={updateCardForm}
          onDelete={handleDeleteCard}
          onSubmit={handleCardSubmit}
        />
      </section>
    );
  }

  if (view === "new-deck" || view === "edit-deck") {
    return (
      <section className="tracker-page" aria-labelledby="flashcard-deck-title">
        <PageHeading title={deckComposer === "new" ? "New card for this session" : deckComposer === "import" ? "Import into this session" : selectedDeck ? "Edit learning session" : "Create learning session"}
          onBack={deckComposer ? () => { setDeckComposer(null); setError(null); } : returnToDashboard} />
        {error ? <p className="error-banner">{error}</p> : null}
        {deckComposer === "new" ? <FlashcardFormPanel
          form={cardForm} isSaving={isSaving} selectedCard={null}
          onChange={updateCardForm} onDelete={() => {}}
          submitLabel="Add card to session draft"
          onSubmit={event => {
            event.preventDefault();
            const card = toCreateFlashcardRequest(cardForm);
            if (!card.title || !card.question || !card.explanation) {
              setError("Enter a title, question and explanation.");
              return;
            }
            stageDeckCards([card]);
          }}
        /> : deckComposer === "import" ? <SessionJsonImport onAdd={stageDeckCards}
          remaining={maxFlashcardImportSize - newDeckCards.length} /> : <FlashcardDeckFormPanel
          flashcards={pickerCards}
          form={deckForm}
          isLoadingPicker={isLoadingPicker || pickerSearch !== debouncedPickerSearch}
          isSaving={isSaving}
          page={pickerPage}
          pageCount={pickerPageCount}
          pageSize={deckPickerPageSize}
          pickerSearch={pickerSearch}
          pickerTag={pickerTag}
          pickerTags={pickerTags}
          pickerDifficulty={pickerDifficulty}
          stagedCards={newDeckCards}
          showSelected={showDeckSelection}
          onShowSelected={setShowDeckSelection}
          selectedCards={selectedPickerCards}
          selectedDeck={selectedDeck}
          totalCount={pickerTotalCount}
          onChange={updateDeckForm}
          onDelete={handleDeleteDeck}
          onPageChange={setPickerPage}
          onPickerSearchChange={updatePickerSearch}
          onTagChange={tag => { setPickerTag(tag); setPickerPage(1); setError(null); }}
          onDifficultyChange={difficulty => { setPickerDifficulty(difficulty); setPickerPage(1); setError(null); }}
          onNewCard={() => { setCardForm(emptyFlashcardForm); setError(null); setDeckComposer("new"); }}
          onImport={() => { setError(null); setDeckComposer("import"); }}
          onRemoveStaged={id => setNewDeckCards(current => current.filter(card => card.id !== id))}
          onSelectPage={selected => {
            if (selected) setSelectedCardLookup(current => ({
              ...current, ...Object.fromEntries(pickerCards.map(card => [card.id, card]))
            }));
            const pageIds = new Set(pickerCards.map(card => card.id));
            setDeckForm(current => ({
              ...current, selectedCardIds: selected
                ? Array.from(new Set([...current.selectedCardIds, ...pageIds]))
                : current.selectedCardIds.filter(id => !pageIds.has(id))
            }));
          }}
          onRemoveSelected={removeSelectedDeckCard}
          onSubmit={handleDeckSubmit}
          onToggleCard={toggleDeckCard}
        />}
      </section>
    );
  }

  if (view === "study" && studySession) {
    const currentCard = studySession.cards[studySession.index];
    if (!currentCard) {
      return (
        <section className="tracker-page">
          <PageHeading title={studySession.deck.name} />
          {error && <p className="error-banner" role="alert">{error}</p>}
          <button className="primary-button" type="button" disabled={isSaving}
            onClick={() => void finishStudy(studySession, studySession.reviews)}>
            {isSaving ? "Finishing session..." : "Finish session"}
          </button>
        </section>
      );
    }
    if (isEditingStudyCard) {
      return (
        <section className="tracker-page">
          <PageHeading title="Edit flashcard" onBack={isSaving ? undefined : closeStudyEditor} />
          {error && <p className="error-banner" role="alert">{error}</p>}
          <FlashcardFormPanel form={cardForm} selectedCard={currentCard} isSaving={isSaving}
            onChange={updateCardForm} onSubmit={saveStudyCard} submitLabel="Save and continue" />
        </section>
      );
    }
    return (
      <StudySessionPage
        isSaving={isSaving}
        session={studySession}
        onBack={isSaving ? undefined : returnToDashboard}
        error={error}
        onEdit={editStudyCard}
        onJump={jumpToStudyCard}
        onDelete={() => void removeCurrentStudyCard(true)}
        onRemove={() => void removeCurrentStudyCard(false)}
        onEvaluate={evaluateCurrentCard}
        onFlip={() => setStudySession({ ...studySession, isFlipped: !studySession.isFlipped })}
      />
    );
  }

  return (
    <section className="flashcards-page" aria-labelledby="flashcards-title">
      <section className="flashcards-hero panel">
        <div className="flashcards-hero-copy">
          <p className="eyebrow">Flashcards</p>
          <h2 id="flashcards-title">Cards</h2>

        </div>
        <div className="flashcards-hero-actions">
          <button className="secondary-button" type="button" onClick={openNewCard}>
            <ActionIcon label="Add flashcard" />Add flashcard
          </button>
          <label className="secondary-button file-action-button">
            Batch import
            <input accept="application/json,.json" type="file" disabled={isImporting} onChange={handleFlashcardImport} />
          </label>
          <button className="secondary-button" type="button" onClick={() => setShowImportExample((isShown) => !isShown)}>
            <ActionIcon label="JSON structure" />JSON structure
          </button>
          <button className="secondary-button" type="button" onClick={openNewDeck}>
            <ActionIcon label="Create learning session" />Create learning session
          </button>
        </div>
      </section>

      {error ? <p className="error-banner">{error}</p> : null}
      {importMessage ? (
        <p className="success-banner">
          {importMessage}
          {importFileName ? ` File: ${importFileName}.` : ""}
        </p>
      ) : null}
      {showImportExample ? (
        <section className="panel flashcard-import-panel" aria-labelledby="flashcard-import-structure-title">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Batch import</p>
              <h3 id="flashcard-import-structure-title">JSON structure</h3>
            </div>
            <span className="flashcard-count-badge">max 1000 cards</span>
          </div>
          <p>For a runnable example, include a complete fenced C# block in the explanation.</p>
          <pre>
            <code>{flashcardImportExample}</code>
          </pre>
        </section>
      ) : null}
      {importDrafts.length ? (
        <FlashcardImportReviewPanel
          drafts={importDrafts}
          fileName={importFileName}
          sessionForm={importSessionForm}
          isImporting={isImporting}
          onClear={clearImportDrafts}
          onImport={() => void saveImportDrafts()}
          onRemove={removeImportDraft}
          onSessionFormChange={updateImportSessionForm}
          onUpdate={updateImportDraft}
        />
      ) : null}

      <nav className="flashcard-workspace-nav" aria-label="Flashcard workspace">
        <button type="button" className={isStudyQueue ? "primary-button" : "secondary-button"}
          aria-pressed={isStudyQueue} onClick={() => switchDashboard("study")}>Study</button>
        <button type="button" className={!isStudyQueue ? "primary-button" : "secondary-button"}
          aria-pressed={!isStudyQueue} onClick={() => switchDashboard("sessions")}>Library</button>
      </nav>

      {checkpoint && <section className="flashcard-resume panel" aria-label="Paused study session">
        <div>
          <strong>{checkpoint.deckName}</strong>
          <small>{checkpoint.reviews.length} of {checkpoint.order.length} reviewed</small>
        </div>
        <button className="primary-button" type="button" disabled={isSaving}
          onClick={() => void startStudyByDeckId(checkpoint.deckId, true)}>Continue session</button>
        <button className="secondary-button" type="button" disabled={isSaving}
          onClick={() => discardCheckpoint(checkpoint.deckId)}>Discard saved run</button>
      </section>}

      <div className="flashcard-library-tools">
        <label>
          Search sessions and flashcards
          <input type="search" value={search} placeholder="Title, tag, question or explanation"
            onChange={event => {
              setSearch(event.target.value);
              setCurrentPage(1);
              setDeckPage(1);
              setPreviewDeckId(null);
            }} />
        </label>
        {savedFilters.length > 0 && <div className="tag-filter-list" aria-label="Saved filters">
          <button type="button" onClick={() => applySharedTag("")}>All topics</button>
          {savedFilters.map(tag => <button key={tag} type="button"
            aria-pressed={(dashboardMode === "cards" ? filters.tag : deckFilters.tag) === tag}
            onClick={() => applySharedTag(tag)}>{tag}</button>)}
        </div>}
      </div>

      {isStudyQueue ? <div className="dashboard-mode-toggle" aria-label="Study queue">
        <button type="button" className={studyQueue === "due" ? "active" : ""}
          aria-pressed={studyQueue === "due"} onClick={() => { setStudyQueue("due"); setDeckPage(1); }}>
          Due reviews
        </button>
        <button type="button" className={studyQueue === "pinned" ? "active" : ""}
          aria-pressed={studyQueue === "pinned"} onClick={() => { setStudyQueue("pinned"); setDeckPage(1); }}>
          Pinned sessions
        </button>
      </div> : <div className="dashboard-mode-toggle" role="tablist" aria-label="Library results">
        <button className={dashboardMode === "sessions" ? "active" : ""} type="button" role="tab"
          aria-selected={dashboardMode === "sessions"} onClick={() => switchDashboard("sessions")}>
          Learning sessions{search.trim() && !isLoadingDecks ? ` (${deckTotalCount})` : ""}
        </button>
        <button className={dashboardMode === "cards" ? "active" : ""} type="button" role="tab"
          aria-selected={dashboardMode === "cards"} onClick={() => switchDashboard("cards")}>
          Flashcards{search.trim() && !isLoadingCards ? ` (${flashcardTotalCount})` : ""}
        </button>
      </div>}

      <div className="flashcards-dashboard-grid single-panel">
        {dashboardMode === "cards" ? (
        <section className="panel flashcard-board" aria-label="Flashcard records">
          <label className="checkbox-row">
            <input type="checkbox" checked={showArchivedCards}
              onChange={event => { setShowArchivedCards(event.target.checked); setCurrentPage(1); }} />
            Archived flashcards
          </label>
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Library</p>
              <h3>Card library</h3>
            </div>
            <span className="flashcard-count-badge">{flashcardTotalCount} total</span>
          </div>

          <div className="flashcard-filter-grid" aria-label="Flashcard filters">

            <label>
              Status
              <select
                value={filters.status}
                onChange={(event) => updateFilters({ status: event.target.value as LearningItemStatus | "" })}
              >
                <option value="">All</option>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {formatStatus(status)}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Difficulty
              <select
                value={filters.difficulty}
                onChange={(event) => updateFilters({ difficulty: event.target.value as LearningDifficulty | "" })}
              >
                <option value="">All</option>
                {difficulties.map((difficulty) => (
                  <option key={difficulty} value={difficulty}>
                    {difficulty}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Sort
              <select
                value={filters.sort}
                onChange={(event) => updateFilters({ sort: event.target.value as FlashcardSort })}
              >
                <option value="priority">Priority</option>
                <option value="last-practiced-oldest">Never / oldest practiced</option>
                <option value="last-practiced-newest">Newest practiced</option>
                <option value="created-newest">Newest created</option>
                <option value="title">Title</option>
              </select>
            </label>
          </div>

          <TagFilterPanel
            availableTags={flashcardAvailableTags}
            selectedTag={filters.tag}
            emptyLabel="No card tags match this search yet."
            onSelectTag={applySharedTag}
          />

          {isLoadingCards ? (
            <p className="empty-state">Loading flashcards...</p>
          ) : flashcards.length ? (
            <div className="flashcard-library">
              {flashcards.map((flashcard, index) => (
                <button
                  className="flashcard-record"
                  style={{ animationDelay: `${Math.min(index * 28, 220)}ms` }}
                  type="button"
                  key={flashcard.id}
                  onClick={() => openEditCard(flashcard)}
                >
                  <span className="flashcard-record-main">
                    <span className="flashcard-record-title">
                      <strong>{flashcard.title}</strong>
                      <span className={`difficulty-pill ${getDifficultyClass(flashcard.difficulty)}`}>
                        {flashcard.difficulty}
                      </span>
                    </span>
                    <small>{flashcard.source || "Personal"}</small>
                    <span className="flashcard-question-preview">{flashcard.question}</span>
                    <span className="tag-row compact">
                      {flashcard.tags.length ? flashcard.tags.map((tag) => <span key={tag}>#{tag}</span>) : <span>No tags</span>}
                    </span>
                    <span className="session-membership-row">
                      {(flashcard.learningSessions ?? []).length
                        ? (flashcard.learningSessions ?? []).slice(0, 3).map((session) => (
                            <span key={session.id}>{session.name}</span>
                          ))
                        : <span>No learning sessions</span>}
                    </span>
                  </span>
                  <span className="flashcard-record-side">
                    <span className={`status-pill ${getStatusClass(flashcard.status)}`}>{formatStatus(flashcard.status)}</span>
                    <span className="flashcard-known-meter" aria-label={`${flashcard.title} known review rate`}>
                      <span style={{ width: calculateKnownRate([flashcard]) }} />
                    </span>
                    <small>
                      {flashcard.knownReviews}/{flashcard.totalReviews} known
                    </small>
                  </span>
                </button>
              ))}
              <PaginationBar
                currentPage={currentPage}
                label="Flashcards pagination"
                pageCount={flashcardPageCount}
                totalCount={flashcardTotalCount}
                pageSize={flashcardsPageSize}
                onPageChange={setCurrentPage}
              />
            </div>
          ) : (
            <p className="empty-state">No flashcards match the current filters.</p>
          )}
        </section>
        ) : (
        <section className="panel flashcard-session-board" aria-labelledby="flashcard-decks-title">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Saved sessions</p>
              <h3 id="flashcard-decks-title">Learning sessions</h3>
            </div>
          </div>

          {!isStudyQueue && <><label className="checkbox-row">
            <input type="checkbox" checked={showArchivedDecks}
              onChange={event => { setShowArchivedDecks(event.target.checked); setDeckPage(1); }} />
            Archived learning sessions
          </label>
          <div className="session-filter-panel">

            <label>
              Sort
              <select
                value={deckFilters.sort}
                onChange={(event) => updateDeckFilters({ sort: event.target.value as LearningSessionSort })}
              >
                <option value="priority">Priority</option>
                <option value="last-practiced-oldest">Never / oldest practiced</option>
                <option value="last-practiced-newest">Newest practiced</option>
                <option value="created-newest">Newest created</option>
                <option value="name">Name</option>
                <option value="wiki">Wiki tree / article</option>
              </select>
            </label>
          </div></>}

          <details className="collapsible-filter-panel" onToggle={event => {
            if (event.currentTarget.open) setShowWikiPicker(true);
          }}>
            <summary><span>Wiki topic</span>{wikiFilter && <small>Filter active</small>}</summary>
            {showWikiPicker && <WikiTopicPicker value={wikiFilter} emptyLabel="All sessions" allowUnlinked
              onChange={id => { setWikiFilter(id); setDeckPage(1); setPreviewDeckId(null); }} />}
          </details>
          <TagFilterPanel
            availableTags={deckAvailableTags}
            selectedTag={deckFilters.tag}
            emptyLabel="No learning session tags match this search yet."
            onSelectTag={applySharedTag}
          />

          {deckFilters.tag && <button className="secondary-button" type="button"
            onClick={() => toggleSavedTag(deckFilters.tag)}>
            {savedFilters.includes(deckFilters.tag) ? "Remove saved filter" : "Save topic filter"}
          </button>}

          {isLoadingDecks ? (
            <p className="empty-state">Loading learning sessions...</p>
          ) : decks.length ? (
            <>
              <div className={previewDeck ? "flashcard-library-layout has-preview" : "flashcard-library-layout"}>
                <ul className="flashcard-session-list compact-session-list">
                  {decks.map(deck => {
                    const canContinue = checkpoints.some(item => item.deckId === deck.id);
                    return (
                    <li className="flashcard-session-card compact-session-row" key={deck.id}>
                      <button className="flashcard-session-name" type="button"
                        aria-expanded={previewDeckId === deck.id}
                        onClick={() => setPreviewDeckId(previewDeckId === deck.id ? null : deck.id)}>
                        <strong>{deck.name}</strong>
                        <small>{deck.cardCount} cards · {deck.nextReviewAt ? `Review ${formatDate(deck.nextReviewAt)}` : "Unscheduled"}
                          {pinnedIds.includes(deck.id) && " · Pinned"}</small>
                        {deck.wikiLink && <small className="session-wiki-label">Wiki · {deck.wikiLink.title}</small>}
                      </button>
                      <button className="secondary-button" type="button" disabled={isSaving || deck.isArchived || !deck.cardCount}
                        onClick={() => void startStudyByDeckId(deck.id, canContinue)}>
                        {canContinue ? "Continue" : "Start"}
                      </button>
                      <details className="session-row-menu">
                        <summary aria-label={`Actions for ${deck.name}`}>···</summary>
                        <div>
                          <label className="checkbox-row">
                            <input checked={sessionShuffleModes[deck.id] ?? true} type="checkbox"
                              onChange={event => setSessionShuffleModes(current => ({ ...current, [deck.id]: event.target.checked }))} />
                            <span>Shuffle</span>
                          </label>
                          {!deck.isArchived && <button className="secondary-button" type="button"
                            onClick={() => togglePin(deck.id)}>{pinnedIds.includes(deck.id) ? "Unpin" : "Pin session"}</button>}
                          <button className="secondary-button" type="button"
                            disabled={isSaving || deck.isArchived || !deck.cardCount || !hasMissedDeckReviews(deck)}
                            onClick={() => void startMissedStudy(deck)}>Review missed</button>
                          <button className="secondary-button" type="button" disabled={isSaving}
                            onClick={() => void openEditDeck(deck)}>Edit</button>
                          <button className="secondary-button" type="button" disabled={isSaving}
                            onClick={() => void toggleArchive(deck, "deck")}>
                            {deck.isArchived ? "Restore session" : "Archive session"}
                          </button>
                        </div>
                      </details>
                      {previewDeckId === deck.id && <div className="session-preview-inline"><SessionPreview deck={deck} onOpenWiki={props.onOpenWiki} /></div>}
                    </li>
                    );
                  })}
                </ul>
                {previewDeck && <div className="session-preview-desktop"><SessionPreview deck={previewDeck} onOpenWiki={props.onOpenWiki} /></div>}
              </div>
              <PaginationBar
                currentPage={deckPage}
                label="Learning sessions pagination"
                pageCount={deckPageCount}
                totalCount={deckTotalCount}
                pageSize={decksPageSize}
                onPageChange={setDeckPage}
              />
            </>
          ) : isStudyQueue ? (
            <p className="empty-state">{studyQueue === "due" ? "No sessions due for these filters." : "Pin sessions from your library to see them here."}</p>
          ) : flashcardTotalCount ? (
            <p className="empty-state">No saved learning sessions match the current search.</p>
          ) : (
            <p className="empty-state">Create flashcards before saving a learning session.</p>
          )}
        </section>
        )}
      </div>
    </section>
  );
}

/**
 * Props accepted by the page heading.
 */
interface PageHeadingProps {
  /** Heading text. */
  title: string;
  /** Returns to the dashboard. */
  onBack?: () => void;
}

/**
 * Props accepted by the collapsible tag filter.
 */
interface TagFilterPanelProps {
  /** Tags available for the current server-backed search. */
  availableTags: string[];
  /** Currently selected tag. */
  selectedTag: string;
  /** Text shown when no tags are available. */
  emptyLabel: string;
  /** Selects a tag value. */
  onSelectTag: (tag: string) => void;
}

/**
 * Renders collapsible hashtag filters.
 *
 * @param props - Component props.
 * @returns A collapsible tag filter panel.
 */
function TagFilterPanel(props: TagFilterPanelProps) {
  return (
    <details className="collapsible-filter-panel">
      <summary>
        <span>Hashtags</span>
        {props.selectedTag ? <strong>#{props.selectedTag}</strong> : <small>{props.availableTags.length} available</small>}
      </summary>
      {props.availableTags.length ? (
        <div className="tag-filter-list" aria-label="Tag filters">
          <button
            className={!props.selectedTag ? "active" : ""}
            type="button"
            onClick={() => props.onSelectTag("")}
          >
            All tags
          </button>
          {props.availableTags.map((tag) => (
            <button
              className={props.selectedTag === tag ? "active" : ""}
              type="button"
              key={tag}
              onClick={() => props.onSelectTag(tag)}
            >
              #{tag}
            </button>
          ))}
        </div>
      ) : (
        <p className="empty-state compact-empty">{props.emptyLabel}</p>
      )}
    </details>
  );
}

/**
 * Renders a page heading with a back action.
 *
 * @param props - Component props.
 * @returns A page heading.
 */
function PageHeading(props: PageHeadingProps) {
  return (
    <div className="section-heading">
      <div>
        <p className="eyebrow">Flashcards</p>
        <h2>{props.title}</h2>
      </div>
      {props.onBack && <button className="secondary-button" type="button" onClick={props.onBack}>
        <ActionIcon label="Back" />Back
      </button>}
    </div>
  );
}

function SessionPreview({ deck, onOpenWiki }: {
  deck: FlashcardDeckSummary;
  onOpenWiki?: (id: string) => void;
}) {
  const link = deck.wikiLink;
  return <section className="panel session-preview" aria-label={`Preview of ${deck.name}`}>
    <h4>{deck.name}</h4>
    {deck.description && <p>{deck.description}</p>}
    {link && onOpenWiki && <button className="text-button" type="button" onClick={() => onOpenWiki(link.id)}>
      Open Wiki topic: {link.title}
    </button>}
    <div className="tag-row compact">{deck.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>
    <p>{deck.totalRuns} runs · {deck.knownReviews}/{deck.totalReviews} known</p>
    <small>Last practiced {deck.lastPracticedAt ? formatDate(deck.lastPracticedAt) : "never"}</small>
  </section>;
}

/**
 * Props accepted by the flashcard import review panel.
 */
interface FlashcardImportReviewPanelProps {
  /** Imported flashcards waiting for review. */
  drafts: FlashcardImportDraft[];
  /** Source file name. */
  fileName: string | null;
  /** Whether the import is being saved. */
  isImporting: boolean;
  /** Saved learning session options for this import. */
  sessionForm: FlashcardImportSessionForm;
  /** Clears the review queue. */
  onClear: () => void;
  /** Saves all reviewed flashcards. */
  onImport: () => void;
  /** Removes one draft. */
  onRemove: (draftId: string) => void;
  /** Updates one import saved learning session option. */
  onSessionFormChange: <K extends keyof FlashcardImportSessionForm>(
    key: K,
    value: FlashcardImportSessionForm[K]
  ) => void;
  /** Updates one draft field. */
  onUpdate: <K extends keyof FlashcardForm>(draftId: string, key: K, value: FlashcardForm[K]) => void;
}

/**
 * Renders editable flashcards parsed from a JSON file before saving them.
 *
 * @param props - Component props.
 * @returns The import review panel.
 */
function FlashcardImportReviewPanel(props: FlashcardImportReviewPanelProps) {
  return (
    <section className="panel flashcard-import-review" aria-labelledby="flashcard-import-review-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Review import</p>
          <h3 id="flashcard-import-review-title">{formatCardCount(props.drafts.length)} ready</h3>
        </div>
        <span className="flashcard-count-badge">{props.fileName ?? "JSON file"}</span>
      </div>

      <div className="flashcard-import-review-actions">
        <button className="primary-button" type="button" disabled={props.isImporting} onClick={props.onImport}>
          {props.isImporting ? "Importing..." : "Import reviewed flashcards"}
        </button>
        <button className="secondary-button" type="button" disabled={props.isImporting} onClick={props.onClear}>
          <ActionIcon label="Clear import" />Clear import
        </button>
      </div>

      <div className="flashcard-import-session-options">
        <label className="checkbox-row">
          <input
            checked={props.sessionForm.createLearningSessions}
            type="checkbox"
            disabled={props.isImporting}
            onChange={(event) => props.onSessionFormChange("createLearningSessions", event.target.checked)}
          />
          <span>Create learning session from this import</span>
        </label>

        {props.sessionForm.createLearningSessions ? (
          <div className="form-grid two-columns">
            <label>
              Session name
              <input
                value={props.sessionForm.learningSessionName}
                disabled={props.isImporting}
                onChange={(event) => props.onSessionFormChange("learningSessionName", event.target.value)}
                placeholder="Imported flashcards"
              />
            </label>

            <label>
              Cards per session
              <input
                min="1"
                max="200"
                type="number"
                value={props.sessionForm.learningSessionSize}
                disabled={props.isImporting}
                onChange={(event) => props.onSessionFormChange("learningSessionSize", event.target.value)}
              />
            </label>
          </div>
        ) : null}
      </div>

      <div className="flashcard-import-draft-list">
        {props.drafts.map((draft, index) => (
          <article className="flashcard-import-draft" key={draft.id}>
            <div className="flashcard-import-draft-heading">
              <strong>
                {index + 1}. {draft.title || "Untitled flashcard"}
              </strong>
              <button
                className="danger-button"
                type="button"
                disabled={props.isImporting}
                onClick={() => props.onRemove(draft.id)}
              >
                <ActionIcon label="Remove" />Remove
              </button>
            </div>

            <div className="form-grid two-columns">
              <label>
                Title
                <input
                  value={draft.title}
                  onChange={(event) => props.onUpdate(draft.id, "title", event.target.value)}
                  placeholder="Flashcard title"
                />
              </label>

              <label>
                Difficulty
                <select
                  value={draft.difficulty}
                  onChange={(event) => props.onUpdate(draft.id, "difficulty", event.target.value as LearningDifficulty)}
                >
                  {difficulties.map((difficulty) => (
                    <option key={difficulty} value={difficulty}>
                      {difficulty}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label>
              Question
              <textarea
                className="medium-textarea expanding-textarea"
                value={draft.question}
                onChange={(event) => props.onUpdate(draft.id, "question", event.target.value)}
                placeholder="Question shown on the front side"
              />
            </label>

            <label>
              Explanation
              <textarea
                className="medium-textarea expanding-textarea"
                value={draft.explanation}
                onChange={(event) => props.onUpdate(draft.id, "explanation", event.target.value)}
                placeholder="Explanation shown after flipping"
              />
            </label>

            <div className="form-grid two-columns">
              <label>
                Source
                <input
                  value={draft.source}
                  onChange={(event) => props.onUpdate(draft.id, "source", event.target.value)}
                  placeholder="Book, course, article..."
                />
              </label>

              <label>
                Tags
                <input
                  value={draft.tagsText}
                  onChange={(event) => props.onUpdate(draft.id, "tagsText", event.target.value)}
                  placeholder="tag-one, tag-two"
                />
              </label>
            </div>

            <label>
              Description
              <textarea
                className="medium-textarea expanding-textarea"
                value={draft.description}
                onChange={(event) => props.onUpdate(draft.id, "description", event.target.value)}
                placeholder="Optional short dashboard reminder"
              />
            </label>
          </article>
        ))}
      </div>
    </section>
  );
}

/**
 * Props accepted by the flashcard form panel.
 */
interface FlashcardFormPanelProps {
  submitLabel?: string;
  /** Editable flashcard form. */
  form: FlashcardForm;
  /** Whether a save operation is running. */
  isSaving: boolean;
  /** Existing selected flashcard when editing. */
  selectedCard: Flashcard | null;
  /** Updates one form field. */
  onChange: <K extends keyof FlashcardForm>(key: K, value: FlashcardForm[K]) => void;
  /** Deletes the selected flashcard. */
  onDelete?: () => void;
  /** Saves the form. */
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

/**
 * Renders the flashcard editor form.
 *
 * @param props - Component props.
 * @returns The flashcard editor panel.
 */
function FlashcardFormPanel(props: FlashcardFormPanelProps) {
  return (
    <form className="panel flashcard-form" onSubmit={props.onSubmit}>
      <label>
        Title
        <input
          value={props.form.title}
          onChange={(event) => props.onChange("title", event.target.value)}
          placeholder="CAP theorem"
        />
      </label>

      <label>
        Question
        <textarea
          className="large-textarea expanding-textarea"
          value={props.form.question}
          onChange={(event) => props.onChange("question", event.target.value)}
          placeholder="What does CAP theorem say?"
        />
      </label>

      <label>
        Explanation
        <textarea
          className="large-textarea expanding-textarea"
          value={props.form.explanation}
          onChange={(event) => props.onChange("explanation", event.target.value)}
          placeholder="A distributed system can provide at most two of consistency, availability, and partition tolerance."
        />
      </label>

      <div className="form-grid two-columns">
        <label>
          Source
          <input
            value={props.form.source}
            onChange={(event) => props.onChange("source", event.target.value)}
            placeholder="System Design"
          />
        </label>

        <label>
          Difficulty
          <select
            value={props.form.difficulty}
            onChange={(event) => props.onChange("difficulty", event.target.value as LearningDifficulty)}
          >
            {difficulties.map((difficulty) => (
              <option key={difficulty} value={difficulty}>
                {difficulty}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label>
        Tags
        <input
          value={props.form.tagsText}
          onChange={(event) => props.onChange("tagsText", event.target.value)}
          placeholder="system-design, distributed-systems"
        />
      </label>

      <label>
        Description
        <textarea
          className="medium-textarea expanding-textarea"
          value={props.form.description}
          onChange={(event) => props.onChange("description", event.target.value)}
          placeholder="Short reminder for future review."
        />
      </label>

      <div className="editor-actions">
        <button className="primary-button" type="submit" disabled={props.isSaving}>
          {props.isSaving ? "Saving..." : props.submitLabel ?? "Save flashcard"}
        </button>
        {props.selectedCard && props.onDelete ? (
          <button className="danger-button" type="button" onClick={props.onDelete} disabled={props.isSaving}>
            <ActionIcon label="Delete" />Delete
          </button>
        ) : null}
      </div>
    </form>
  );
}

/**
 * Props accepted by the saved flashcard deck form panel.
 */
interface FlashcardDeckFormPanelProps {
  showSelected: boolean;
  onShowSelected: (show: boolean) => void;
  pickerTag: string;
  pickerTags: string[];
  pickerDifficulty: LearningDifficulty | "";
  stagedCards: { id: number; card: CreateFlashcardRequest }[];
  onTagChange: (tag: string) => void;
  onDifficultyChange: (difficulty: LearningDifficulty | "") => void;
  onNewCard: () => void;
  onImport: () => void;
  onRemoveStaged: (id: number) => void;
  onSelectPage: (selected: boolean) => void;
  /** Available flashcards on the current picker page. */
  flashcards: Flashcard[];
  /** Editable deck form. */
  form: FlashcardDeckForm;
  /** Whether picker data is being loaded. */
  isLoadingPicker: boolean;
  /** Whether a save operation is running. */
  isSaving: boolean;
  /** Current picker page. */
  page: number;
  /** Total picker page count. */
  pageCount: number;
  /** Picker page size. */
  pageSize: number;
  /** Current picker search value. */
  pickerSearch: string;
  /** Selected card records known to the client. */
  selectedCards: Flashcard[];
  /** Existing selected deck when editing. */
  selectedDeck: FlashcardDeck | null;
  /** Total matching picker card count. */
  totalCount: number;
  /** Updates one form field. */
  onChange: <K extends keyof FlashcardDeckForm>(key: K, value: FlashcardDeckForm[K]) => void;
  /** Deletes the selected saved learning session. */
  onDelete: () => void;
  /** Updates the picker page. */
  onPageChange: (page: number) => void;
  /** Updates the picker search. */
  onPickerSearchChange: (value: string) => void;
  /** Removes a selected card. */
  onRemoveSelected: (flashcardId: string) => void;
  /** Saves the deck. */
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  /** Toggles one flashcard in the saved session. */
  onToggleCard: (flashcard: Flashcard, isSelected: boolean) => void;
}

/**
 * Renders the saved learning session form.
 *
 * @param props - Component props.
 * @returns The saved session form.
 */
function FlashcardDeckFormPanel(props: FlashcardDeckFormPanelProps) {
  const [wikiPickerOpened, setWikiPickerOpened] = useState(false);
  const [selectedSearch, setSelectedSearch] = useState("");
  const [selectedPage, setSelectedPage] = useState(1);
  const selectedIds = new Set(props.form.selectedCardIds);
  const totalSelected = selectedIds.size + props.stagedCards.length;
  const selectedRows = useMemo(() => [
    ...props.stagedCards.map(({ id, card }) => ({ id: `draft-${id}`, title: card.title, tags: card.tags,
      newCard: true, remove: () => props.onRemoveStaged(id) })),
    ...props.selectedCards.map(card => ({ id: card.id, title: card.title, tags: card.tags,
      newCard: false, remove: () => props.onRemoveSelected(card.id) }))
  ].filter(card => [card.title, ...card.tags].join(" ").toLowerCase().includes(selectedSearch.trim().toLowerCase())),
  [props.stagedCards, props.selectedCards, props.onRemoveStaged, props.onRemoveSelected, selectedSearch]);
  const selectedPageCount = Math.max(1, Math.ceil(selectedRows.length / props.pageSize));
  const visibleSelectedPage = Math.min(selectedPage, selectedPageCount);
  const allOnPageSelected = props.flashcards.every(card => selectedIds.has(card.id));
  const stillSearching = props.isLoadingPicker;
  function keepSearching(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
  }

  return (
    <form className="panel flashcard-form" onSubmit={props.onSubmit}>
      <label>
        Session name
        <input
          value={props.form.name}
          onChange={(event) => props.onChange("name", event.target.value)}
          placeholder="System Design fundamentals"
        />
      </label>

      <label>
        Description
        <textarea
          className="medium-textarea expanding-textarea"
          value={props.form.description}
          onChange={(event) => props.onChange("description", event.target.value)}
          placeholder="What this saved session should drill."
        />
      </label>

      <details className="collapsible-filter-panel" onToggle={event => {
        if (event.currentTarget.open) setWikiPickerOpened(true);
      }}>
        <summary><span>Linked Wiki topic</span><small>{props.form.wikiPageId
          ? props.form.wikiPageId === props.selectedDeck?.wikiLink?.id ? props.selectedDeck.wikiLink.title : "Topic selected"
          : "Optional"}</small></summary>
        {wikiPickerOpened && <WikiTopicPicker value={props.form.wikiPageId} currentTitle={props.selectedDeck?.wikiLink?.title}
          emptyLabel="No Wiki link" onChange={id => props.onChange("wikiPageId", id)} />}
      </details>

      <fieldset className="flashcard-selection">
        <legend>Flashcards</legend>
        <div className="session-card-actions">
          <div className="session-card-tabs" role="group" aria-label="Session card views">
            <button type="button" className="secondary-button" aria-pressed={!props.showSelected} onClick={() => props.onShowSelected(false)}>Browse library</button>
            <button type="button" className="secondary-button" aria-pressed={props.showSelected} onClick={() => props.onShowSelected(true)}>Selected ({totalSelected})</button>
          </div>
          <div className="session-card-tabs">
            <button type="button" className="secondary-button" onClick={props.onNewCard} disabled={props.isSaving || props.stagedCards.length >= maxFlashcardImportSize}>New card</button>
            <button type="button" className="secondary-button" onClick={props.onImport} disabled={props.isSaving || props.stagedCards.length >= maxFlashcardImportSize}>Import JSON</button>
          </div>
        </div>
        {props.showSelected ? <>
          <label>Search selected cards
            <input type="search" value={selectedSearch} onKeyDown={keepSearching}
              onChange={event => { setSelectedSearch(event.target.value); setSelectedPage(1); }} />
          </label>
          {selectedRows.length ? <>
            <ul className="session-card-selection">
              {selectedRows.slice((visibleSelectedPage - 1) * props.pageSize, visibleSelectedPage * props.pageSize).map(card =>
                <li key={card.id}><div><strong>{card.title}</strong>{card.newCard && <small>New · saved with session</small>}</div>
                  <button type="button" className="secondary-button compact-button" disabled={props.isSaving} aria-label={`Remove ${card.title} from selection`} onClick={card.remove}>Remove</button>
                </li>)}
            </ul>
            <PaginationBar currentPage={visibleSelectedPage} label="Selected cards pagination" pageCount={selectedPageCount}
              totalCount={selectedRows.length} pageSize={props.pageSize} onPageChange={setSelectedPage} />
          </> : <p className="empty-state">{totalSelected ? "No selected cards match this search." : "Choose cards from the library or add new cards."}</p>}
        </> : <>
        <div className="card-picker-toolbar">
          <label>
            Search flashcards
            <input
              type="search"
              onKeyDown={keepSearching}
              value={props.pickerSearch}
              onChange={(event) => props.onPickerSearchChange(event.target.value)}
              placeholder="title, question, source, tag..."
            />
          </label>
          <label>Tag
            <select value={props.pickerTag} onChange={event => props.onTagChange(event.target.value)}>
              <option value="">All tags</option>
              {Array.from(new Set([...props.pickerTags, ...(props.pickerTag ? [props.pickerTag] : [])])).map(tag => <option key={tag}>{tag}</option>)}
            </select>
          </label>
          <label>Difficulty
            <select value={props.pickerDifficulty} onChange={event => props.onDifficultyChange(event.target.value as LearningDifficulty | "")}>
              <option value="">Any difficulty</option>
              {difficulties.map(difficulty => <option key={difficulty}>{difficulty}</option>)}
            </select>
          </label>
        </div>
        {stillSearching ? (
          <p className="empty-state">Loading flashcards...</p>
        ) : props.flashcards.length ? (
          <div className="flashcard-picker-list">
            <div className="session-card-actions">
              <span role="status">{props.totalCount} matching cards</span>
              <button type="button" className="secondary-button compact-button" disabled={props.isSaving}
                onClick={() => props.onSelectPage(!allOnPageSelected)}>{allOnPageSelected ? "Clear this page" : "Select this page"}</button>
            </div>
            {props.flashcards.map((flashcard) => (
              <label className="checkbox-row picker-row" key={flashcard.id}>
                <input
                  checked={selectedIds.has(flashcard.id)}
                  disabled={props.isSaving}
                  type="checkbox"
                  onChange={(event) => props.onToggleCard(flashcard, event.target.checked)}
                />
                <span>
                  <strong>{flashcard.title}</strong>
                  <small className="session-card-question">{flashcard.question}</small>
                  <small>
                    {flashcard.source || "Personal"} · {flashcard.tags.map((tag) => `#${tag}`).join(" ")}
                  </small>
                  <small>{formatFlashcardPickerMeta(flashcard)}</small>
                </span>
              </label>
            ))}
            <PaginationBar
              currentPage={props.page}
              label="Flashcard picker pagination"
              pageCount={props.pageCount}
              totalCount={props.totalCount}
              pageSize={props.pageSize}
              onPageChange={props.onPageChange}
            />
          </div>
        ) : (
          <p className="empty-state">No flashcards match this search.</p>
        )}
        </>}
      </fieldset>

      <div className="editor-actions">
        <button className="primary-button" type="submit" disabled={props.isSaving || !totalSelected || !props.form.name.trim()}>
          {props.isSaving ? "Saving..." : "Save learning session"}
        </button>
        {props.selectedDeck ? (
          <div className="delete-session-options">
            <label className="checkbox-row">
              <input
                checked={props.form.deleteCardsWithSession}
                type="checkbox"
                onChange={(event) => props.onChange("deleteCardsWithSession", event.target.checked)}
              />
              <span>Also delete the flashcards in this session</span>
            </label>
            <button className="danger-button" type="button" onClick={props.onDelete} disabled={props.isSaving}>
              <ActionIcon label="Delete" />Delete
            </button>
          </div>
        ) : null}
      </div>
    </form>
  );
}

function SessionJsonImport({ onAdd, remaining }: {
  onAdd: (cards: CreateFlashcardRequest[]) => void; remaining: number;
}) {
  const [contents, setContents] = useState("");
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<CreateFlashcardRequest[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  function review(json: string) {
    setError("");
    setPreview([]);
    try {
      const { flashcards } = parseFlashcardImport(json);
      if (flashcards.length > remaining) throw new Error(`You can add ${remaining} more new cards in this save.`);
      setPreview(flashcards);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to read flashcards.");
    }
  }
  return <section className="panel flashcard-form" aria-label="Import cards into session">
    <label>Choose a JSON file
      <input type="file" accept=".json,application/json" disabled={loading} onChange={async event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        setLoading(true);
        setFileName(file.name);
        setContents("");
        setPreview([]);
        setError("");
        try { review(await file.text()); }
        catch { setError("Unable to read the JSON file."); }
        finally { setLoading(false); }
      }} />
    </label>
    <label>Or paste JSON
      <textarea className="medium-textarea" value={contents} disabled={loading} onChange={event => {
        setContents(event.target.value); setFileName(""); setPreview([]); setError("");
      }} />
    </label>
    <button className="secondary-button" type="button" disabled={!contents.trim() || loading} onClick={() => review(contents)}>Review pasted JSON</button>
    <details className="session-import-format">
      <summary>JSON structure</summary>
      <pre><code>{flashcardImportExample}</code></pre>
    </details>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {preview.length > 0 && <div>
      <p role="status">{formatCardCount(preview.length)} ready to add{fileName ? ` from ${fileName}` : ""}.</p>
      <ul className="session-import-preview">{preview.map((card, index) => <li key={index}>{card.title}</li>)}</ul>
      <button className="primary-button" type="button" onClick={() => onAdd(preview)}>Add to session draft</button>
    </div>}
  </section>;
}

/**
 * Props accepted by the study session page.
 */
interface StudySessionPageProps {
  error: string | null;
  onEdit: (card: Flashcard) => void;
  onJump: (index: number) => void;
  onDelete: () => void;
  onRemove: () => void;
  /** Active study session. */
  session: StudySession;
  /** Whether review results are being saved. */
  isSaving: boolean;
  /** Returns to the dashboard. */
  onBack?: () => void;
  /** Flips the current flashcard. */
  onFlip: () => void;
  /** Evaluates the current card. */
  onEvaluate: (knewAnswer: boolean) => void;
}

/**
 * Renders the active flashcard learning session.
 *
 * @param props - Component props.
 * @returns The study session page.
 */
function StudySessionPage(props: StudySessionPageProps) {
  const [queueOpen, setQueueOpen] = useState(false);
  const card = props.session.cards[props.session.index];
  const progress = (props.session.reviews.length / props.session.cards.length) * 100;
  const knownCount = props.session.reviews.filter((review) => review.knewAnswer).length;

  return (
    <section className="flashcard-study-shell" aria-labelledby="flashcard-study-title">
      <div className="flashcard-study-topbar">
        <PageHeading title={props.session.deck.name} onBack={props.onBack} />
        <div className="study-progress" aria-label="Study progress">
          <span style={{ width: `${progress}%` }} />
        </div>
      </div>

      {props.error && <p className="error-banner" role="alert">{props.error}</p>}
      <div className="flashcard-study-layout">
      <aside className="panel study-question-sidebar" aria-label="Session questions">
        <h3>Questions</h3>
        <button className="secondary-button study-question-toggle" type="button" aria-controls="study-question-list"
          aria-expanded={queueOpen} onClick={() => setQueueOpen(open => !open)}>
          Questions · {props.session.index + 1}/{props.session.cards.length}
        </button>
        <ol id="study-question-list" className={queueOpen ? "study-question-list is-open" : "study-question-list"}>
          {props.session.cards.map((item, index) => {
            const review = props.session.reviews.find(result => result.flashcardId === item.id);
            return <li key={item.id}>
              <button type="button" aria-current={index === props.session.index ? "step" : undefined}
                disabled={props.isSaving}
                onClick={() => { props.onJump(index); setQueueOpen(false); }}>
                <span>{index + 1}. {item.title}</span>
                {review && <small>{review.knewAnswer ? "Known" : "Missed"}</small>}
              </button>
            </li>;
          })}
        </ol>
      </aside>
      <section className="panel flashcard-study-panel">
        <div className="flashcard-study-meta">
          <div>
            <p className="eyebrow">
              Card {props.session.index + 1}/{props.session.cards.length} ·{" "}
              {props.session.isShuffled ? "Shuffled" : "In order"}
            </p>
            <h3 id="flashcard-study-title">{card.title}</h3>
          </div>
          <div className="study-score-strip" aria-label="Current session score">
            <span>{knownCount} known</span>
            <span>{props.session.reviews.length - knownCount} missed</span>
            <span>{Math.round(progress)}%</span>
          </div>
        </div>

        <div className="flashcard-reading">
          <section aria-label="Question">
            <h4>Question</h4>
            <FlashcardText text={card.question} />
          </section>
          {props.session.isFlipped && <section id="flashcard-answer" className="flashcard-reading-answer" aria-label="Answer">
            <h4>Answer</h4>
            <FlashcardText text={card.explanation} />
            <div className="flashcard-reading-examples">
              <FlashcardPlaygroundLinks text={`${card.question}\n\n${card.explanation}`} />
            </div>
          </section>}
        </div>

        <div className="flashcard-review-actions">
          <button className={props.session.isFlipped ? "secondary-button" : "primary-button"} type="button"
            aria-expanded={props.session.isFlipped} aria-controls={props.session.isFlipped ? "flashcard-answer" : undefined} onClick={props.onFlip}>
            {props.session.isFlipped ? "Hide answer" : "Show answer"}
          </button>
          {props.session.isFlipped && <><button
            className="danger-button"
            type="button"
            disabled={props.isSaving}
            onClick={() => props.onEvaluate(false)}
          >
            <ActionIcon label="Did not know" />Did not know
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={props.isSaving}
            onClick={() => props.onEvaluate(true)}
          >
            <ActionIcon label="Knew it" />Knew it
          </button></>}
          <button className="secondary-button" type="button" disabled={props.isSaving} onClick={props.onRemove}>
            Remove from session
          </button>
          <button className="secondary-button" type="button" disabled={props.isSaving} onClick={() => props.onEdit(card)}>
            Edit flashcard
          </button>
          <button className="danger-button" type="button" disabled={props.isSaving} onClick={props.onDelete}>
            Delete permanently
          </button>
        </div>
      </section>
      </div>
    </section>
  );
}

/**
 * Creates a flashcard form from an existing flashcard.
 *
 * @param flashcard - Existing flashcard.
 * @returns Editable flashcard form.
 */
function createFlashcardForm(flashcard: Flashcard): FlashcardForm {
  return {
    title: flashcard.title,
    question: flashcard.question,
    explanation: flashcard.explanation,
    source: flashcard.source ?? "",
    description: flashcard.description ?? "",
    difficulty: flashcard.difficulty,
    tagsText: flashcard.tags.join(", ")
  };
}

/**
 * Creates a saved learning session form from an existing deck.
 *
 * @param deck - Existing saved learning session.
 * @returns Editable saved learning session form.
 */
function createFlashcardDeckForm(deck: FlashcardDeck): FlashcardDeckForm {
  return {
    name: deck.name,
    wikiPageId: deck.wikiLink?.id ?? "",
    description: deck.description ?? "",
    defaultSessionSize: String(deck.defaultSessionSize || 25),
    selectedCardIds: deck.cards.map((card) => card.id),
    deleteCardsWithSession: false
  };
}

/**
 * Converts the flashcard form into a create request.
 *
 * @param form - Editable flashcard form.
 * @returns Flashcard create request.
 */
function toCreateFlashcardRequest(form: FlashcardForm): CreateFlashcardRequest {
  return {
    title: form.title.trim(),
    question: form.question.trim(),
    explanation: form.explanation.trim(),
    source: form.source.trim(),
    description: form.description.trim(),
    difficulty: form.difficulty,
    tags: parseTags(form.tagsText)
  };
}

/**
 * Converts the flashcard form into an update request.
 *
 * @param form - Editable flashcard form.
 * @param flashcard - Existing flashcard.
 * @returns Flashcard update request.
 */
function toUpdateFlashcardRequest(form: FlashcardForm, flashcard: Flashcard): UpdateFlashcardRequest {
  return {
    ...toCreateFlashcardRequest(form),
    status: flashcard.status,
    confidence: flashcard.confidence
  };
}

/**
 * Creates an editable import draft from a normalized flashcard request.
 *
 * @param flashcard - Normalized imported flashcard.
 * @param index - Zero-based import index.
 * @returns Editable import draft.
 */
function createImportDraft(flashcard: CreateFlashcardRequest, index: number): FlashcardImportDraft {
  return {
    id: `import-${Date.now()}-${index}`,
    title: flashcard.title,
    question: flashcard.question,
    explanation: flashcard.explanation,
    source: flashcard.source ?? "",
    description: flashcard.description ?? "",
    difficulty: flashcard.difficulty,
    tagsText: flashcard.tags.join(", ")
  };
}

/**
 * Converts the saved learning session form into an API request.
 *
 * @param form - Editable saved learning session form.
 * @returns Saved learning session request.
 */
function toSaveFlashcardDeckRequest(form: FlashcardDeckForm, newFlashcards: CreateFlashcardRequest[], previous: FlashcardDeck | null) {
  const defaultSessionSize = Number(form.defaultSessionSize);

  return {
    name: form.name.trim(),
    description: form.description.trim(),
    defaultSessionSize: Number.isFinite(defaultSessionSize) ? defaultSessionSize : 25,
    flashcardIds: form.selectedCardIds,
    ...(form.wikiPageId ? { wikiPageId: form.wikiPageId } : previous?.wikiLink ? { unlinkWikiPage: true } : {}),
    ...(newFlashcards.length ? { newFlashcards } : {})
  };
}

/**
 * Converts import saved learning session options into an API request patch.
 *
 * @param form - Import saved learning session options.
 * @returns Import request session fields.
 */
function toImportLearningSessionRequest(form: FlashcardImportSessionForm) {
  const sessionSize = Number(form.learningSessionSize);

  return {
    createLearningSessions: form.createLearningSessions,
    learningSessionName: form.learningSessionName.trim(),
    learningSessionSize: Number.isFinite(sessionSize) ? sessionSize : 50
  };
}

/**
 * Parses a flashcard batch import file.
 *
 * @param contents - Raw JSON file contents.
 * @returns A normalized batch import request.
 */
function parseFlashcardImport(contents: string): ImportFlashcardBatchRequest {
  let parsed: unknown;

  try {
    parsed = JSON.parse(contents);
  } catch {
    throw new Error("Import file must contain valid JSON.");
  }

  const rawCards = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.flashcards)
      ? parsed.flashcards
      : null;

  if (!rawCards) {
    throw new Error("JSON must be an array of flashcards or an object with a flashcards array.");
  }

  if (rawCards.length === 0) {
    throw new Error("Import file must include at least one flashcard.");
  }

  return {
    flashcards: rawCards.map((card, index) => normalizeImportedFlashcard(card, index + 1))
  };
}

/**
 * Normalizes one imported flashcard.
 *
 * @param value - Raw parsed JSON value.
 * @param index - One-based item index.
 * @returns A create-flashcard request.
 */
function normalizeImportedFlashcard(value: unknown, index: number): CreateFlashcardRequest {
  if (!isRecord(value)) {
    throw new Error(`Flashcard ${index} must be a JSON object.`);
  }

  return {
    title: readRequiredImportString(value, "title", index),
    question: readRequiredImportString(value, "question", index),
    explanation: readRequiredImportString(value, "explanation", index),
    source: readOptionalImportString(value.source),
    description: readOptionalImportString(value.description),
    difficulty: readImportDifficulty(value.difficulty, index),
    tags: readImportTags(value.tags, index)
  };
}

/**
 * Reads a required string from an imported flashcard.
 *
 * @param value - Imported flashcard object.
 * @param field - Field name to read.
 * @param index - One-based item index.
 * @returns The trimmed string value.
 */
function readRequiredImportString(value: Record<string, unknown>, field: string, index: number) {
  const fieldValue = value[field];

  if (typeof fieldValue !== "string" || !fieldValue.trim()) {
    throw new Error(`Flashcard ${index} requires a non-empty ${field} field.`);
  }

  return fieldValue.trim();
}

/**
 * Reads an optional string from an imported flashcard.
 *
 * @param value - Imported value.
 * @returns The trimmed string or an empty string.
 */
function readOptionalImportString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Reads the difficulty from an imported flashcard.
 *
 * @param value - Imported difficulty value.
 * @param index - One-based item index.
 * @returns The normalized difficulty.
 */
function readImportDifficulty(value: unknown, index: number): LearningDifficulty {
  if (value === undefined || value === null || value === "") {
    return "Unknown";
  }

  if (typeof value === "string" && difficulties.includes(value as LearningDifficulty)) {
    return value as LearningDifficulty;
  }

  throw new Error(`Flashcard ${index} difficulty must be Unknown, Easy, Medium, or Hard.`);
}

/**
 * Reads tags from an imported flashcard.
 *
 * @param value - Imported tag value.
 * @param index - One-based item index.
 * @returns The normalized tag names.
 */
function readImportTags(value: unknown, index: number) {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value) || value.some((tag) => typeof tag !== "string")) {
    throw new Error(`Flashcard ${index} tags must be an array of strings.`);
  }

  return value.map((tag) => tag.trim()).filter(Boolean);
}

/**
 * Returns whether a parsed JSON value is an object.
 *
 * @param value - Parsed JSON value.
 * @returns True when the value is a record.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Formats a batch import result message.
 *
 * @param importedCount - Number of imported cards.
 * @returns A friendly import message.
 */
function formatImportMessage(importedCount: number, createdLearningSessionCount: number) {
  const sessionMessage =
    createdLearningSessionCount === 0
      ? ""
      : ` Created ${createdLearningSessionCount === 1 ? "1 learning session" : `${createdLearningSessionCount} learning sessions`}.`;

  return `Imported ${formatCardCount(importedCount)}.${sessionMessage}`;
}

/**
 * Formats a flashcard count.
 *
 * @param count - Number of flashcards.
 * @returns Human-readable flashcard count.
 */
function formatCardCount(count: number) {
  return count === 1 ? "1 flashcard" : `${count} flashcards`;
}

/**
 * Selects a subset for one study run.
 *
 * @param cards - Available deck cards.
 * @param isShuffled - Whether the selected cards should be randomized.
 * @returns Selected cards for this run.
 */
function selectStudyCards(cards: Flashcard[], isShuffled: boolean) {
  return isShuffled ? shuffleFlashcards(cards) : [...cards];
}

/**
 * Creates a default saved learning session name from an import file name.
 *
 * @param fileName - Selected import file name.
 * @returns A readable session name.
 */
function createImportSessionName(fileName: string) {
  const withoutExtension = fileName.replace(/\.[^.]+$/, "").trim();

  return withoutExtension ? `Imported ${withoutExtension}` : "Imported flashcards";
}

/**
 * Formats priority metadata for cards in the learning session picker.
 *
 * @param flashcard - Flashcard to summarize.
 * @returns Compact priority detail.
 */
function formatFlashcardPickerMeta(flashcard: Flashcard) {
  if (isDueForReview(flashcard) && flashcard.nextReviewAt) {
    return `Due ${formatDate(flashcard.nextReviewAt)}`;
  }

  if (!flashcard.lastPracticedAt) {
    return "New card";
  }

  return flashcard.confidence ? `Confidence ${flashcard.confidence}/5` : "Needs signal";
}

/**
 * Randomizes flashcards using the Fisher-Yates shuffle.
 *
 * @param cards - Cards to randomize.
 * @returns A shuffled copy of the cards.
 */
function shuffleFlashcards(cards: Flashcard[]) {
  const shuffledCards = [...cards];

  for (let index = shuffledCards.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffledCards[index], shuffledCards[swapIndex]] = [shuffledCards[swapIndex], shuffledCards[index]];
  }

  return shuffledCards;
}

/**
 * Props accepted by a dashboard pagination bar.
 */
interface PaginationBarProps {
  /** Accessible pagination label. */
  label: string;
  /** Current one-based page number. */
  currentPage: number;
  /** Total page count. */
  pageCount: number;
  /** Total record count. */
  totalCount: number;
  /** Number of records per page. */
  pageSize: number;
  /** Updates the current page. */
  onPageChange: (page: number) => void;
}

/**
 * Renders dashboard pagination controls.
 *
 * @param props - Component props.
 * @returns Pagination controls.
 */
function PaginationBar(props: PaginationBarProps) {
  const firstItem = props.totalCount === 0 ? 0 : (props.currentPage - 1) * props.pageSize + 1;
  const lastItem = Math.min(props.currentPage * props.pageSize, props.totalCount);

  return (
    <nav className="pagination-bar" aria-label={props.label}>
      <span>
        Showing {firstItem}-{lastItem} of {props.totalCount}
      </span>
      <div className="pagination-controls">
        <button
          className="pagination-button"
          type="button"
          disabled={props.currentPage === 1}
          onClick={() => props.onPageChange(props.currentPage - 1)}
        >
          <ActionIcon label="Previous page" />Previous page
        </button>
        <span>
          {props.currentPage}/{props.pageCount}
        </span>
        <button
          className="pagination-button"
          type="button"
          disabled={props.currentPage === props.pageCount}
          onClick={() => props.onPageChange(props.currentPage + 1)}
        >
          <ActionIcon label="Next page" />Next page
        </button>
      </div>
    </nav>
  );
}

/**
 * Returns a value after it has remained unchanged for the requested delay.
 *
 * @param value - Value to debounce.
 * @param delayMs - Debounce delay in milliseconds.
 * @returns The delayed value.
 */
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setDebouncedValue(value), delayMs);

    return () => window.clearTimeout(timeoutId);
  }, [value, delayMs]);

  return debouncedValue;
}

/**
 * Parses comma-separated tags.
 *
 * @param value - Raw tag text.
 * @returns Normalized tag names.
 */
function parseTags(value: string) {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

/**
 * Allows a value to appear only once in an array filter.
 *
 * @param value - Current value.
 * @param index - Current value index.
 * @param values - Source values.
 * @returns Whether this is the first occurrence of the value.
 */
function onlyUnique(value: string, index: number, values: string[]) {
  return values.indexOf(value) === index;
}

/**
 * Converts an API status into display text.
 *
 * @param status - Status value.
 * @returns Human-readable status.
 */
function formatStatus(status: string) {
  return status.replace(/([A-Z])/g, " $1").trim();
}

/**
 * Returns whether a flashcard is due for review.
 *
 * @param flashcard - Flashcard to inspect.
 * @returns True when the card has a due review date in the past.
 */
function isDueForReview(flashcard: Flashcard) {
  return flashcard.nextReviewAt ? new Date(flashcard.nextReviewAt).getTime() <= Date.now() : false;
}

/**
 * Calculates a formatted known-answer rate for flashcards.
 *
 * @param flashcards - Flashcards to summarize.
 * @returns A percentage string.
 */
function calculateKnownRate(flashcards: Flashcard[]) {
  const totalReviews = flashcards.reduce((total, flashcard) => total + flashcard.totalReviews, 0);

  if (totalReviews === 0) {
    return "0%";
  }

  const knownReviews = flashcards.reduce((total, flashcard) => total + flashcard.knownReviews, 0);

  return `${Math.round((knownReviews / totalReviews) * 100)}%`;
}


/**
 * Returns whether a saved learning session has at least one missed review.
 *
 * @param deck - Saved learning session summary.
 * @returns True when any submitted review was missed.
 */
function hasMissedDeckReviews(deck: FlashcardDeckSummary) {
  return deck.totalReviews > deck.knownReviews;
}

/**
 * Gets the CSS class for a learning item status.
 *
 * @param status - Learning item status.
 * @returns CSS class suffix.
 */
function getStatusClass(status: LearningItemStatus) {
  return `status-${status.toLowerCase()}`;
}

/**
 * Gets the CSS class for a learning difficulty.
 *
 * @param difficulty - Learning difficulty.
 * @returns CSS class suffix.
 */
function getDifficultyClass(difficulty: LearningDifficulty) {
  return `difficulty-${difficulty.toLowerCase()}`;
}

/**
 * Formats an ISO date for compact dashboard display.
 *
 * @param value - ISO date value.
 * @returns Localized date string.
 */
function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(value));
}
