import { ActionIcon } from "./ActionIcon";
import { ChangeEvent, FormEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  AttemptScorecardSummary,
} from "./AttemptScorecard";
import { DsaInterviewScorecard, emptyDsaInterviewReview } from "./DsaInterviewScorecard";
import type { DsaInterviewReview } from "./types";
import { CodeEditor } from "./CodeEditor";
import { confirmDelete } from "./confirmDelete";
import {
  createDsaProblem,
  createDsaSolution,
  createPracticeSession,
  deleteDsaProblem,
  getDsaProblemTemplate,
  getDsaProblems,
  importDsaProblems,
  updateDsaProblem
} from "./api";
import { getPracticeAgeClass, getReviewDueClass } from "./practiceAge";
import { sortByLastPracticed, sortByReviewDate, type LastPracticedSort } from "./practiceSort";
import { createDefaultNextReviewDate, toNextReviewTimestamp, type ReviewSchedulePreset } from "./reviewSchedule";
import type {
  CreateDsaProblemRequest,
  CreateDsaSolutionRequest,
  CreatePracticeSessionRequest,
  DsaProblem,
  DsaProblemTemplate,
  ImportDsaProblemRequest,
  ImportDsaProblemsRequest,
  LearningDifficulty,
  LearningItemStatus,
  PracticeOutcome,
  PracticeSession,
  UpdateDsaProblemRequest
} from "./types";

/**
 * Difficulty choices rendered by DSA filters and forms.
 */
const difficulties: LearningDifficulty[] = ["Unknown", "Easy", "Medium", "Hard"];

/**
 * Status choices rendered by DSA filters and forms.
 */
const statuses: LearningItemStatus[] = ["NotStarted", "InProgress", "Completed", "Mastered"];

/**
 * Practice outcome choices rendered by the attempt form.
 */
const outcomes: PracticeOutcome[] = ["Completed", "Passed", "Partial", "Failed"];

/**
 * DSA page view modes.
 */
type DsaView = "dashboard" | "new" | "detail" | "import";

type DsaSort = LastPracticedSort | "due-now" | "next-review";

/**
 * Represents DSA list filters.
 */
interface DsaFilters {
  /** Optional text search. */
  search: string;
  /** Optional progress status filter. */
  status: LearningItemStatus | "";
  /** Optional difficulty filter. */
  difficulty: LearningDifficulty | "";
  /** Dashboard sort preference. */
  lastPracticedSort: DsaSort;
}

/**
 * Represents the local editable DSA problem form state.
 */
interface DsaProblemForm {
  /** Problem title. */
  title: string;
  /** Problem source, such as LeetCode. */
  source: string;
  /** External problem URL. */
  externalUrl: string;
  /** Problem difficulty. */
  difficulty: LearningDifficulty;
  /** Comma-separated tags. */
  tagsText: string;
  /** Short description. */
  description: string;
  /** Problem statement. */
  problemStatement: string;
  /** Captured test cases. */
  testCases: string;
  /** Assumptions before solving. */
  assumptions: string;
  /** Expected time complexity. */
  expectedTimeComplexity: string;
  /** Expected space complexity. */
  expectedSpaceComplexity: string;
}

/**
 * Represents the local editable DSA attempt form state.
 */
interface DsaAttemptForm {
  interviewReview: DsaInterviewReview;
  /** Attempt outcome. */
  outcome: PracticeOutcome;
  /** Confidence value as form text. */
  confidence: string;
  /** Attempt duration in minutes as form text. */
  durationMinutes: string;
  /** Next review date as a date input value. */
  nextReviewAt: string;
  /** Attempt notes. */
  notes: string;
  /** What helped during the attempt. */
  whatHelped: string;
  /** What was difficult during the attempt. */
  whatWasDifficult: string;
  /** What should be improved next. */
  improveNext: string;
  /** Chosen approach after the attempt. */
  approach: string;
}

/**
 * Initial DSA problem form state.
 */
const emptyProblemForm: DsaProblemForm = {
  title: "",
  source: "LeetCode",
  externalUrl: "",
  difficulty: "Unknown",
  tagsText: "",
  description: "",
  problemStatement: "",
  testCases: "",
  assumptions: "",
  expectedTimeComplexity: "",
  expectedSpaceComplexity: ""
};

/**
 * Initial DSA attempt form state.
 */
/**
 * Initial solution form state.
 */
const emptySolutionForm: CreateDsaSolutionRequest = {
  language: "C#",
  sourceCode: "",
  explanation: "",
  timeComplexity: "",
  spaceComplexity: ""
};

const dsaBatchImportSample = JSON.stringify(
  {
    problems: [
      {
        title: "Two Sum",
        description: "Find two numbers that add up to the target.",
        source: "LeetCode",
        externalUrl: "https://leetcode.com/problems/two-sum/",
        difficulty: "Easy",
        tags: ["arrays", "hash-map"],
        problemStatement: "Given nums and target, return indices of the two numbers such that they add up to target.",
        testCases: "nums = [2,7,11,15], target = 9 => [0,1]",
        assumptions: "Exactly one solution exists. The same element cannot be used twice.",
        expectedTimeComplexity: "O(n)",
        expectedSpaceComplexity: "O(n)"
      }
    ]
  },
  null,
  2
);

/**
 * Number of DSA problems shown on one dashboard page.
 */
const dsaDashboardPageSize = 10;

/**
 * Props accepted by the DSA page.
 */
interface DsaPageProps {
  /** Learning item id to open from the Overview page. */
  focusItemId?: string | null;
  /** Changes when the same focused item should be reopened. */
  focusNonce?: number | null;
  /** Default review schedule for new practice attempts. */
  reviewSchedulePreset: ReviewSchedulePreset;
  /** Called after DSA changes that should update parent dashboard data. */
  onChanged?: () => Promise<void> | void;
  /** Called after the focused item has been opened. */
  onFocusHandled?: () => void;
}

/**
 * Renders the DSA tracker with a dashboard, add page, and detail page.
 *
 * @param props - Component props.
 * @returns The DSA page.
 */
export function DsaPage({ focusItemId, focusNonce, reviewSchedulePreset, onChanged, onFocusHandled }: DsaPageProps) {
  const [view, setView] = useState<DsaView>("dashboard");
  const [problems, setProblems] = useState<DsaProblem[]>([]);
  const [selectedProblemId, setSelectedProblemId] = useState<string | null>(null);
  const [filters, setFilters] = useState<DsaFilters>({
    search: "",
    status: "",
    difficulty: "",
    lastPracticedSort: "never-first"
  });
  const [template, setTemplate] = useState<DsaProblemTemplate | null>(null);
  const [problemForm, setProblemForm] = useState<DsaProblemForm>(emptyProblemForm);
  const [attemptForm, setAttemptForm] = useState<DsaAttemptForm>(() => createEmptyAttemptForm(reviewSchedulePreset));
  const [solutionForm, setSolutionForm] = useState<CreateDsaSolutionRequest>(emptySolutionForm);
  const [batchJson, setBatchJson] = useState(dsaBatchImportSample);
  const [batchFileName, setBatchFileName] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<string | null>(null);
  const [showBatchStructure, setShowBatchStructure] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedProblem = useMemo(
    () => problems.find((problem) => problem.id === selectedProblemId) ?? null,
    [problems, selectedProblemId]
  );

  /**
   * Loads DSA problems with the current filters.
   */
  const latestLoad = useRef(0);

  async function loadProblems() {
    const load = ++latestLoad.current;
    setError(null);

    try {
      const nextProblems = await getDsaProblems(filters);
      if (load !== latestLoad.current) return;
      setProblems(nextProblems);

      if (selectedProblemId && !nextProblems.some((problem) => problem.id === selectedProblemId)) {
        setSelectedProblemId(null);
        setView("dashboard");
      }
    } catch (requestError) {
      if (load !== latestLoad.current) return;
      setError(requestError instanceof Error ? requestError.message : "Unable to load DSA problems.");
    } finally {
      if (load === latestLoad.current) setIsLoading(false);
    }
  }

  useEffect(() => {
    void loadProblems();
  }, [filters.difficulty, filters.search, filters.status]);

  useEffect(() => {
    if (!focusItemId) {
      return;
    }

    const focusedProblem = problems.find((problem) => problem.id === focusItemId);

    if (focusedProblem) {
      openProblem(focusedProblem);
      onFocusHandled?.();
    }
  }, [focusItemId, focusNonce, problems]);

  useEffect(() => {
    /**
     * Loads the default DSA template once for the add page.
     */
    async function loadTemplate() {
      try {
        setTemplate(await getDsaProblemTemplate());
      } catch {
        setTemplate(null);
      }
    }

    void loadTemplate();
  }, []);

  /**
   * Opens the DSA add page.
   */
  function openNewProblem() {
    setSelectedProblemId(null);
    setProblemForm(createProblemFormFromTemplate(template));
    setAttemptForm(createEmptyAttemptForm(reviewSchedulePreset));
    setSolutionForm(emptySolutionForm);
    setView("new");
    setBatchResult(null);
    setError(null);
  }

  /**
   * Opens the DSA batch import page.
   */
  function openBatchImport() {
    setSelectedProblemId(null);
    setView("import");
    setBatchResult(null);
    setError(null);
  }

  /**
   * Opens an existing problem detail page.
   *
   * @param problem - Problem selected from the dashboard.
   */
  function openProblem(problem: DsaProblem) {
    setSelectedProblemId(problem.id);
    setProblemForm(createProblemFormFromProblem(problem));
    setAttemptForm(createEmptyAttemptForm(reviewSchedulePreset));
    setSolutionForm(emptySolutionForm);
    setView("detail");
    setError(null);
  }

  /**
   * Returns to the DSA dashboard.
   */
  function returnToDashboard() {
    setView("dashboard");
    setSelectedProblemId(null);
    setError(null);
  }

  /**
   * Updates one problem form field.
   *
   * @param key - Field name to update.
   * @param value - Next field value.
   */
  function updateProblemForm<K extends keyof DsaProblemForm>(key: K, value: DsaProblemForm[K]) {
    setProblemForm((current) => ({ ...current, [key]: value }));
  }

  /**
   * Updates one attempt form field.
   *
   * @param key - Field name to update.
   * @param value - Next field value.
   */
  function updateAttemptForm<K extends keyof DsaAttemptForm>(key: K, value: DsaAttemptForm[K]) {
    setAttemptForm((current) => ({ ...current, [key]: value }));
  }

  /**
   * Updates one solution form field.
   *
   * @param key - Field name to update.
   * @param value - Next field value.
   */
  function updateSolutionForm<K extends keyof CreateDsaSolutionRequest>(
    key: K,
    value: CreateDsaSolutionRequest[K]
  ) {
    setSolutionForm((current) => ({ ...current, [key]: value }));
  }

  /**
   * Creates a new DSA problem from the add page.
   *
   * @param event - The form submission event.
   */
  async function handleCreateProblem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!problemForm.title.trim()) {
      setError("Title is required.");
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const savedProblem = await createDsaProblem(toCreateProblemRequest(problemForm));
      await loadProblems();
      await onChanged?.();
      openProblem(savedProblem);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create DSA problem.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Imports multiple DSA problems from the batch JSON editor.
   *
   * @param event - The form submission event.
   */
  async function handleBatchImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setIsSaving(true);
    setBatchResult(null);
    setError(null);

    try {
      const request = parseDsaBatchImport(batchJson);
      const result = await importDsaProblems(request);

      setBatchResult(`Imported ${formatProblemCount(result.importedCount)}.`);
      setBatchFileName(null);
      setBatchJson(dsaBatchImportSample);
      await loadProblems();
      await onChanged?.();
      setView("dashboard");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to import DSA problems.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Loads a JSON file into the batch import editor.
   *
   * @param event - File input change event.
   */
  async function handleBatchFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";

    if (!file) {
      return;
    }

    setBatchFileName(file.name);
    setBatchResult(null);
    setError(null);

    try {
      setBatchJson(await file.text());
      setBatchResult(`Loaded ${file.name}. Review the JSON and import when ready.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to read JSON file.");
    }
  }

  /**
   * Updates the currently selected DSA problem metadata.
   */
  async function saveProblemMetadata() {
    if (!selectedProblem) {
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const updatedProblem = await updateDsaProblem(selectedProblem.id, toUpdateProblemRequest(problemForm, selectedProblem));
      await loadProblems();
      await onChanged?.();
      openProblem(updatedProblem);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save problem metadata.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Records a new attempt for the selected DSA problem.
   *
   * @param event - The form submission event.
   */
  async function handleAttemptSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedProblem) {
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const metadata = toUpdateProblemRequest(problemForm, selectedProblem);
      await updateDsaProblem(selectedProblem.id, metadata);
      await createPracticeSession(toPracticeRequest(selectedProblem.id, attemptForm, solutionForm.sourceCode));

      if (solutionForm.sourceCode.trim()) {
        await createDsaSolution(selectedProblem.id, {
          ...solutionForm,
          language: solutionForm.language.trim() || "C#",
          sourceCode: solutionForm.sourceCode.trim()
        });
      }

      setAttemptForm(createEmptyAttemptForm(reviewSchedulePreset));
      setSolutionForm(emptySolutionForm);
      await loadProblems();
      await onChanged?.();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save attempt.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Deletes the currently selected DSA problem.
   */
  async function handleDeleteProblem() {
    if (!selectedProblem) {
      return;
    }

    if (!confirmDelete(`DSA problem "${selectedProblem.title}"`)) {
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      await deleteDsaProblem(selectedProblem.id);
      await loadProblems();
      await onChanged?.();
      returnToDashboard();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to delete DSA problem.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="tracker-page" aria-labelledby="dsa-title">
      {view === "dashboard" ? (
        <DsaDashboard
          filters={filters}
          isLoading={isLoading}
          problems={problems}
          onAdd={openNewProblem}
          onImport={openBatchImport}
          onFiltersChange={setFilters}
          onOpen={openProblem}
        />
      ) : null}

      {batchResult ? <p className="success-banner">{batchResult}</p> : null}

      {view === "new" ? (
        <DsaProblemCreatePage
          error={error}
          form={problemForm}
          isSaving={isSaving}
          onBack={returnToDashboard}
          onChange={updateProblemForm}
          onSubmit={handleCreateProblem}
        />
      ) : null}

      {view === "import" ? (
        <DsaBatchImportPage
          batchFileName={batchFileName}
          batchJson={batchJson}
          isSaving={isSaving}
          showBatchStructure={showBatchStructure}
          onBack={returnToDashboard}
          onBatchFileSelected={handleBatchFileSelected}
          onBatchJsonChange={setBatchJson}
          onSubmit={handleBatchImport}
          onToggleBatchStructure={() => setShowBatchStructure((isShown) => !isShown)}
        />
      ) : null}

      {view === "detail" && selectedProblem ? (
        <DsaProblemDetailPage
          attemptForm={attemptForm}
          error={error}
          isSaving={isSaving}
          problem={selectedProblem}
          problemForm={problemForm}
          solutionForm={solutionForm}
          onAttemptChange={updateAttemptForm}
          onAttemptSubmit={handleAttemptSubmit}
          onBack={returnToDashboard}
          onDelete={handleDeleteProblem}
          onProblemChange={updateProblemForm}
          onSaveMetadata={saveProblemMetadata}
          onSolutionChange={updateSolutionForm}
        />
      ) : null}
    </section>
  );
}

/**
 * Props accepted by the DSA dashboard.
 */
interface DsaDashboardProps {
  /** Current list filters. */
  filters: DsaFilters;
  /** Whether DSA problems are loading. */
  isLoading: boolean;
  /** DSA problems shown in the dashboard. */
  problems: DsaProblem[];
  /** Opens the add page. */
  onAdd: () => void;
  /** Opens the batch import page. */
  onImport: () => void;
  /** Updates list filters. */
  onFiltersChange: (filters: DsaFilters) => void;
  /** Opens a problem detail page. */
  onOpen: (problem: DsaProblem) => void;
}

/**
 * Renders the scan-first DSA dashboard.
 *
 * @param props - Component props.
 * @returns The DSA dashboard.
 */
function DsaDashboard(props: DsaDashboardProps) {
  const [page, setPage] = useState(1);
  const sortedProblems = useMemo(
    () => {
      const mode = props.filters.lastPracticedSort;
      return mode === "due-now" || mode === "next-review"
        ? sortByReviewDate(props.problems, mode)
        : sortByLastPracticed(props.problems, mode);
    },
    [props.filters.lastPracticedSort, props.problems]
  );
  const totalPages = Math.max(1, Math.ceil(sortedProblems.length / dsaDashboardPageSize));
  const normalizedPage = Math.min(page, totalPages);
  const startIndex = (normalizedPage - 1) * dsaDashboardPageSize;
  const visibleProblems = sortedProblems.slice(startIndex, startIndex + dsaDashboardPageSize);

  useEffect(() => {
    setPage(1);
  }, [props.filters.difficulty, props.filters.lastPracticedSort, props.filters.search, props.filters.status]);

  return (
    <>
      <div className="section-heading">
        <div>
          <p className="eyebrow">DSA dashboard</p>
          <h2 id="dsa-title">Problems</h2>
        </div>
        <div className="editor-actions">
          <button className="secondary-button" type="button" onClick={props.onImport}>
            <ActionIcon label="Import" />Batch import
          </button>
          <button className="secondary-button" type="button" onClick={props.onAdd}>
            <ActionIcon label="Add problem" />Add problem
          </button>
        </div>
      </div>

      <div className="panel tracker-toolbar" aria-label="DSA filters">
        <label>
          Search
          <input
            value={props.filters.search}
            onChange={(event) => props.onFiltersChange({ ...props.filters, search: event.target.value })}
            placeholder="Part of a title, source or tag…"
          />
        </label>

        <label>
          Status
          <select
            value={props.filters.status}
            onChange={(event) =>
              props.onFiltersChange({ ...props.filters, status: event.target.value as LearningItemStatus | "" })
            }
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
            value={props.filters.difficulty}
            onChange={(event) =>
              props.onFiltersChange({ ...props.filters, difficulty: event.target.value as LearningDifficulty | "" })
            }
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
          Sort by
          <select
            value={props.filters.lastPracticedSort}
            onChange={(event) =>
              props.onFiltersChange({ ...props.filters, lastPracticedSort: event.target.value as DsaSort })
            }
          >
            <option value="never-first">Never practiced first</option>
            <option value="due-now">Due now first</option>
            <option value="next-review">Nearest upcoming review</option>
            <option value="oldest">Oldest first</option>
            <option value="newest">Newest first</option>
          </select>
        </label>
      </div>

      <section className="panel data-panel" aria-label="DSA problem records">
        {props.isLoading ? (
          <p className="empty-state">Loading DSA problems...</p>
        ) : props.problems.length ? (
          <>
            <div className="record-table dsa-table">
              <div className="record-header">
                <span>Problem</span>
                <span>Tags</span>
                <span>Last practiced</span>
                <span>Next review</span>
                <span>Status</span>
                <span>Solved</span>
              </div>
              {visibleProblems.map((problem) => {
                const lastPracticedClass = getPracticeAgeClass(problem.lastPracticedAt);
                const nextReviewClass = getReviewDueClass(problem.nextReviewAt, problem.lastPracticedAt);

                return (
                  <button className="record-row" type="button" key={problem.id} onClick={() => props.onOpen(problem)}>
                    <span>
                      <strong>{problem.title}</strong>
                      <small>
                        {problem.source || "Personal"} · {problem.difficulty}
                      </small>
                    </span>
                    <span className="tag-row compact">
                      {problem.tags.length ? problem.tags.map((tag) => <span key={tag}>#{tag}</span>) : <span>No tags</span>}
                    </span>
                    <span className={`date-chip ${lastPracticedClass}`}>{formatLastPracticed(problem.lastPracticedAt)}</span>
                    <span className={`date-chip ${nextReviewClass}`}>{formatNextReview(problem)}</span>
                    <span>{formatStatus(problem.status)}</span>
                    <span>{problem.successfulAttempts}/{Math.max(problem.totalAttempts, problem.successfulAttempts)}</span>
                  </button>
                );
              })}
            </div>
            <PaginationBar
              label="DSA pagination"
              page={normalizedPage}
              pageSize={dsaDashboardPageSize}
              totalCount={sortedProblems.length}
              totalPages={totalPages}
              onPageChange={setPage}
            />
          </>
        ) : (
          <p className="empty-state">No DSA problems yet.</p>
        )}
      </section>
    </>
  );
}

interface DsaBatchImportPageProps {
  /** Current batch import JSON text. */
  batchJson: string;
  /** Loaded JSON file name. */
  batchFileName: string | null;
  /** Whether an import is saving. */
  isSaving: boolean;
  /** Whether the JSON reference panel is visible. */
  showBatchStructure: boolean;
  /** Returns to the dashboard. */
  onBack: () => void;
  /** Handles JSON file selection. */
  onBatchFileSelected: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  /** Updates the batch JSON text. */
  onBatchJsonChange: (value: string) => void;
  /** Submits the import. */
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  /** Toggles the JSON reference panel. */
  onToggleBatchStructure: () => void;
}

/**
 * Renders the DSA batch import page.
 *
 * @param props - Component props.
 * @returns The DSA batch import page.
 */
function DsaBatchImportPage(props: DsaBatchImportPageProps) {
  return (
    <>
      <PageBackHeader eyebrow="DSA batch import" title="Import problems" onBack={props.onBack} />
      <main className="wiki-document wiki-import-view" aria-label="DSA batch import">
        <form onSubmit={props.onSubmit}>
          <header className="wiki-special-header">
            <div>
              <span>JSON import</span>
              <h1>Batch import</h1>
            </div>
            <div className="wiki-import-actions">
              <label className="secondary-button file-action-button">
                Choose JSON
                <input
                  accept="application/json,.json"
                  disabled={props.isSaving}
                  type="file"
                  onChange={(event) => void props.onBatchFileSelected(event)}
                />
              </label>
              <button className="secondary-button compact-button" type="button" onClick={props.onToggleBatchStructure}>
                <ActionIcon label="JSON structure" />JSON structure
              </button>
              <button className="primary-button compact-button" type="submit" disabled={props.isSaving}>
                {props.isSaving ? "Importing..." : "Import problems"}
              </button>
            </div>
          </header>

          <div className={props.showBatchStructure ? "wiki-import-layout" : "wiki-import-layout without-reference"}>
            <section>
              {props.batchFileName ? (
                <p className="wiki-import-file-note">Loaded file: {props.batchFileName}</p>
              ) : null}
              <label>
                JSON problems
                <span className="wiki-field-hint">
                  Paste an array of problems or an object with a problems array. Each problem uses the same fields as Add problem.
                </span>
                <textarea
                  aria-label="JSON problems"
                  className="wiki-import-textarea"
                  value={props.batchJson}
                  onChange={(event) => props.onBatchJsonChange(event.target.value)}
                />
              </label>
            </section>

            {props.showBatchStructure ? (
              <aside className="wiki-import-reference">
                <strong>JSON structure</strong>
                <pre>{dsaBatchImportSample}</pre>
              </aside>
            ) : null}
          </div>
        </form>
      </main>
    </>
  );
}

function PaginationBar(props: {
  label: string;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  const start = props.totalCount === 0 ? 0 : (props.page - 1) * props.pageSize + 1;
  const end = Math.min(props.totalCount, props.page * props.pageSize);

  return (
    <nav className="pagination-bar" aria-label={props.label}>
      <span>
        Showing {start}-{end} of {props.totalCount}
      </span>
      <div className="pagination-controls">
        <button
          aria-label="Previous page"
          className="pagination-button"
          disabled={props.page <= 1}
          type="button"
          onClick={() => props.onPageChange(Math.max(1, props.page - 1))}
        >
          Prev
        </button>
        <span>Page {props.page} / {props.totalPages}</span>
        <button
          aria-label="Next page"
          className="pagination-button"
          disabled={props.page >= props.totalPages}
          type="button"
          onClick={() => props.onPageChange(Math.min(props.totalPages, props.page + 1))}
        >
          <ActionIcon label="Next" />Next
        </button>
      </div>
    </nav>
  );
}

/**
 * Props accepted by the DSA problem create page.
 */
interface DsaProblemCreatePageProps {
  /** Current error message. */
  error: string | null;
  /** Editable problem form. */
  form: DsaProblemForm;
  /** Whether the form is saving. */
  isSaving: boolean;
  /** Returns to the dashboard. */
  onBack: () => void;
  /** Updates one form field. */
  onChange: <K extends keyof DsaProblemForm>(key: K, value: DsaProblemForm[K]) => void;
  /** Handles problem creation. */
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

/**
 * Renders the DSA add page with a coding-workspace style layout.
 *
 * @param props - Component props.
 * @returns The DSA problem create page.
 */
function DsaProblemCreatePage(props: DsaProblemCreatePageProps) {
  return (
    <>
      <PageBackHeader eyebrow="New DSA problem" title="Add problem" onBack={props.onBack} />
      {props.error ? <p className="error-banner">{props.error}</p> : null}
      <form className="coding-layout" onSubmit={props.onSubmit}>
        <ProblemEditorPanel form={props.form} onChange={props.onChange} />
        <aside className="panel solve-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Setup</p>
              <h3>Metadata</h3>
            </div>
          </div>
          <MetadataFields form={props.form} onChange={props.onChange} />
          <button className="primary-button" type="submit" disabled={props.isSaving}>
            <ActionIcon label="Save problem" />{props.isSaving ? "Saving..." : "Save problem"}
          </button>
        </aside>
      </form>
    </>
  );
}

/**
 * Props accepted by the DSA detail page.
 */
interface DsaProblemDetailPageProps {
  /** Current attempt form. */
  attemptForm: DsaAttemptForm;
  /** Current error message. */
  error: string | null;
  /** Whether a request is saving. */
  isSaving: boolean;
  /** Selected DSA problem. */
  problem: DsaProblem;
  /** Editable problem metadata. */
  problemForm: DsaProblemForm;
  /** Editable solution form. */
  solutionForm: CreateDsaSolutionRequest;
  /** Updates one attempt form field. */
  onAttemptChange: <K extends keyof DsaAttemptForm>(key: K, value: DsaAttemptForm[K]) => void;
  /** Handles attempt save. */
  onAttemptSubmit: (event: FormEvent<HTMLFormElement>) => void;
  /** Returns to the dashboard. */
  onBack: () => void;
  /** Deletes the selected problem. */
  onDelete: () => void;
  /** Updates one problem form field. */
  onProblemChange: <K extends keyof DsaProblemForm>(key: K, value: DsaProblemForm[K]) => void;
  /** Saves problem metadata. */
  onSaveMetadata: () => void;
  /** Updates one solution form field. */
  onSolutionChange: <K extends keyof CreateDsaSolutionRequest>(
    key: K,
    value: CreateDsaSolutionRequest[K]
  ) => void;
}

/**
 * Renders the DSA detail page where attempts and solutions are recorded.
 *
 * @param props - Component props.
 * @returns The DSA problem detail page.
 */
function DsaProblemDetailPage(props: DsaProblemDetailPageProps) {
  return (
    <>
      <PageBackHeader eyebrow="DSA problem" title={props.problem.title} onBack={props.onBack} />
      {props.error ? <p className="error-banner">{props.error}</p> : null}
      <div className="coding-layout">
        <ProblemEditorPanel form={props.problemForm} onChange={props.onProblemChange} showExternalUrlTools showTagsEditor>
          <div className="editor-actions">
            <button className="secondary-button" type="button" onClick={props.onSaveMetadata} disabled={props.isSaving}>
              <ActionIcon label="Save metadata" />Save metadata
            </button>
            <button className="danger-button" type="button" onClick={props.onDelete} disabled={props.isSaving}>
              <ActionIcon label="Delete" />Delete
            </button>
          </div>
        </ProblemEditorPanel>

        <aside className="panel solve-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Progress</p>
              <h3>Attempt problem</h3>
            </div>
          </div>

          <dl className="attempt-stats">
            <div>
              <dt>Times solved</dt>
              <dd>{props.problem.successfulAttempts}/6</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{formatStatus(props.problem.status)}</dd>
            </div>
            <div>
              <dt>Difficulty</dt>
              <dd>{props.problem.difficulty}</dd>
            </div>
            <div>
              <dt>Last practiced</dt>
              <dd>
                <span className={`date-chip ${getPracticeAgeClass(props.problem.lastPracticedAt)}`}>
                  {formatLastPracticed(props.problem.lastPracticedAt)}
                </span>
              </dd>
            </div>
            <div>
              <dt>Next review</dt>
              <dd>
                <span className={`date-chip ${getReviewDueClass(props.problem.nextReviewAt, props.problem.lastPracticedAt)}`}>
                  {formatNextReview(props.problem)}
                </span>
              </dd>
            </div>
          </dl>

          <form className="attempt-form" onSubmit={props.onAttemptSubmit}>
            <div className="form-grid two-columns">
              <label>
                Outcome
                <select
                  value={props.attemptForm.outcome}
                  onChange={(event) => props.onAttemptChange("outcome", event.target.value as PracticeOutcome)}
                >
                  {outcomes.map((outcome) => (
                    <option key={outcome} value={outcome}>
                      {formatStatus(outcome)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Confidence
                <select
                  value={props.attemptForm.confidence}
                  onChange={(event) => props.onAttemptChange("confidence", event.target.value)}
                >
                  <option value="">Not set</option>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <option key={value} value={value}>
                      {value}/5
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label>
              Duration minutes
              <input
                inputMode="numeric"
                value={props.attemptForm.durationMinutes}
                onChange={(event) => props.onAttemptChange("durationMinutes", event.target.value)}
                placeholder="35"
              />
            </label>

            <label>
              Next review
              <input
                type="date"
                value={props.attemptForm.nextReviewAt}
                onChange={(event) => props.onAttemptChange("nextReviewAt", event.target.value)}
              />
            </label>

            <DsaInterviewScorecard
              value={props.attemptForm.interviewReview}
              onChange={value => props.onAttemptChange("interviewReview", value)}
            />

            <label>
              Approach
              <textarea
                className="medium-textarea expanding-textarea"
                value={props.attemptForm.approach}
                onChange={(event) => props.onAttemptChange("approach", event.target.value)}
                placeholder="What approach did you use this time?"
              />
            </label>

            <label>
              Notes
              <textarea
                className="medium-textarea expanding-textarea"
                value={props.attemptForm.notes}
                onChange={(event) => props.onAttemptChange("notes", event.target.value)}
                placeholder="What happened during this attempt?"
              />
            </label>

            <label>
              What helped
              <textarea
                className="medium-textarea expanding-textarea"
                value={props.attemptForm.whatHelped}
                onChange={(event) => props.onAttemptChange("whatHelped", event.target.value)}
                placeholder="Pattern, hint, or idea that unlocked progress."
              />
            </label>

            <label>
              What was difficult
              <textarea
                className="medium-textarea expanding-textarea"
                value={props.attemptForm.whatWasDifficult}
                onChange={(event) => props.onAttemptChange("whatWasDifficult", event.target.value)}
                placeholder="Where did you get stuck?"
              />
            </label>

            <label>
              Improve next
              <textarea
                className="medium-textarea expanding-textarea"
                value={props.attemptForm.improveNext}
                onChange={(event) => props.onAttemptChange("improveNext", event.target.value)}
                placeholder="One thing to do better next time."
              />
            </label>

            <div className="solution-box">
              <div className="panel-heading">
                <p className="eyebrow">Optional solution</p>
                <span>{props.solutionForm.language || "C#"}</span>
              </div>
              <label>
                Language
                <input
                  value={props.solutionForm.language}
                  onChange={(event) => props.onSolutionChange("language", event.target.value)}
                />
              </label>
              <div className="editor-field">
                <label htmlFor="dsa-code-editor">Source code</label>
                <CodeEditor
                  key={props.problem.id}
                  id="dsa-code-editor"
                  language={props.solutionForm.language || "C#"}
                  value={props.solutionForm.sourceCode}
                  onChange={(value) => props.onSolutionChange("sourceCode", value)}
                />
              </div>
              <div className="form-grid two-columns">
                <label>
                  Time
                  <input
                    value={props.solutionForm.timeComplexity}
                    onChange={(event) => props.onSolutionChange("timeComplexity", event.target.value)}
                    placeholder="O(n)"
                  />
                </label>
                <label>
                  Space
                  <input
                    value={props.solutionForm.spaceComplexity}
                    onChange={(event) => props.onSolutionChange("spaceComplexity", event.target.value)}
                    placeholder="O(1)"
                  />
                </label>
              </div>
              <label>
                Explanation
                <textarea
                  className="medium-textarea expanding-textarea"
                  value={props.solutionForm.explanation}
                  onChange={(event) => props.onSolutionChange("explanation", event.target.value)}
                  placeholder="Why this solution works."
                />
              </label>
            </div>

            <button className="primary-button" type="submit" disabled={props.isSaving}>
              <ActionIcon label="Save attempt" />{props.isSaving ? "Saving attempt..." : "Save attempt"}
            </button>
          </form>

          <AttemptHistory problem={props.problem} />
        </aside>
      </div>
    </>
  );
}

/**
 * Props accepted by the page back header.
 */
interface PageBackHeaderProps {
  /** Small header label. */
  eyebrow: string;
  /** Main header title. */
  title: string;
  /** Returns to the previous dashboard. */
  onBack: () => void;
}

/**
 * Renders a compact header with a back action.
 *
 * @param props - Component props.
 * @returns The page back header.
 */
function PageBackHeader(props: PageBackHeaderProps) {
  return (
    <div className="section-heading">
      <div>
        <p className="eyebrow">{props.eyebrow}</p>
        <h2>{props.title}</h2>
      </div>
      <button className="secondary-button" type="button" onClick={props.onBack}>
        <ActionIcon label="Back" />Back
      </button>
    </div>
  );
}

/**
 * Props accepted by the problem editor panel.
 */
interface ProblemEditorPanelProps {
  /** Editable problem form. */
  form: DsaProblemForm;
  /** Optional action content. */
  children?: ReactNode;
  /** Whether external URL controls should be shown inside the editor. */
  showExternalUrlTools?: boolean;
  /** Whether tag controls should be shown inside the editor. */
  showTagsEditor?: boolean;
  /** Updates one form field. */
  onChange: <K extends keyof DsaProblemForm>(key: K, value: DsaProblemForm[K]) => void;
}

/**
 * Renders the left-side problem editor.
 *
 * @param props - Component props.
 * @returns The problem editor panel.
 */
function ProblemEditorPanel(props: ProblemEditorPanelProps) {
  return (
    <section className="panel problem-panel" aria-label="Problem editor">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Problem</p>
          <h3>{props.form.title || "Untitled problem"}</h3>
        </div>
        {props.children}
      </div>

      <label>
        Title
        <input
          value={props.form.title}
          onChange={(event) => props.onChange("title", event.target.value)}
          placeholder="Longest Substring Without Repeating Characters"
        />
      </label>

      {props.showExternalUrlTools ? (
        <ExternalUrlEditor
          value={props.form.externalUrl}
          onChange={(value) => props.onChange("externalUrl", value)}
        />
      ) : null}

      {props.showTagsEditor ? (
        <label>
          Tags
          <input
            value={props.form.tagsText}
            onChange={(event) => props.onChange("tagsText", event.target.value)}
            placeholder="arrays, sliding-window"
          />
        </label>
      ) : null}

      <label>
        Problem statement
        <textarea
          className="large-textarea expanding-textarea"
          value={props.form.problemStatement}
          onChange={(event) => props.onChange("problemStatement", event.target.value)}
          placeholder="Paste the prompt, examples, and constraints."
        />
      </label>

      <div className="form-grid two-columns">
        <label>
          Test cases
          <textarea
            className="medium-textarea expanding-textarea"
            value={props.form.testCases}
            onChange={(event) => props.onChange("testCases", event.target.value)}
            placeholder="Edge cases and sample inputs."
          />
        </label>
        <label>
          Assumptions
          <textarea
            className="medium-textarea expanding-textarea"
            value={props.form.assumptions}
            onChange={(event) => props.onChange("assumptions", event.target.value)}
            placeholder="Constraints and clarifying assumptions."
          />
        </label>
      </div>
    </section>
  );
}

interface ExternalUrlEditorProps {
  /** Current external URL value. */
  value: string;
  /** Updates the external URL field. */
  onChange: (value: string) => void;
}

/**
 * Renders an editable external URL with an open action.
 *
 * @param props - Component props.
 * @returns External URL controls.
 */
function ExternalUrlEditor(props: ExternalUrlEditorProps) {
  const hasUrl = props.value.trim().length > 0;

  return (
    <label className="external-url-editor">
      External URL
      <div className="external-url-controls">
        <input
          inputMode="url"
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          placeholder="https://..."
        />
        <button
          className="secondary-button"
          type="button"
          onClick={() => openExternalUrl(props.value)}
          disabled={!hasUrl}
        >
          <ActionIcon label="Open link" />Open link
        </button>
      </div>
    </label>
  );
}

/**
 * Props accepted by metadata fields.
 */
interface MetadataFieldsProps {
  /** Editable problem form. */
  form: DsaProblemForm;
  /** Updates one form field. */
  onChange: <K extends keyof DsaProblemForm>(key: K, value: DsaProblemForm[K]) => void;
}

/**
 * Renders DSA problem metadata controls.
 *
 * @param props - Component props.
 * @returns Metadata form fields.
 */
function MetadataFields(props: MetadataFieldsProps) {
  return (
    <>
      <label>
        Source
        <input
          value={props.form.source}
          onChange={(event) => props.onChange("source", event.target.value)}
          placeholder="LeetCode"
        />
      </label>

      <label>
        External URL
        <input
          value={props.form.externalUrl}
          onChange={(event) => props.onChange("externalUrl", event.target.value)}
          placeholder="https://..."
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

      <label>
        Tags
        <input
          value={props.form.tagsText}
          onChange={(event) => props.onChange("tagsText", event.target.value)}
          placeholder="arrays, sliding-window"
        />
      </label>

      <label>
        Description
        <textarea
          className="medium-textarea expanding-textarea"
          value={props.form.description}
          onChange={(event) => props.onChange("description", event.target.value)}
          placeholder="Short reminder for future practice."
        />
      </label>

      <div className="form-grid two-columns">
        <label>
          Expected time
          <input
            value={props.form.expectedTimeComplexity}
            onChange={(event) => props.onChange("expectedTimeComplexity", event.target.value)}
            placeholder="O(n)"
          />
        </label>
        <label>
          Expected space
          <input
            value={props.form.expectedSpaceComplexity}
            onChange={(event) => props.onChange("expectedSpaceComplexity", event.target.value)}
            placeholder="O(1)"
          />
        </label>
      </div>
    </>
  );
}

/**
 * Props accepted by the attempt history component.
 */
interface AttemptHistoryProps {
  /** Selected DSA problem. */
  problem: DsaProblem;
}

/**
 * Renders prior attempts, saved problem memory, and saved solutions.
 *
 * @param props - Component props.
 * @returns Attempt history.
 */
function AttemptHistory(props: AttemptHistoryProps) {
  return (
    <div className="history-panel">
      <h3>History</h3>
      {hasAnyText(props.problem.approach, props.problem.notes, props.problem.whatHelped, props.problem.whatWasDifficult, props.problem.improveNext) ? (
        <details className="solution-peek attempt-history-entry">
          <summary>
            <span>Saved problem notes</span>
            <span>Legacy memory</span>
          </summary>
          <div className="attempt-history-grid">
            <HistoryField label="Approach" value={props.problem.approach} />
            <HistoryField label="Notes" value={props.problem.notes} />
            <HistoryField label="What helped" value={props.problem.whatHelped} />
            <HistoryField label="What was difficult" value={props.problem.whatWasDifficult} />
            <HistoryField label="Improve next" value={props.problem.improveNext} />
          </div>
        </details>
      ) : null}

      {props.problem.practiceSessions.length ? (
        <div className="detail-stack">
          {props.problem.practiceSessions.map((session) => (
            <details className="solution-peek attempt-history-entry" key={session.id}>
              <summary>
                <span>
                  {formatStatus(session.outcome)} · {formatDateTime(session.startedAt)}
                </span>
                <span>{formatAttemptMeta(session)}</span>
              </summary>
              {session.interviewReview ? <DsaInterviewScorecard value={session.interviewReview} /> : <AttemptScorecardSummary value={session} />}
              {hasAnyText(session.approach, session.notes, session.whatHelped, session.whatWasDifficult, session.improveNext) ? (
                <div className="attempt-history-grid">
                  <HistoryField label="Approach" value={session.approach} />
                  <HistoryField label="Notes" value={session.notes} />
                  <HistoryField label="What helped" value={session.whatHelped} />
                  <HistoryField label="What was difficult" value={session.whatWasDifficult} />
                  <HistoryField label="Improve next" value={session.improveNext} />
                </div>
              ) : (
                <p className="empty-state compact-empty">No reflection captured for this attempt.</p>
              )}
              {session.sourceCode ? (
                <pre>
                  <code>{session.sourceCode}</code>
                </pre>
              ) : null}
            </details>
          ))}
        </div>
      ) : (
        <p className="empty-state">No attempts yet.</p>
      )}

      {props.problem.solutions.length ? (
        <div className="detail-stack">
          {props.problem.solutions.map((solution) => (
            <details className="solution-peek" key={solution.id}>
              <summary>
                {solution.language} · {formatDate(solution.createdAt)}
              </summary>
              {solution.explanation ? <p>{solution.explanation}</p> : null}
              {solution.timeComplexity || solution.spaceComplexity ? (
                <div className="solution-meta">
                  {solution.timeComplexity ? <span>Time {solution.timeComplexity}</span> : null}
                  {solution.spaceComplexity ? <span>Space {solution.spaceComplexity}</span> : null}
                </div>
              ) : null}
              <pre>
                <code>{solution.sourceCode}</code>
              </pre>
            </details>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Props accepted by a history field.
 */
interface HistoryFieldProps {
  /** Field label. */
  label: string;
  /** Optional field value. */
  value?: string | null;
}

/**
 * Renders one non-empty reflection field.
 *
 * @param props - Component props.
 * @returns A labeled history field when it has content.
 */
function HistoryField(props: HistoryFieldProps) {
  if (!hasText(props.value)) {
    return null;
  }

  return (
    <div className="history-field">
      <strong>{props.label}</strong>
      <p>{props.value}</p>
    </div>
  );
}

/**
 * Creates a new problem form from the default template.
 *
 * @param template - Optional default DSA template.
 * @returns Editable DSA problem form.
 */
function createProblemFormFromTemplate(template: DsaProblemTemplate | null): DsaProblemForm {
  return {
    ...emptyProblemForm,
    problemStatement: template?.problemStatement ?? "",
    testCases: template?.testCases ?? "",
    assumptions: template?.assumptions ?? ""
  };
}

/**
 * Creates a problem form from an existing DSA problem.
 *
 * @param problem - Existing DSA problem.
 * @returns Editable DSA problem form.
 */
function createProblemFormFromProblem(problem: DsaProblem): DsaProblemForm {
  return {
    title: problem.title,
    source: problem.source ?? "",
    externalUrl: problem.externalUrl ?? "",
    difficulty: problem.difficulty,
    tagsText: problem.tags.join(", "),
    description: problem.description ?? "",
    problemStatement: problem.problemStatement ?? "",
    testCases: problem.testCases ?? "",
    assumptions: problem.assumptions ?? "",
    expectedTimeComplexity: problem.expectedTimeComplexity ?? "",
    expectedSpaceComplexity: problem.expectedSpaceComplexity ?? ""
  };
}

/**
 * Converts the problem form into a create request.
 *
 * @param form - Editable DSA problem form.
 * @returns DSA create request payload.
 */
function toCreateProblemRequest(form: DsaProblemForm): CreateDsaProblemRequest {
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    source: form.source.trim(),
    externalUrl: form.externalUrl.trim(),
    difficulty: form.difficulty,
    tags: parseTags(form.tagsText),
    problemStatement: form.problemStatement.trim(),
    testCases: form.testCases.trim(),
    assumptions: form.assumptions.trim(),
    expectedTimeComplexity: form.expectedTimeComplexity.trim(),
    expectedSpaceComplexity: form.expectedSpaceComplexity.trim()
  };
}

/**
 * Converts the problem form into an update request.
 *
 * @param form - Editable DSA problem form.
 * @param problem - Current persisted DSA problem.
 * @returns DSA update request payload.
 */
function toUpdateProblemRequest(form: DsaProblemForm, problem: DsaProblem): UpdateDsaProblemRequest {
  return {
    ...toCreateProblemRequest(form),
    status: problem.status,
    confidence: problem.confidence,
    approach: problem.approach ?? "",
    notes: problem.notes ?? "",
    whatHelped: problem.whatHelped ?? "",
    whatWasDifficult: problem.whatWasDifficult ?? "",
    improveNext: problem.improveNext ?? "",
    knowledgeChecklist: problem.knowledgeChecklist ?? "",
    questionsToAsk: problem.questionsToAsk ?? "",
    missedMentalSteps: problem.missedMentalSteps ?? ""
  };
}

/**
 * Converts an attempt form into a practice request.
 *
 * @param problemId - DSA problem identifier.
 * @param form - Editable attempt form.
 * @param sourceCode - Optional source code captured during the attempt.
 * @returns Practice session creation payload.
 */
function toPracticeRequest(problemId: string, form: DsaAttemptForm, sourceCode?: string): CreatePracticeSessionRequest {
  const durationMinutes = Number(form.durationMinutes);
  const durationMs = Number.isFinite(durationMinutes) && durationMinutes > 0 ? durationMinutes * 60 * 1000 : undefined;

  return {
    learningItemId: problemId,
    outcome: form.outcome,
    confidence: form.confidence ? Number(form.confidence) : null,
    durationMs,
    nextReviewAt: toNextReviewTimestamp(form.nextReviewAt),
    interviewReview: form.interviewReview,
    approach: form.approach.trim(),
    notes: form.notes.trim(),
    sourceCode: sourceCode?.trim() || undefined,
    whatHelped: form.whatHelped.trim(),
    whatWasDifficult: form.whatWasDifficult.trim(),
    improveNext: form.improveNext.trim()
  };
}

/**
 * Creates an empty DSA attempt form with the default next review date.
 *
 * @param reviewSchedulePreset - Selected default review interval.
 * @returns Editable DSA attempt form.
 */
function createEmptyAttemptForm(reviewSchedulePreset: ReviewSchedulePreset): DsaAttemptForm {
  return {
    outcome: "Completed",
    confidence: "",
    durationMinutes: "",
    nextReviewAt: createDefaultNextReviewDate(reviewSchedulePreset),
    interviewReview: { ...emptyDsaInterviewReview },
    notes: "",
    whatHelped: "",
    whatWasDifficult: "",
    improveNext: "",
    approach: ""
  };
}

/**
 * Formats the last practice timestamp for dashboard display.
 *
 * @param value - Last practice timestamp.
 * @returns Human-readable last practice text.
 */
function formatLastPracticed(value?: string | null) {
  return value ? formatDate(value) : "Never";
}

/**
 * Formats the next review state for dashboard display.
 *
 * @param problem - DSA problem with review metadata.
 * @returns Human-readable review text.
 */
function formatNextReview(problem: DsaProblem) {
  if (!problem.nextReviewAt) {
    return problem.lastPracticedAt ? "Not scheduled" : "Start now";
  }

  const reviewAt = new Date(problem.nextReviewAt).getTime();

  if (!Number.isFinite(reviewAt)) {
    return "Not scheduled";
  }

  return reviewAt <= Date.now() ? "Due now" : formatDate(problem.nextReviewAt);
}

/**
 * Formats an attempt timestamp with date and time.
 *
 * @param value - ISO date value.
 * @returns Human-readable date and time text.
 */
function formatDateTime(value?: string | null) {
  if (!value) {
    return "Unknown date";
  }

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

/**
 * Formats compact attempt metadata for history summaries.
 *
 * @param session - Practice session.
 * @returns Compact confidence and duration text.
 */
function formatAttemptMeta(session: PracticeSession) {
  const confidence = session.confidence ? `${session.confidence}/5` : "No confidence";
  const duration = formatDuration(session.durationMs);

  return duration ? `${confidence} · ${duration}` : confidence;
}

/**
 * Formats a duration in milliseconds.
 *
 * @param durationMs - Duration in milliseconds.
 * @returns Human-readable duration when present.
 */
function formatDuration(durationMs?: number | null) {
  if (!durationMs || durationMs <= 0) {
    return "";
  }

  const minutes = Math.round(durationMs / 60000);

  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  return remainingMinutes ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
}

/**
 * Checks whether optional text contains visible characters.
 *
 * @param value - Optional text value.
 * @returns True when the value contains text.
 */
function hasText(value?: string | null) {
  return Boolean(value?.trim());
}

/**
 * Checks whether any optional text value contains visible characters.
 *
 * @param values - Optional text values.
 * @returns True when at least one value contains text.
 */
function hasAnyText(...values: Array<string | null | undefined>) {
  return values.some(hasText);
}

/**
 * Opens an external problem URL in a new browser tab.
 *
 * @param value - User-provided URL.
 */
function openExternalUrl(value: string) {
  const url = toOpenableExternalUrl(value);

  if (!url) {
    return;
  }

  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * Normalizes an external URL for browser opening.
 *
 * @param value - User-provided URL.
 * @returns Openable URL, or an empty string when missing.
 */
function toOpenableExternalUrl(value: string) {
  const trimmed = value.trim();

  if (!trimmed) {
    return "";
  }

  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/**
 * Parses a DSA batch import JSON payload.
 *
 * @param contents - Raw JSON contents.
 * @returns Normalized DSA batch import request.
 */
function parseDsaBatchImport(contents: string): ImportDsaProblemsRequest {
  let parsed: unknown;

  try {
    parsed = JSON.parse(contents);
  } catch {
    throw new Error("Import file must contain valid JSON.");
  }

  const rawProblems = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.problems)
      ? parsed.problems
      : null;

  if (!rawProblems || rawProblems.length === 0) {
    throw new Error("JSON must contain a non-empty problems array, or be a non-empty array of problems.");
  }

  return {
    problems: rawProblems.map((problem, index) => normalizeImportedDsaProblem(problem, index + 1))
  };
}

/**
 * Normalizes one imported DSA problem.
 *
 * @param value - Raw problem value.
 * @param index - One-based import index.
 * @returns DSA problem create request.
 */
function normalizeImportedDsaProblem(value: unknown, index: number): ImportDsaProblemRequest {
  if (!isRecord(value)) {
    throw new Error(`Problem ${index} must be an object.`);
  }

  const title = readOptionalImportString(value.title);

  if (!title) {
    throw new Error(`Problem ${index} is missing title.`);
  }

  return {
    title,
    description: readOptionalImportString(value.description),
    source: readOptionalImportString(value.source),
    externalUrl: readOptionalImportString(value.externalUrl),
    difficulty: readImportDifficulty(value.difficulty, index),
    tags: readImportTags(value.tags, index),
    problemStatement: readOptionalImportString(value.problemStatement),
    testCases: readOptionalImportString(value.testCases),
    assumptions: readOptionalImportString(value.assumptions),
    expectedTimeComplexity: readOptionalImportString(value.expectedTimeComplexity),
    expectedSpaceComplexity: readOptionalImportString(value.expectedSpaceComplexity)
  };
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
 * Reads optional text from an imported JSON value.
 *
 * @param value - Raw JSON field.
 * @returns Trimmed text when present.
 */
function readOptionalImportString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Reads DSA difficulty from an imported JSON value.
 *
 * @param value - Raw JSON field.
 * @param index - One-based import index.
 * @returns Normalized difficulty.
 */
function readImportDifficulty(value: unknown, index: number): LearningDifficulty {
  if (value === undefined || value === null || value === "") {
    return "Unknown";
  }

  if (typeof value !== "string" || !difficulties.includes(value as LearningDifficulty)) {
    throw new Error(`Problem ${index} has invalid difficulty. Use Unknown, Easy, Medium, or Hard.`);
  }

  return value as LearningDifficulty;
}

/**
 * Reads tag names from an imported JSON value.
 *
 * @param value - Raw JSON field.
 * @param index - One-based import index.
 * @returns Normalized tag names.
 */
function readImportTags(value: unknown, index: number) {
  if (value === undefined || value === null || value === "") {
    return [];
  }

  if (typeof value === "string") {
    return parseTags(value);
  }

  if (Array.isArray(value) && value.every((tag) => typeof tag === "string")) {
    return value.map((tag) => tag.trim()).filter(Boolean);
  }

  throw new Error(`Problem ${index} has invalid tags. Use an array of strings or a comma-separated string.`);
}

/**
 * Formats a DSA problem count.
 *
 * @param count - Number of problems.
 * @returns Human-readable count text.
 */
function formatProblemCount(count: number) {
  return count === 1 ? "1 DSA problem" : `${count} DSA problems`;
}

/**
 * Checks whether a value is a plain JSON object.
 *
 * @param value - Unknown JSON value.
 * @returns True when the value is an object record.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
 * Formats an optional ISO date for compact display.
 *
 * @param value - ISO date value.
 * @returns Human-readable date text.
 */
function formatDate(value?: string | null) {
  if (!value) {
    return "Not scheduled";
  }

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(value));
}
