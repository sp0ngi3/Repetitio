import { ActionIcon } from "./ActionIcon";
import { FormEvent, lazy, ReactNode, Suspense, useEffect, useMemo, useState } from "react";
import {
  AttemptScorecard,
  AttemptScorecardSummary,
  emptyAttemptScorecard,
  type AttemptScorecardValue
} from "./AttemptScorecard";
import { confirmDelete } from "./confirmDelete";
import {
  createPracticeSession,
  createSystemDesignProblem,
  deleteSystemDesignProblem,
  getSystemDesignProblemTemplate,
  getSystemDesignProblems,
  updateSystemDesignProblem
} from "./api";
import { getPracticeAgeClass, getReviewDueClass } from "./practiceAge";
import { sortByLastPracticed, type LastPracticedSort } from "./practiceSort";
import { createDefaultNextReviewDate, toNextReviewTimestamp, type ReviewSchedulePreset } from "./reviewSchedule";
import type {
  CreatePracticeSessionRequest,
  CreateSystemDesignProblemRequest,
  LearningDifficulty,
  LearningItemStatus,
  PracticeOutcome,
  PracticeSession,
  SystemDesignProblem,
  SystemDesignProblemTemplate,
  UpdateSystemDesignProblemRequest
} from "./types";

/**
 * Difficulty choices rendered by Problem filters and forms.
 */
const difficulties: LearningDifficulty[] = ["Unknown", "Easy", "Medium", "Hard"];

/**
 * Status choices rendered by Problem filters and forms.
 */
const statuses: LearningItemStatus[] = ["NotStarted", "InProgress", "Completed", "Mastered"];

/**
 * Practice outcome choices rendered by the System Design attempt form.
 */
const outcomes: PracticeOutcome[] = ["Completed", "Passed", "Partial", "Failed"];

/**
 * System Design page view modes.
 */
const ProblemMarkdownContent = lazy(() => import("./WikiMarkdownContent").then(module => ({ default: module.WikiMarkdownContent })));

function ProblemMarkdown({ source }: { source: string }) {
  return <Suspense fallback={<p role="status">Loading preview…</p>}>
    <ProblemMarkdownContent source={source} interactive={false} />
  </Suspense>;
}

type SystemDesignView = "dashboard" | "new" | "detail";

/**
 * Represents System Design list filters.
 */
interface SystemDesignFilters {
  /** Optional text search. */
  search: string;
  /** Optional progress status filter. */
  status: LearningItemStatus | "";
  /** Optional difficulty filter. */
  difficulty: LearningDifficulty | "";
  /** Last practice sort preference. */
  lastPracticedSort: LastPracticedSort;
  tag: string;
  sortByTag: boolean;
}

/**
 * Represents the local editable System Design problem form state.
 */
interface SystemDesignProblemForm {
  /** Problem title. */
  title: string;
  /** Problem source, such as a course or interview list. */
  source: string;
  /** External problem URL. */
  externalUrl: string;
  /** Problem difficulty. */
  difficulty: LearningDifficulty;
  /** Comma-separated tags. */
  tagsText: string;
  /** Short description. */
  description: string;
  /** Complete System Design document in markdown. */
  designMarkdown: string;
  sampleSolutionMarkdown: string;
  /** Latest reflection notes in markdown. */
  reflectionMarkdown: string;
  /** What helped solve or explain the design. */
  whatHelped: string;
  /** What was difficult about the design. */
  whatWasDifficult: string;
  /** What should be improved on the next attempt. */
  improveNext: string;
}

/**
 * Represents the local editable System Design attempt form state.
 */
interface SystemDesignAttemptForm extends AttemptScorecardValue {
  /** Attempt outcome. */
  outcome: PracticeOutcome;
  /** Confidence value as form text. */
  confidence: string;
  /** Attempt duration in minutes as form text. */
  durationMinutes: string;
  /** Next review date as a date input value. */
  nextReviewAt: string;
  /** Prompt used for this attempt. */
  prompt: string;
  /** Attempt notes. */
  notes: string;
  /** Reflection notes in markdown. */
  reflectionMarkdown: string;
  /** What helped during the attempt. */
  whatHelped: string;
  /** What was difficult during the attempt. */
  whatWasDifficult: string;
  /** What should be improved next. */
  improveNext: string;
}

/**
 * Initial System Design problem form state.
 */
const emptyProblemForm: SystemDesignProblemForm = {
  title: "",
  source: "",
  externalUrl: "",
  difficulty: "Unknown",
  tagsText: "",
  description: "",
  designMarkdown: "",
  sampleSolutionMarkdown: "",
  reflectionMarkdown: "",
  whatHelped: "",
  whatWasDifficult: "",
  improveNext: ""
};

/**
 * Initial System Design attempt form state.
 */
/**
 * Props accepted by the System Design page.
 */
interface SystemDesignPageProps {
  /** Learning item id to open from the Overview page. */
  focusItemId?: string | null;
  /** Changes when the same focused item should be reopened. */
  focusNonce?: number | null;
  /** Default review schedule for new practice attempts. */
  reviewSchedulePreset: ReviewSchedulePreset;
  /** Called after System Design changes that should update parent dashboard data. */
  onChanged?: () => Promise<void> | void;
  /** Called after the focused item has been opened. */
  onFocusHandled?: () => void;
}

/**
 * Renders the System Design tracker with dashboard, markdown editor, attempts, and reflection.
 *
 * @param props - Component props.
 * @returns The System Design page.
 */
export function SystemDesignPage({
  focusItemId,
  focusNonce,
  reviewSchedulePreset,
  onChanged,
  onFocusHandled
}: SystemDesignPageProps) {
  const [view, setView] = useState<SystemDesignView>("dashboard");
  const [problems, setProblems] = useState<SystemDesignProblem[]>([]);
  const [selectedProblemId, setSelectedProblemId] = useState<string | null>(null);
  const [filters, setFilters] = useState<SystemDesignFilters>({
    search: "",
    status: "",
    difficulty: "",
    lastPracticedSort: "never-first",
    tag: "",
    sortByTag: false
  });
  const [template, setTemplate] = useState<SystemDesignProblemTemplate | null>(null);
  const [problemForm, setProblemForm] = useState<SystemDesignProblemForm>(emptyProblemForm);
  const [attemptForm, setAttemptForm] = useState<SystemDesignAttemptForm>(() =>
    createEmptyAttemptForm(reviewSchedulePreset)
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedProblem = useMemo(
    () => problems.find((problem) => problem.id === selectedProblemId) ?? null,
    [problems, selectedProblemId]
  );

  /**
   * Loads System Design problems with the current filters.
   */
  async function loadProblems() {
    setError(null);

    try {
      const nextProblems = await getSystemDesignProblems(filters);
      setProblems(nextProblems);

    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load System Design problems.");
    } finally {
      setIsLoading(false);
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
     * Loads the default System Design markdown template once.
     */
    async function loadTemplate() {
      try {
        setTemplate(await getSystemDesignProblemTemplate());
      } catch {
        setTemplate(null);
      }
    }

    void loadTemplate();
  }, []);

  /**
   * Opens the System Design add page.
   */
  function openNewProblem() {
    setSelectedProblemId(null);
    setProblemForm(emptyProblemForm);
    setAttemptForm(createEmptyAttemptForm(reviewSchedulePreset));
    setView("new");
    setError(null);
  }

  /**
   * Opens an existing System Design problem detail page.
   *
   * @param problem - Problem selected from the dashboard.
   */
  function openProblem(problem: SystemDesignProblem) {
    setSelectedProblemId(problem.id);
    setProblemForm(createProblemFormFromProblem(problem));
    setAttemptForm(createEmptyAttemptForm(reviewSchedulePreset));
    setView("detail");
    setError(null);
  }

  /**
   * Returns to the System Design dashboard.
   */
  function returnToDashboard() {
    void loadProblems();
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
  function updateProblemForm<K extends keyof SystemDesignProblemForm>(key: K, value: SystemDesignProblemForm[K]) {
    setProblemForm((current) => ({ ...current, [key]: value }));
  }

  /**
   * Updates one attempt form field.
   *
   * @param key - Field name to update.
   * @param value - Next field value.
   */
  function updateAttemptForm<K extends keyof SystemDesignAttemptForm>(key: K, value: SystemDesignAttemptForm[K]) {
    setAttemptForm((current) => ({ ...current, [key]: value }));
  }

  /**
   * Reuses a previous attempt prompt as the starting point for the current attempt.
   *
   * @param prompt - Prompt text to reuse.
   */
  function usePromptFromHistory(prompt: string) {
    setAttemptForm((current) => ({ ...current, prompt }));
  }

  /**
   * Creates a new System Design problem from the add page.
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
      const savedProblem = await createSystemDesignProblem(toCreateProblemRequest(problemForm));
      setProblems(current => [savedProblem, ...current.filter(problem => problem.id !== savedProblem.id)]);
      openProblem(savedProblem);
      await onChanged?.();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create System Design problem.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Updates the currently selected System Design problem.
   */
  async function saveProblemMetadata() {
    if (!selectedProblem) {
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const updatedProblem = await updateSystemDesignProblem(
        selectedProblem.id,
        toUpdateProblemRequest(problemForm, selectedProblem)
      );
      setProblems(current => current.map(problem => problem.id === updatedProblem.id ? updatedProblem : problem));
      setProblemForm(createProblemFormFromProblem(updatedProblem));
      await onChanged?.();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save System Design problem.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Records a new attempt for the selected System Design problem.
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
      await updateSystemDesignProblem(selectedProblem.id, metadata);
      await createPracticeSession(toPracticeRequest(selectedProblem.id, attemptForm));

      setAttemptForm(createEmptyAttemptForm(reviewSchedulePreset));
      await loadProblems();
      await onChanged?.();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save System Design attempt.");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Deletes the currently selected System Design problem.
   */
  async function handleDeleteProblem() {
    if (!selectedProblem) {
      return;
    }

    if (!confirmDelete(`System Design problem "${selectedProblem.title}"`)) {
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      await deleteSystemDesignProblem(selectedProblem.id);
      await loadProblems();
      await onChanged?.();
      returnToDashboard();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to delete System Design problem.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="tracker-page" aria-labelledby="system-design-title">
      {view === "dashboard" ? (
        <SystemDesignDashboard
          filters={filters}
          isLoading={isLoading}
          problems={problems}
          onAdd={openNewProblem}
          onFiltersChange={setFilters}
          onOpen={openProblem}
        />
      ) : null}

      {view === "new" ? (
        <SystemDesignCreatePage
          error={error}
          form={problemForm}
          isSaving={isSaving}
          onBack={returnToDashboard}
          onChange={updateProblemForm}
          onSubmit={handleCreateProblem}
          onUseTemplate={template && !problemForm.designMarkdown.trim()
            ? () => setProblemForm(current => ({
                ...current,
                designMarkdown: createDesignMarkdownFromTemplate(template)
              }))
            : undefined}
        />
      ) : null}

      {view === "detail" && selectedProblem ? (
        <SystemDesignDetailPage
          attemptForm={attemptForm}
          error={error}
          form={problemForm}
          isSaving={isSaving}
          problem={selectedProblem}
          onAttemptChange={updateAttemptForm}
          onAttemptSubmit={handleAttemptSubmit}
          onBack={returnToDashboard}
          onChange={updateProblemForm}
          onDelete={handleDeleteProblem}
          onSave={saveProblemMetadata}
          onUsePrompt={usePromptFromHistory}
        />
      ) : null}
    </section>
  );
}

/**
 * Props accepted by the System Design dashboard.
 */
interface SystemDesignDashboardProps {
  /** Current list filters. */
  filters: SystemDesignFilters;
  /** Whether System Design problems are loading. */
  isLoading: boolean;
  /** System Design problems shown in the dashboard. */
  problems: SystemDesignProblem[];
  /** Opens the add page. */
  onAdd: () => void;
  /** Updates list filters. */
  onFiltersChange: (filters: SystemDesignFilters) => void;
  /** Opens a problem detail page. */
  onOpen: (problem: SystemDesignProblem) => void;
}

/**
 * Renders the scan-first System Design dashboard.
 *
 * @param props - Component props.
 * @returns The System Design dashboard.
 */
function SystemDesignDashboard(props: SystemDesignDashboardProps) {
  const [peekId, setPeekId] = useState<string | null>(null);
  const tags = useMemo(() => [...new Set(props.problems.flatMap(problem => problem.tags))]
    .sort((a, b) => a.localeCompare(b)), [props.problems]);
  const sortedProblems = useMemo(() => {
    const { tag, sortByTag, lastPracticedSort } = props.filters;
    const problems = sortByLastPracticed(
      props.problems.filter(problem => !tag || problem.tags.includes(tag)),
      lastPracticedSort
    );
    if (!sortByTag) return problems;
    const firstTag = (problem: SystemDesignProblem) => problem.tags.reduce<string | undefined>(
      (first, tag) => !first || tag.localeCompare(first) < 0 ? tag : first, undefined
    );
    const firstTags = new Map(problems.map(problem => [problem.id, firstTag(problem)]));
    return problems.sort((a, b) => {
      const first = firstTags.get(a.id);
      const second = firstTags.get(b.id);
      return first && second ? first.localeCompare(second) : Number(!first) - Number(!second);
    });
  }, [props.filters, props.problems]);

  return (
    <>
      <div className="section-heading">
        <div>
          <p className="eyebrow">Interview practice</p>
          <h2 id="system-design-title">Problems</h2>
        </div>
        <button className="secondary-button" type="button" onClick={props.onAdd}>
          <ActionIcon label="Add problem" />Add problem
        </button>
      </div>

      <div className="panel tracker-toolbar problems-toolbar" aria-label="Problem filters">
        <label>
          Search
          <input
            value={props.filters.search}
            onChange={(event) => props.onFiltersChange({ ...props.filters, search: event.target.value })}
            placeholder="problem, source, tag..."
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
          Hashtag
          <select value={props.filters.tag} onChange={event => props.onFiltersChange({ ...props.filters, tag: event.target.value })}>
            <option value="">All tags</option>
            {props.filters.tag && !tags.includes(props.filters.tag) ? <option value={props.filters.tag}>#{props.filters.tag}</option> : null}
            {tags.map(tag => <option key={tag} value={tag}>#{tag}</option>)}
          </select>
        </label>
        <label>
          Sort by
          <select value={props.filters.sortByTag ? "tag" : props.filters.lastPracticedSort}
            onChange={event => {
              const value = event.target.value;
              props.onFiltersChange(value === "tag" ? { ...props.filters, sortByTag: true }
                : { ...props.filters, sortByTag: false, lastPracticedSort: value as LastPracticedSort });
            }}>
            <option value="tag">Hashtag A–Z</option>
            <option value="never-first">Never practiced first</option>
            <option value="oldest">Oldest practice first</option>
            <option value="newest">Newest practice first</option>
          </select>
        </label>
      </div>

      <section className="panel data-panel" aria-label="Problem records">
        {props.isLoading ? (
          <p className="empty-state">Loading problems...</p>
        ) : sortedProblems.length ? (
          <div className="record-table system-design-table">
            <div className="record-header">
              <span>Problem</span>
              <span>Tags</span>
              <span>Last practiced</span>
              <span>Next review</span>
              <span>Status</span>
              <span>Difficulty</span>
              <span>Attempts</span>
            </div>
            {sortedProblems.map((problem) => {
              const lastPracticedClass = getPracticeAgeClass(problem.lastPracticedAt);
              const nextReviewClass = getReviewDueClass(problem.nextReviewAt, problem.lastPracticedAt);

              return (
                <div className="problem-record" key={problem.id}>
                <button className="record-row" type="button" onClick={() => props.onOpen(problem)}>
                  <span>
                    <strong>{problem.title}</strong>
                    <small>{problem.source || "Personal"}</small>
                  </span>
                  <span className="tag-row compact">
                    {problem.tags.length ? problem.tags.map((tag) => <span key={tag}>#{tag}</span>) : <span>No tags</span>}
                  </span>
                  <span className={`date-chip ${lastPracticedClass}`}>{formatLastPracticed(problem.lastPracticedAt)}</span>
                  <span className={`date-chip ${nextReviewClass}`}>{formatNextReview(problem)}</span>
                  <span>{formatStatus(problem.status)}</span>
                  <span>{problem.difficulty}</span>
                  <span>{problem.totalAttempts}</span>
                </button>
                <button className="secondary-button compact-button problem-peek-button" type="button"
                  aria-expanded={peekId === problem.id} aria-label={`Peek at ${problem.title}`}
                  onClick={() => setPeekId(current => current === problem.id ? null : problem.id)}>Peek</button>
                {peekId === problem.id ? <div className="problem-peek wiki-article">
                  <h3>Statement</h3>
                  <ProblemMarkdown source={createDesignMarkdownFromProblem(problem) || problem.description || "No statement yet."} />
                  <h3>Sample solution</h3>
                  <ProblemMarkdown source={problem.sampleSolutionMarkdown || "No sample solution yet."} />
                  <button className="secondary-button compact-button" type="button" onClick={() => props.onOpen(problem)}>Edit problem</button>
                </div> : null}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="empty-state">No problems match this view.</p>
        )}
      </section>
    </>
  );
}

/**
 * Props accepted by the System Design create page.
 */
interface SystemDesignCreatePageProps {
  /** Current error message. */
  error: string | null;
  /** Editable problem form. */
  form: SystemDesignProblemForm;
  /** Whether the form is saving. */
  isSaving: boolean;
  /** Returns to the dashboard. */
  onBack: () => void;
  /** Updates one form field. */
  onChange: <K extends keyof SystemDesignProblemForm>(key: K, value: SystemDesignProblemForm[K]) => void;
  /** Handles problem creation. */
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onUseTemplate?: () => void;
}

/**
 * Renders the System Design add page.
 *
 * @param props - Component props.
 * @returns The System Design create page.
 */
function SystemDesignCreatePage(props: SystemDesignCreatePageProps) {
  return (
    <>
      <PageBackHeader eyebrow="New practice problem" title="Add problem" onBack={props.onBack} />
      {props.error ? <p className="error-banner">{props.error}</p> : null}
      <form className="system-design-layout" onSubmit={props.onSubmit}>
        <SystemDesignEditorPanel form={props.form} onChange={props.onChange}>
          {props.onUseTemplate ? <button className="secondary-button compact-button" type="button"
            onClick={props.onUseTemplate}>Use system design template</button> : null}
        </SystemDesignEditorPanel>
        <aside className="panel solve-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Setup</p>
              <h3>Metadata</h3>
            </div>
          </div>
          <SystemDesignMetadataFields form={props.form} onChange={props.onChange} />
          <button className="primary-button" type="submit" disabled={props.isSaving}>
            {props.isSaving ? "Saving..." : "Save problem"}
          </button>
        </aside>
      </form>
    </>
  );
}

/**
 * Props accepted by the System Design detail page.
 */
interface SystemDesignDetailPageProps {
  /** Current attempt form. */
  attemptForm: SystemDesignAttemptForm;
  /** Current error message. */
  error: string | null;
  /** Editable problem form. */
  form: SystemDesignProblemForm;
  /** Whether a request is saving. */
  isSaving: boolean;
  /** Selected System Design problem. */
  problem: SystemDesignProblem;
  /** Updates one attempt form field. */
  onAttemptChange: <K extends keyof SystemDesignAttemptForm>(key: K, value: SystemDesignAttemptForm[K]) => void;
  /** Handles attempt save. */
  onAttemptSubmit: (event: FormEvent<HTMLFormElement>) => void;
  /** Returns to the dashboard. */
  onBack: () => void;
  /** Updates one problem form field. */
  onChange: <K extends keyof SystemDesignProblemForm>(key: K, value: SystemDesignProblemForm[K]) => void;
  /** Deletes the selected problem. */
  onDelete: () => void;
  /** Saves problem metadata. */
  onSave: () => void;
  /** Reuses a prompt from a previous attempt. */
  onUsePrompt: (prompt: string) => void;
}

/**
 * Renders the System Design detail page where attempts and reflection are recorded.
 *
 * @param props - Component props.
 * @returns The System Design detail page.
 */
function SystemDesignDetailPage(props: SystemDesignDetailPageProps) {
  return (
    <>
      <PageBackHeader eyebrow="Practice problem" title={props.problem.title} onBack={props.onBack} />
      {props.error ? <p className="error-banner">{props.error}</p> : null}
      <div className="system-design-layout">
        <SystemDesignEditorPanel form={props.form} onChange={props.onChange} showExternalUrlTools showTagsEditor>
          <div className="editor-actions">
            <button className="secondary-button" type="button" onClick={props.onSave} disabled={props.isSaving}>
              <ActionIcon label="Save problem" />Save problem
            </button>
            <button className="danger-button" type="button" onClick={props.onDelete} disabled={props.isSaving}>
              <ActionIcon label="Delete" />Delete
            </button>
          </div>
        </SystemDesignEditorPanel>

        <aside className="panel solve-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Progress</p>
              <h3>Practice attempt</h3>
            </div>
          </div>

          <dl className="attempt-stats">
            <div>
              <dt>Attempts</dt>
              <dd>{props.problem.totalAttempts}</dd>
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
                placeholder="45"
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

            <AttemptScorecard
              value={props.attemptForm}
              onChange={(key, value) => props.onAttemptChange(key, value)}
            />

            <MarkdownEditor
              label="Prompt"
              value={props.attemptForm.prompt}
              onChange={(value) => props.onAttemptChange("prompt", value)}
              placeholder="Prompt for this attempt."
              variant="reflection"
            />

            <MarkdownEditor
              label="Reflection"
              value={props.attemptForm.reflectionMarkdown}
              onChange={(value) => props.onAttemptChange("reflectionMarkdown", value)}
              placeholder="What did you miss? What did you explain well?"
              variant="reflection"
            />

            <label>
              Notes
              <textarea
                className="medium-textarea expanding-textarea"
                value={props.attemptForm.notes}
                onChange={(event) => props.onAttemptChange("notes", event.target.value)}
                placeholder="Short attempt summary."
              />
            </label>

            <label>
              What helped
              <textarea
                className="medium-textarea expanding-textarea"
                value={props.attemptForm.whatHelped}
                onChange={(event) => props.onAttemptChange("whatHelped", event.target.value)}
                placeholder="Diagram, estimate, API-first thinking..."
              />
            </label>

            <label>
              What was difficult
              <textarea
                className="medium-textarea expanding-textarea"
                value={props.attemptForm.whatWasDifficult}
                onChange={(event) => props.onAttemptChange("whatWasDifficult", event.target.value)}
                placeholder="Tradeoffs, consistency, scaling bottleneck..."
              />
            </label>

            <label>
              Improve next
              <textarea
                className="medium-textarea expanding-textarea"
                value={props.attemptForm.improveNext}
                onChange={(event) => props.onAttemptChange("improveNext", event.target.value)}
                placeholder="One thing to drill next time."
              />
            </label>

            <button className="primary-button" type="submit" disabled={props.isSaving}>
              {props.isSaving ? "Saving attempt..." : "Save attempt"}
            </button>
          </form>

          <SystemDesignAttemptHistory problem={props.problem} onUsePrompt={props.onUsePrompt} />
        </aside>
      </div>
    </>
  );
}

/**
 * Props accepted by the System Design editor panel.
 */
interface SystemDesignEditorPanelProps {
  /** Editable problem form. */
  form: SystemDesignProblemForm;
  /** Optional action content. */
  children?: ReactNode;
  /** Whether external URL controls should be shown inside the editor. */
  showExternalUrlTools?: boolean;
  /** Whether tag controls should be shown inside the editor. */
  showTagsEditor?: boolean;
  /** Updates one form field. */
  onChange: <K extends keyof SystemDesignProblemForm>(key: K, value: SystemDesignProblemForm[K]) => void;
}

/**
 * Renders the left-side System Design markdown editor.
 *
 * @param props - Component props.
 * @returns The System Design editor panel.
 */
function SystemDesignEditorPanel(props: SystemDesignEditorPanelProps) {
  return (
    <section className="panel problem-panel" aria-label="Problem editor">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Problem workspace</p>
          <h3>{props.form.title || "Untitled problem"}</h3>
        </div>
        {props.children}
      </div>

      <label>
        Title
        <input
          value={props.form.title}
          onChange={(event) => props.onChange("title", event.target.value)}
          placeholder="e.g. Explain Bayes’ theorem"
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
            placeholder="behavioral, statistics, probability"
          />
        </label>
      ) : null}

      <MarkdownEditor
        label="Statement"
        value={props.form.designMarkdown}
        onChange={(value) => props.onChange("designMarkdown", value)}
        placeholder="Question, context, examples, or constraints."
        variant="document"
      />
      <details className="problem-solution">
        <summary>Sample solution</summary>
        {props.form.sampleSolutionMarkdown.trim() ? <div className="wiki-article">
          <ProblemMarkdown source={props.form.sampleSolutionMarkdown} />
        </div> : null}
        <MarkdownEditor label="Edit sample solution" value={props.form.sampleSolutionMarkdown}
          onChange={value => props.onChange("sampleSolutionMarkdown", value)}
          placeholder="Write an example answer or worked solution in Markdown." />
      </details>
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
 * Props accepted by System Design metadata fields.
 */
interface SystemDesignMetadataFieldsProps {
  /** Editable problem form. */
  form: SystemDesignProblemForm;
  /** Updates one form field. */
  onChange: <K extends keyof SystemDesignProblemForm>(key: K, value: SystemDesignProblemForm[K]) => void;
}

/**
 * Renders System Design problem metadata controls.
 *
 * @param props - Component props.
 * @returns Metadata form fields.
 */
function SystemDesignMetadataFields(props: SystemDesignMetadataFieldsProps) {
  return (
    <>
      <label>
        Source
        <input
          value={props.form.source}
          onChange={(event) => props.onChange("source", event.target.value)}
          placeholder="System Design Primer"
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
          placeholder="behavioral, statistics, probability"
        />
      </label>

      <label>
        Description
        <textarea
          className="medium-textarea expanding-textarea"
          value={props.form.description}
          onChange={(event) => props.onChange("description", event.target.value)}
          placeholder="Short reminder for the dashboard."
        />
      </label>
    </>
  );
}

/**
 * Props accepted by the markdown editor.
 */
interface MarkdownEditorProps {
  /** Editor label. */
  label: string;
  /** Markdown text value. */
  value: string;
  /** Placeholder text. */
  placeholder: string;
  /** Editor size variant. */
  variant?: "document" | "reflection";
  /** Updates markdown text. */
  onChange: (value: string) => void;
}

/**
 * Renders a markdown textarea.
 *
 * @param props - Component props.
 * @returns The markdown editor.
 */
function MarkdownEditor(props: MarkdownEditorProps) {
  const textareaClassName =
    props.variant === "document"
      ? "system-design-document-textarea expanding-textarea"
      : "medium-textarea expanding-textarea";

  return (
    <label className="markdown-editor">
      <span>{props.label}</span>
      <textarea
        className={textareaClassName}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        placeholder={props.placeholder}
        spellCheck={false}
      />
    </label>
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
 * Props accepted by the attempt history component.
 */
interface SystemDesignAttemptHistoryProps {
  /** Selected System Design problem. */
  problem: SystemDesignProblem;
  /** Reuses a previous prompt in the current attempt form. */
  onUsePrompt: (prompt: string) => void;
}

/**
 * Renders prior System Design attempts.
 *
 * @param props - Component props.
 * @returns Attempt history.
 */
function SystemDesignAttemptHistory(props: SystemDesignAttemptHistoryProps) {
  return (
    <div className="history-panel">
      <h3>History</h3>
      {hasAnyText(props.problem.reflectionMarkdown, props.problem.whatHelped, props.problem.whatWasDifficult, props.problem.improveNext) ? (
        <details className="solution-peek attempt-history-entry">
          <summary>
            <span>Saved design notes</span>
            <span>Legacy memory</span>
          </summary>
          <div className="attempt-history-grid">
            <SystemDesignHistoryField label="Reflection" value={props.problem.reflectionMarkdown} />
            <SystemDesignHistoryField label="What helped" value={props.problem.whatHelped} />
            <SystemDesignHistoryField label="What was difficult" value={props.problem.whatWasDifficult} />
            <SystemDesignHistoryField label="Improve next" value={props.problem.improveNext} />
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
              <AttemptScorecardSummary value={session} />
              {hasText(session.prompt) ? (
                <div className="history-entry-actions">
                  <button className="secondary-button" type="button" onClick={() => props.onUsePrompt(session.prompt ?? "")}>
                    Use prompt
                  </button>
                </div>
              ) : null}
              {hasAnyText(session.prompt, session.notes, session.whatHelped, session.whatWasDifficult, session.improveNext) ? (
                <div className="attempt-history-grid">
                  <SystemDesignHistoryField label="Prompt" value={session.prompt} />
                  <SystemDesignHistoryField label="Reflection" value={session.notes} />
                  <SystemDesignHistoryField label="What helped" value={session.whatHelped} />
                  <SystemDesignHistoryField label="What was difficult" value={session.whatWasDifficult} />
                  <SystemDesignHistoryField label="Improve next" value={session.improveNext} />
                </div>
              ) : (
                <p className="empty-state compact-empty">No reflection captured for this attempt.</p>
              )}
            </details>
          ))}
        </div>
      ) : (
        <p className="empty-state">No attempts yet.</p>
      )}
    </div>
  );
}

/**
 * Props accepted by a System Design history field.
 */
interface SystemDesignHistoryFieldProps {
  /** Field label. */
  label: string;
  /** Optional field value. */
  value?: string | null;
}

/**
 * Renders one non-empty history field.
 *
 * @param props - Component props.
 * @returns A labeled history field when it has content.
 */
function SystemDesignHistoryField(props: SystemDesignHistoryFieldProps) {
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
 * Creates one editable markdown document from the default System Design template.
 *
 * @param template - Optional default System Design template.
 * @returns A single markdown document for the large editor.
 */
function createDesignMarkdownFromTemplate(template: SystemDesignProblemTemplate | null) {
  if (!template) {
    return "";
  }

  return [
    template.promptMarkdown,
    formatMarkdownSection("Functional requirements", template.functionalRequirementsMarkdown),
    formatMarkdownSection("Non-functional requirements", template.nonFunctionalRequirementsMarkdown),
    formatMarkdownSection("Constraints", template.constraintsMarkdown),
    "## Capacity estimates",
    "## API design",
    "## Data model",
    "## Architecture",
    "## Scaling strategy",
    "## Tradeoffs"
  ]
    .filter((section) => section.trim())
    .join("\n\n");
}

/**
 * Creates one editable markdown document from a persisted System Design problem.
 *
 * @param problem - Existing System Design problem.
 * @returns A single markdown document that preserves older split fields.
 */
function createDesignMarkdownFromProblem(problem: SystemDesignProblem) {
  return [
    problem.promptMarkdown ?? "",
    formatMarkdownSection("Functional requirements", problem.functionalRequirementsMarkdown),
    formatMarkdownSection("Non-functional requirements", problem.nonFunctionalRequirementsMarkdown),
    formatMarkdownSection("Constraints", problem.constraintsMarkdown),
    formatMarkdownSection("Capacity estimates", problem.capacityEstimatesMarkdown),
    formatMarkdownSection("API design", problem.apiDesignMarkdown),
    formatMarkdownSection("Data model", problem.dataModelMarkdown),
    formatMarkdownSection("Architecture", problem.architectureMarkdown),
    formatMarkdownSection("Scaling strategy", problem.scalingStrategyMarkdown),
    formatMarkdownSection("Tradeoffs", problem.tradeoffsMarkdown)
  ]
    .filter((section) => section.trim())
    .join("\n\n");
}

/**
 * Wraps optional markdown content in a section heading.
 *
 * @param title - Section heading text.
 * @param value - Optional markdown content.
 * @returns A heading and body when content exists.
 */
function formatMarkdownSection(title: string, value?: string | null) {
  const trimmedValue = value?.trim();

  return trimmedValue ? `## ${title}\n${trimmedValue}` : "";
}

/**
 * Creates a problem form from an existing System Design problem.
 *
 * @param problem - Existing System Design problem.
 * @returns Editable System Design problem form.
 */
function createProblemFormFromProblem(problem: SystemDesignProblem): SystemDesignProblemForm {
  return {
    title: problem.title,
    source: problem.source ?? "",
    externalUrl: problem.externalUrl ?? "",
    difficulty: problem.difficulty,
    tagsText: problem.tags.join(", "),
    description: problem.description ?? "",
    designMarkdown: problem.promptMarkdown ?? "",
    sampleSolutionMarkdown: problem.sampleSolutionMarkdown ?? "",
    reflectionMarkdown: problem.reflectionMarkdown ?? "",
    whatHelped: problem.whatHelped ?? "",
    whatWasDifficult: problem.whatWasDifficult ?? "",
    improveNext: problem.improveNext ?? ""
  };
}

/**
 * Converts the problem form into a create request.
 *
 * @param form - Editable System Design problem form.
 * @returns System Design create request payload.
 */
function toCreateProblemRequest(form: SystemDesignProblemForm): CreateSystemDesignProblemRequest {
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    source: form.source.trim(),
    externalUrl: form.externalUrl.trim(),
    difficulty: form.difficulty,
    tags: parseTags(form.tagsText),
    promptMarkdown: form.designMarkdown.trim(),
    sampleSolutionMarkdown: form.sampleSolutionMarkdown.trim(),
    functionalRequirementsMarkdown: "",
    nonFunctionalRequirementsMarkdown: "",
    constraintsMarkdown: "",
    capacityEstimatesMarkdown: "",
    apiDesignMarkdown: "",
    dataModelMarkdown: "",
    architectureMarkdown: "",
    scalingStrategyMarkdown: "",
    tradeoffsMarkdown: "",
    reflectionMarkdown: form.reflectionMarkdown.trim(),
    whatHelped: form.whatHelped.trim(),
    whatWasDifficult: form.whatWasDifficult.trim(),
    improveNext: form.improveNext.trim()
  };
}

/**
 * Converts the problem form into an update request.
 *
 * @param form - Editable System Design problem form.
 * @param problem - Current persisted System Design problem.
 * @returns System Design update request payload.
 */
function toUpdateProblemRequest(
  form: SystemDesignProblemForm,
  problem: SystemDesignProblem
): UpdateSystemDesignProblemRequest {
  return {
    ...toCreateProblemRequest(form),
    functionalRequirementsMarkdown: problem.functionalRequirementsMarkdown ?? undefined,
    nonFunctionalRequirementsMarkdown: problem.nonFunctionalRequirementsMarkdown ?? undefined,
    constraintsMarkdown: problem.constraintsMarkdown ?? undefined,
    capacityEstimatesMarkdown: problem.capacityEstimatesMarkdown ?? undefined,
    apiDesignMarkdown: problem.apiDesignMarkdown ?? undefined,
    dataModelMarkdown: problem.dataModelMarkdown ?? undefined,
    architectureMarkdown: problem.architectureMarkdown ?? undefined,
    scalingStrategyMarkdown: problem.scalingStrategyMarkdown ?? undefined,
    tradeoffsMarkdown: problem.tradeoffsMarkdown ?? undefined,
    status: problem.status,
    confidence: problem.confidence
  };
}

/**
 * Converts an attempt form into a practice request.
 *
 * @param problemId - System Design problem identifier.
 * @param form - Editable attempt form.
 * @returns Practice session creation payload.
 */
function toPracticeRequest(problemId: string, form: SystemDesignAttemptForm): CreatePracticeSessionRequest {
  const durationMinutes = Number(form.durationMinutes);
  const durationMs = Number.isFinite(durationMinutes) && durationMinutes > 0 ? durationMinutes * 60 * 1000 : undefined;

  return {
    learningItemId: problemId,
    outcome: form.outcome,
    confidence: form.confidence ? Number(form.confidence) : null,
    durationMs,
    nextReviewAt: toNextReviewTimestamp(form.nextReviewAt),
    clarifiedRequirements: form.clarifiedRequirements,
    foundEdgeCases: form.foundEdgeCases,
    explainedComplexity: form.explainedComplexity,
    testedSolution: form.testedSolution,
    communicatedTradeoffs: form.communicatedTradeoffs,
    prompt: form.prompt.trim(),
    notes: form.notes.trim() || form.reflectionMarkdown.trim(),
    whatHelped: form.whatHelped.trim(),
    whatWasDifficult: form.whatWasDifficult.trim(),
    improveNext: form.improveNext.trim()
  };
}

/**
 * Creates an empty System Design attempt form with the default next review date.
 *
 * @param reviewSchedulePreset - Selected default review interval.
 * @returns Editable System Design attempt form.
 */
function createEmptyAttemptForm(reviewSchedulePreset: ReviewSchedulePreset): SystemDesignAttemptForm {
  return {
    outcome: "Completed",
    confidence: "",
    durationMinutes: "",
    nextReviewAt: createDefaultNextReviewDate(reviewSchedulePreset),
    ...emptyAttemptScorecard,
    prompt: "",
    notes: "",
    reflectionMarkdown: "",
    whatHelped: "",
    whatWasDifficult: "",
    improveNext: ""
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
 * Converts an API status into display text.
 *
 * @param status - Status value.
 * @returns Human-readable status.
 */
function formatStatus(status: string) {
  return status.replace(/([A-Z])/g, " $1").trim();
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
 * @param problem - System Design problem with review metadata.
 * @returns Human-readable review text.
 */
function formatNextReview(problem: SystemDesignProblem) {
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
