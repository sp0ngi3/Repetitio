/**
 * Learning domains supported by the backend.
 */
export type LearningItemType = "Basics" | "Dsa" | "SystemDesign" | "Flashcard";

/**
 * Notebook areas supported by the notes module.
 */
export type NoteArea = "Dsa" | "SystemDesign" | "Other";

/**
 * Progress states supported by the backend.
 */
export type LearningItemStatus = "NotStarted" | "InProgress" | "Completed" | "Mastered";

/**
 * Difficulty values supported by the backend.
 */
export type LearningDifficulty = "Unknown" | "Easy" | "Medium" | "Hard";

/**
 * Practice outcomes supported by the backend.
 */
export type PracticeOutcome = "Failed" | "Partial" | "Completed" | "Passed";

/** Detailed review of one DSA interview; missing on legacy attempts. */
export interface DsaInterviewReview {
  restatedProblem: boolean;
  askedConstraints: boolean;
  discussedApproaches: boolean;
  statedComplexity: boolean;
  receivedGoAhead: boolean;
  talkedThroughCode: boolean;
  meaningfulNames: boolean;
  cleanModularCode: boolean;
  handledEdgeCases: boolean;
  walkedThroughExample: boolean;
  testedEdgeCases: boolean;
  fixedBugs: boolean;
  discussedOptimizations: boolean;
  problemSolving: number | null;
  communication: number | null;
  speed: number | null;
  dsa: number | null;
  coding: number | null;
}

/**
 * Represents the lightweight API health response.
 */
export interface HealthStatus {
  /** Service status reported by the API. */
  status: string;
  /** UTC date and time when the health check was created. */
  checkedAt: string;
  /** Whether the database connection is reachable from the API. */
  databaseConnected: boolean;
}

/**
 * Represents a learning item returned by the API.
 */
export interface LearningItem {
  /** Unique learning item identifier. */
  id: string;
  /** Learning domain. */
  type: LearningItemType;
  /** Display title. */
  title: string;
  /** Optional longer description. */
  description?: string | null;
  /** Current progress state. */
  status: LearningItemStatus;
  /** Rough item difficulty. */
  difficulty: LearningDifficulty;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
  /** Creation date and time. */
  createdAt: string;
  /** Last update date and time. */
  updatedAt: string;
  /** Last practice date and time. */
  lastPracticedAt?: string | null;
  /** Next review date and time. */
  nextReviewAt?: string | null;
  /** Assigned tag names. */
  tags: string[];
  /** Total recorded practice attempts. */
  totalAttempts: number;
}

/**
 * Represents the payload used to create a learning item.
 */
export interface CreateLearningItemRequest {
  /** Learning domain. */
  type: LearningItemType;
  /** Display title. */
  title: string;
  /** Optional longer description. */
  description?: string;
  /** Rough item difficulty. */
  difficulty: LearningDifficulty;
  /** Tag names to assign. */
  tags: string[];
}

/**
 * Represents the payload used to create a practice session.
 */
export interface CreatePracticeSessionRequest {
  /** Practiced learning item identifier. */
  learningItemId: string;
  /** Optional session start date and time. */
  startedAt?: string;
  /** Optional session completion date and time. */
  completedAt?: string;
  /** Optional duration in milliseconds. */
  durationMs?: number;
  /** Session outcome. */
  outcome: PracticeOutcome;
  /** Confidence value from 1 to 5. */
  confidence?: number | null;
  /** Whether requirements were clarified during the attempt. */
  clarifiedRequirements?: boolean;
  /** Whether edge cases were found during the attempt. */
  foundEdgeCases?: boolean;
  /** Whether complexity was explained during the attempt. */
  explainedComplexity?: boolean;
  /** Whether the solution was tested during the attempt. */
  testedSolution?: boolean;
  /** Whether tradeoffs were communicated during the attempt. */
  communicatedTradeoffs?: boolean;
  interviewReview?: DsaInterviewReview | null;
  /** Optional next review date selected for the practiced item. */
  nextReviewAt?: string;
  /** Approach used during the attempt. */
  approach?: string;
  /** Prompt used during the attempt. */
  prompt?: string;
  /** Free-form notes. */
  notes?: string;
  /** Source code submitted or drafted during the attempt. */
  sourceCode?: string;
  /** What helped during the attempt. */
  whatHelped?: string;
  /** What was difficult during the attempt. */
  whatWasDifficult?: string;
  /** What should be improved next time. */
  improveNext?: string;
}

/**
 * Represents a built-in Basics exercise.
 */
export interface BasicExercise {
  /** Stable exercise slug. */
  slug: string;
  /** Related learning item identifier used for practice tracking. */
  learningItemId: string;
  /** Exercise title. */
  title: string;
  /** Programming language used by the exercise. */
  language: string;
  /** Rough exercise difficulty. */
  difficulty: LearningDifficulty;
  /** Exercise instructions. */
  instructions: string;
  /** Detailed problem statement. */
  problemStatement: string;
  /** Worked examples for the exercise. */
  examples: string;
  /** Input constraints for the exercise. */
  constraints: string;
  /** Suggested test cases for local practice. */
  testCases: string;
  /** Short explanation of the intended approach. */
  approachGuide: string;
  /** Starter code shown to the user. */
  starterCode: string;
  /** Function signature expected by the exercise. */
  functionSignature: string;
  /** Reference solution that can be peeked by the user. */
  referenceSolution: string;
  iterativeSolution?: string | null;
  /** Assigned tag names. */
  tags: string[];
  /** Current progress state. */
  status: LearningItemStatus;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
  /** Last practice date and time. */
  lastPracticedAt?: string | null;
  /** Next review date and time. */
  nextReviewAt?: string | null;
  /** Total recorded practice attempts. */
  totalAttempts: number;
  /** Total successful solve attempts. */
  successfulAttempts: number;
  /** Practice sessions recorded for the exercise. */
  practiceSessions: PracticeSession[];
}

/**
 * Represents a Basics code execution request.
 */
export interface ExecuteBasicExerciseRequest {
  /** C# source code to compile and run. */
  sourceCode: string;
  /** Optional execution timeout in milliseconds. */
  timeoutMs?: number;
}

/**
 * Represents one automated Basics test result.
 */
export interface BasicExerciseTestResult {
  /** Test case name. */
  name: string;
  /** Whether the test passed. */
  passed: boolean;
  /** Expected output for the test. */
  expected: string;
  /** Actual output from the submitted solution. */
  actual: string;
  /** Optional runtime error message. */
  error?: string | null;
}

/**
 * Represents the compilation and automated test result for a Basics submission.
 */
export interface ExecuteBasicExerciseResponse {
  /** Whether the source code compiled successfully. */
  compiled: boolean;
  /** Whether execution exceeded the timeout. */
  timedOut: boolean;
  /** Whether every automated test passed. */
  passed: boolean;
  /** Optional compiler output. */
  compilerOutput?: string | null;
  /** Optional runtime output. */
  runtimeOutput?: string | null;
  /** Automated test results. */
  testResults: BasicExerciseTestResult[];
}

/**
 * Represents a learning item due for review.
 */
export interface DueReviewItem {
  /** Unique learning item identifier. */
  id: string;
  /** Display title. */
  title: string;
  /** Learning domain. */
  type: LearningItemType;
  /** Last practice date and time. */
  lastPracticedAt?: string | null;
  /** Next review date and time. */
  nextReviewAt?: string | null;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
  /** Saved learning session to open for due flashcard reviews. */
  learningSessionId?: string | null;
  /** Saved learning session name to open for due flashcard reviews. */
  learningSessionName?: string | null;
}

/**
 * Represents a recorded practice session.
 */
export interface PracticeSession {
  /** Unique practice session identifier. */
  id: string;
  /** Practiced learning item identifier. */
  learningItemId: string;
  /** Practiced learning item title. */
  learningItemTitle: string;
  /** Session start date and time. */
  startedAt: string;
  /** Session completion date and time. */
  completedAt?: string | null;
  /** Duration in milliseconds. */
  durationMs?: number | null;
  /** Session outcome. */
  outcome: PracticeOutcome;
  /** Confidence value from 1 to 5. */
  confidence?: number | null;
  /** Whether requirements were clarified during the attempt. */
  clarifiedRequirements: boolean;
  /** Whether edge cases were found during the attempt. */
  foundEdgeCases: boolean;
  /** Whether complexity was explained during the attempt. */
  explainedComplexity: boolean;
  /** Whether the solution was tested during the attempt. */
  testedSolution: boolean;
  /** Whether tradeoffs were communicated during the attempt. */
  communicatedTradeoffs: boolean;
  interviewReview?: DsaInterviewReview | null;
  /** Approach used during the attempt. */
  approach?: string | null;
  /** Prompt used during the attempt. */
  prompt?: string | null;
  /** Free-form notes. */
  notes?: string | null;
  /** Source code submitted or drafted during the attempt. */
  sourceCode?: string | null;
  /** What helped during the attempt. */
  whatHelped?: string | null;
  /** What was difficult during the attempt. */
  whatWasDifficult?: string | null;
  /** What should be improved next time. */
  improveNext?: string | null;
  /** Creation date and time. */
  createdAt: string;
}

/**
 * Represents the dashboard overview returned by the API.
 */
export interface Dashboard {
  activity?: DashboardPracticeDay[];
  wikiDueReviewCount?: number;
  wikiNeverPracticedCount?: number;
  /** Number of sessions created today. */
  practicesToday: number;
  /** Number of sessions created during the last seven days. */
  practicesThisWeek: number;
  /** Number of items due for review. */
  dueReviewCount: number;
  /** Number of items that have never been practiced. */
  neverPracticedCount: number;
  /** Items due for review. */
  dueReviews: DueReviewItem[];
  /** Short prioritized interview practice plan. */
  interviewPlan: InterviewPlanItem[];
  /** Practice weakness summaries grouped by tag. */
  weaknessMap: WeaknessTag[];
  /** Recent practice sessions. */
  recentPractice: PracticeSession[];
}

export interface DashboardPracticeDay {
  date: string;
  basics: number;
  dsa: number;
  problems: number;
  flashcards: number;
  wiki: number;
  wikiQuizAnswers: number;
  wikiFlashcardAnswers: number;
}

/**
 * Represents one recommended practice item for today.
 */
export interface InterviewPlanItem {
  /** Unique learning item identifier. */
  id: string;
  /** Display title. */
  title: string;
  /** Learning domain. */
  type: LearningItemType;
  /** Assigned tag names. */
  tags: string[];
  /** Why this item was selected. */
  reason: string;
  /** Last practice date and time. */
  lastPracticedAt?: string | null;
  /** Next review date and time. */
  nextReviewAt?: string | null;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
  /** Total recorded practice attempts. */
  totalAttempts: number;
  /** Saved learning session to open when this plan item is a flashcard. */
  learningSessionId?: string | null;
  /** Saved learning session name to open when this plan item is a flashcard. */
  learningSessionName?: string | null;
}

/**
 * Represents a tag-level weakness summary.
 */
export interface WeaknessTag {
  /** Tag name. */
  tag: string;
  /** Number of learning items with this tag. */
  itemCount: number;
  /** Average confidence across tagged items. */
  averageConfidence?: number | null;
  /** Number of failed or partial attempts. */
  failedOrPartialAttempts: number;
  /** Most recent practice date and time. */
  lastPracticedAt?: string | null;
  /** Concrete item to open for this weakness tag. */
  drillTarget?: WeaknessDrillTarget | null;
  /** Recent improvement notes for this tag. */
  improveNextSamples: string[];
}

/**
 * Represents the concrete learning item to open for a weakness tag.
 */
export interface WeaknessDrillTarget {
  /** Unique learning item identifier. */
  id: string;
  /** Display title. */
  title: string;
  /** Learning domain. */
  type: LearningItemType;
  /** Last practice date and time. */
  lastPracticedAt?: string | null;
  /** Next review date and time. */
  nextReviewAt?: string | null;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
  /** Saved learning session to open when this target is a flashcard. */
  learningSessionId?: string | null;
  /** Saved learning session name to open when this target is a flashcard. */
  learningSessionName?: string | null;
}

/**
 * Represents the payload used to create a DSA problem.
 */
export interface CreateDsaProblemRequest {
  /** Problem title. */
  title: string;
  /** Optional short description. */
  description?: string;
  /** Problem source, such as LeetCode or a book. */
  source?: string;
  /** External problem URL. */
  externalUrl?: string;
  /** Rough problem difficulty. */
  difficulty: LearningDifficulty;
  /** Tag names to assign. */
  tags: string[];
  /** Problem statement or prompt. */
  problemStatement?: string;
  /** Test cases captured by the user. */
  testCases?: string;
  /** Assumptions made before solving. */
  assumptions?: string;
  /** Chosen solving approach. */
  approach?: string;
  /** Free-form personal notes. */
  notes?: string;
  /** What helped solve the problem. */
  whatHelped?: string;
  /** What was difficult about the problem. */
  whatWasDifficult?: string;
  /** What should be improved on the next attempt. */
  improveNext?: string;
  /** What should be known after solving the problem. */
  knowledgeChecklist?: string;
  /** Questions the user should have asked while solving. */
  questionsToAsk?: string;
  /** Missed mental steps from the solving process. */
  missedMentalSteps?: string;
  /** Expected time complexity. */
  expectedTimeComplexity?: string;
  /** Expected space complexity. */
  expectedSpaceComplexity?: string;
}

/**
 * Represents the payload used to update a DSA problem.
 */
export interface UpdateDsaProblemRequest extends CreateDsaProblemRequest {
  /** Current progress state. */
  status: LearningItemStatus;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
}

/**
 * Represents one new DSA problem in a batch import payload.
 */
export interface ImportDsaProblemRequest {
  /** Problem title. */
  title: string;
  /** Optional short description. */
  description?: string;
  /** Problem source, such as LeetCode or a book. */
  source?: string;
  /** External problem URL. */
  externalUrl?: string;
  /** Rough problem difficulty. */
  difficulty: LearningDifficulty;
  /** Tag names to assign. */
  tags: string[];
  /** Problem statement or prompt. */
  problemStatement?: string;
  /** Test cases captured before solving. */
  testCases?: string;
  /** Assumptions or constraints known before solving. */
  assumptions?: string;
  /** Expected time complexity when known from the prompt or source. */
  expectedTimeComplexity?: string;
  /** Expected space complexity when known from the prompt or source. */
  expectedSpaceComplexity?: string;
}

/**
 * Represents the payload used to import many DSA problems.
 */
export interface ImportDsaProblemsRequest {
  /** DSA problems to import. */
  problems: ImportDsaProblemRequest[];
}

/**
 * Represents the result of importing many DSA problems.
 */
export interface ImportDsaProblemsResponse {
  /** Number of problems requested by the import. */
  requestedCount: number;
  /** Number of problems created by the import. */
  importedCount: number;
  /** Imported DSA problem identifiers. */
  problemIds: string[];
  /** Imported DSA problems. */
  problems: DsaProblem[];
}

/**
 * Represents the payload used to save a DSA solution.
 */
export interface CreateDsaSolutionRequest {
  /** Programming language used by the solution. */
  language: string;
  /** Source code for the solution. */
  sourceCode: string;
  /** Explanation of the solution. */
  explanation?: string;
  /** Time complexity. */
  timeComplexity?: string;
  /** Space complexity. */
  spaceComplexity?: string;
}

/**
 * Represents a saved DSA solution.
 */
export interface DsaSolution {
  /** Unique solution identifier. */
  id: string;
  /** Programming language used by the solution. */
  language: string;
  /** Source code for the solution. */
  sourceCode: string;
  /** Explanation of the solution. */
  explanation?: string | null;
  /** Time complexity. */
  timeComplexity?: string | null;
  /** Space complexity. */
  spaceComplexity?: string | null;
  /** Creation date and time. */
  createdAt: string;
}

/**
 * Represents a DSA problem returned by the API.
 */
export interface DsaProblem {
  /** Related learning item identifier. */
  id: string;
  /** Problem title. */
  title: string;
  /** Optional short description. */
  description?: string | null;
  /** Current progress state. */
  status: LearningItemStatus;
  /** Rough problem difficulty. */
  difficulty: LearningDifficulty;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
  /** Last practice date and time. */
  lastPracticedAt?: string | null;
  /** Next review date and time. */
  nextReviewAt?: string | null;
  /** Number of recorded attempts. */
  totalAttempts: number;
  /** Number of successful attempts. */
  successfulAttempts: number;
  /** Problem source, such as LeetCode or a book. */
  source?: string | null;
  /** External problem URL. */
  externalUrl?: string | null;
  /** Assigned tag names. */
  tags: string[];
  /** Problem statement or prompt. */
  problemStatement?: string | null;
  /** Test cases captured by the user. */
  testCases?: string | null;
  /** Assumptions made before solving. */
  assumptions?: string | null;
  /** Chosen solving approach. */
  approach?: string | null;
  /** Free-form personal notes. */
  notes?: string | null;
  /** What helped solve the problem. */
  whatHelped?: string | null;
  /** What was difficult about the problem. */
  whatWasDifficult?: string | null;
  /** What should be improved on the next attempt. */
  improveNext?: string | null;
  /** What should be known after solving the problem. */
  knowledgeChecklist?: string | null;
  /** Questions the user should have asked while solving. */
  questionsToAsk?: string | null;
  /** Missed mental steps from the solving process. */
  missedMentalSteps?: string | null;
  /** Expected time complexity. */
  expectedTimeComplexity?: string | null;
  /** Expected space complexity. */
  expectedSpaceComplexity?: string | null;
  /** Saved solutions for the problem. */
  solutions: DsaSolution[];
  /** Practice sessions recorded for the problem. */
  practiceSessions: PracticeSession[];
}

/**
 * Represents the default DSA reflection template returned by the API.
 */
export interface DsaProblemTemplate {
  /** Problem statement template. */
  problemStatement: string;
  /** Test cases template. */
  testCases: string;
  /** Assumptions template. */
  assumptions: string;
  /** Approach template. */
  approach: string;
  /** Knowledge checklist template. */
  knowledgeChecklist: string;
  /** Self-question template. */
  questionsToAsk: string;
  /** Missed mental steps template. */
  missedMentalSteps: string;
}

/**
 * Represents the payload used to create a System Design problem.
 */
export interface CreateSystemDesignProblemRequest {
  /** Problem title. */
  title: string;
  /** Optional short description. */
  description?: string;
  /** Problem source, such as a course or interview list. */
  source?: string;
  /** External problem URL. */
  externalUrl?: string;
  /** Rough problem difficulty. */
  difficulty: LearningDifficulty;
  /** Tag names to assign. */
  tags: string[];
  /** Markdown prompt or scenario. */
  promptMarkdown?: string;
  sampleSolutionMarkdown?: string;
  /** Functional requirements in markdown. */
  functionalRequirementsMarkdown?: string;
  /** Non-functional requirements in markdown. */
  nonFunctionalRequirementsMarkdown?: string;
  /** Constraints and assumptions in markdown. */
  constraintsMarkdown?: string;
  /** Capacity estimates in markdown. */
  capacityEstimatesMarkdown?: string;
  /** API design notes in markdown. */
  apiDesignMarkdown?: string;
  /** Data model notes in markdown. */
  dataModelMarkdown?: string;
  /** Architecture notes in markdown. */
  architectureMarkdown?: string;
  /** Scaling strategy notes in markdown. */
  scalingStrategyMarkdown?: string;
  /** Tradeoff notes in markdown. */
  tradeoffsMarkdown?: string;
  /** Reflection notes in markdown. */
  reflectionMarkdown?: string;
  /** What helped solve or explain the design. */
  whatHelped?: string;
  /** What was difficult about the design. */
  whatWasDifficult?: string;
  /** What should be improved on the next attempt. */
  improveNext?: string;
}

/**
 * Represents the payload used to update a System Design problem.
 */
export interface UpdateSystemDesignProblemRequest extends CreateSystemDesignProblemRequest {
  /** Current progress state. */
  status: LearningItemStatus;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
}

/**
 * Represents a System Design problem returned by the API.
 */
export interface SystemDesignProblem {
  /** Related learning item identifier. */
  id: string;
  /** Problem title. */
  title: string;
  /** Optional short description. */
  description?: string | null;
  /** Current progress state. */
  status: LearningItemStatus;
  /** Rough problem difficulty. */
  difficulty: LearningDifficulty;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
  /** Last practice date and time. */
  lastPracticedAt?: string | null;
  /** Next review date and time. */
  nextReviewAt?: string | null;
  /** Number of recorded attempts. */
  totalAttempts: number;
  /** Number of successful attempts. */
  successfulAttempts: number;
  /** Problem source, such as a course or interview list. */
  source?: string | null;
  /** External problem URL. */
  externalUrl?: string | null;
  /** Assigned tag names. */
  tags: string[];
  /** Markdown prompt or scenario. */
  promptMarkdown?: string | null;
  sampleSolutionMarkdown?: string | null;
  /** Functional requirements in markdown. */
  functionalRequirementsMarkdown?: string | null;
  /** Non-functional requirements in markdown. */
  nonFunctionalRequirementsMarkdown?: string | null;
  /** Constraints and assumptions in markdown. */
  constraintsMarkdown?: string | null;
  /** Capacity estimates in markdown. */
  capacityEstimatesMarkdown?: string | null;
  /** API design notes in markdown. */
  apiDesignMarkdown?: string | null;
  /** Data model notes in markdown. */
  dataModelMarkdown?: string | null;
  /** Architecture notes in markdown. */
  architectureMarkdown?: string | null;
  /** Scaling strategy notes in markdown. */
  scalingStrategyMarkdown?: string | null;
  /** Tradeoff notes in markdown. */
  tradeoffsMarkdown?: string | null;
  /** Reflection notes in markdown. */
  reflectionMarkdown?: string | null;
  /** What helped solve or explain the design. */
  whatHelped?: string | null;
  /** What was difficult about the design. */
  whatWasDifficult?: string | null;
  /** What should be improved on the next attempt. */
  improveNext?: string | null;
  /** Practice sessions recorded for the problem. */
  practiceSessions: PracticeSession[];
}

/**
 * Represents the default System Design markdown template returned by the API.
 */
export interface SystemDesignProblemTemplate {
  /** Prompt template. */
  promptMarkdown: string;
  /** Functional requirements template. */
  functionalRequirementsMarkdown: string;
  /** Non-functional requirements template. */
  nonFunctionalRequirementsMarkdown: string;
  /** Constraints template. */
  constraintsMarkdown: string;
  /** Reflection template. */
  reflectionMarkdown: string;
}

/**
 * Represents the payload used to create a flashcard.
 */
export interface CreateFlashcardRequest {
  /** Flashcard title. */
  title: string;
  /** Question shown on the front side. */
  question: string;
  /** Explanation shown on the back side. */
  explanation: string;
  /** Optional source. */
  source?: string;
  /** Optional short description. */
  description?: string;
  /** Rough flashcard difficulty. */
  difficulty: LearningDifficulty;
  /** Tag names to assign. */
  tags: string[];
}

/**
 * Represents the payload used to import many flashcards.
 */
export interface ImportFlashcardBatchRequest {
  /** Flashcards to import. */
  flashcards: CreateFlashcardRequest[];
  /** Whether saved learning sessions should be created from imported flashcards. */
  createLearningSessions?: boolean;
  /** Optional base name for automatically created saved learning sessions. */
  learningSessionName?: string;
  /** Maximum number of imported flashcards in one automatically created saved learning session. */
  learningSessionSize?: number;
}

/**
 * Represents the result of importing many flashcards.
 */
export interface ImportFlashcardBatchResponse {
  /** Number of flashcards requested by the import. */
  requestedCount: number;
  /** Number of flashcards created by the import. */
  importedCount: number;
  /** Imported flashcard identifiers. */
  flashcardIds: string[];
  /** Saved learning sessions created from the imported flashcards. */
  createdLearningSessions: FlashcardDeckSummary[];
}

/**
 * Represents the payload used to update a flashcard.
 */
export interface UpdateFlashcardRequest extends CreateFlashcardRequest {
  /** Current progress state. */
  status: LearningItemStatus;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
}

/**
 * Represents a flashcard returned by the API.
 */
export interface Flashcard {
  isArchived?: boolean;
  /** Related learning item identifier. */
  id: string;
  /** Flashcard title. */
  title: string;
  /** Optional short description. */
  description?: string | null;
  /** Question shown on the front side. */
  question: string;
  /** Explanation shown on the back side. */
  explanation: string;
  /** Optional source. */
  source?: string | null;
  /** Current progress state. */
  status: LearningItemStatus;
  /** Rough flashcard difficulty. */
  difficulty: LearningDifficulty;
  /** Current confidence value from 1 to 5. */
  confidence?: number | null;
  /** Last practice date and time. */
  lastPracticedAt?: string | null;
  /** Next review date and time. */
  nextReviewAt?: string | null;
  /** Assigned tag names. */
  tags: string[];
  /** Saved learning sessions that contain this flashcard. */
  learningSessions: FlashcardDeckMembership[];
  /** Total recorded reviews. */
  totalReviews: number;
  /** Total known reviews. */
  knownReviews: number;
  /** Practice sessions recorded for the flashcard. */
  practiceSessions: PracticeSession[];
}

/**
 * Represents one saved learning session that contains a flashcard.
 */
export interface FlashcardDeckMembership {
  /** Saved learning session identifier. */
  id: string;
  /** Saved learning session name. */
  name: string;
}

/**
 * Represents the payload used to save a flashcard deck.
 */
export interface WikiSessionLink {
  id: string;
  title: string;
}

export interface SaveFlashcardDeckRequest {
  wikiPageId?: string;
  unlinkWikiPage?: boolean;
  /** Deck name. */
  name: string;
  /** Optional deck description. */
  description?: string;
  /** Default number of cards to review in one run. */
  defaultSessionSize: number;
  /** Selected flashcard identifiers. */
  flashcardIds: string[];
  newFlashcards?: CreateFlashcardRequest[];
}

/**
 * Represents a saved flashcard deck returned by the API.
 */
export interface FlashcardDeck {
  wikiLink?: WikiSessionLink | null;
  isArchived?: boolean;
  /** Deck identifier. */
  id: string;
  /** Deck name. */
  name: string;
  /** Optional deck description. */
  description?: string | null;
  /** Selected flashcards. */
  cards: Flashcard[];
  /** Default number of cards to review in one run. */
  defaultSessionSize: number;
  /** Number of completed runs for this saved session. */
  totalRuns: number;
  /** Number of reviews submitted from this saved session. */
  totalReviews: number;
  /** Number of known answers submitted from this saved session. */
  knownReviews: number;
  /** Date and time when this saved session was last practiced. */
  lastPracticedAt?: string | null;
  /** Next review date for this saved session. */
  nextReviewAt?: string | null;
  /** Creation date and time. */
  createdAt: string;
  /** Last update date and time. */
  updatedAt: string;
  /** Tag names represented by this saved learning session. */
  tags: string[];
}

/**
 * Represents a saved flashcard learning session summary returned by list endpoints.
 */
export interface FlashcardDeckSummary {
  wikiLink?: WikiSessionLink | null;
  isArchived?: boolean;
  /** Deck identifier. */
  id: string;
  /** Deck name. */
  name: string;
  /** Optional deck description. */
  description?: string | null;
  /** Number of selected flashcards. */
  cardCount: number;
  /** Default number of cards to review in one run. */
  defaultSessionSize: number;
  /** Number of completed runs for this saved session. */
  totalRuns: number;
  /** Number of reviews submitted from this saved session. */
  totalReviews: number;
  /** Number of known answers submitted from this saved session. */
  knownReviews: number;
  /** Date and time when this saved session was last practiced. */
  lastPracticedAt?: string | null;
  /** Next review date for this saved session. */
  nextReviewAt?: string | null;
  /** Creation date and time. */
  createdAt: string;
  /** Last update date and time. */
  updatedAt: string;
  /** Tag names represented by this saved learning session. */
  tags: string[];
}

/**
 * Represents a paged flashcard API response.
 */
export interface PagedFlashcardResponse {
  /** Flashcards on the current page. */
  items: Flashcard[];
  /** Tag facets for the current search and fixed filters. */
  tags: string[];
  /** Total number of matching flashcards. */
  totalCount: number;
  /** Current one-based page number. */
  page: number;
  /** Number of requested flashcards per page. */
  pageSize: number;
}

/**
 * Represents a paged saved flashcard learning session API response.
 */
export interface PagedFlashcardDeckResponse {
  /** Saved learning sessions on the current page. */
  items: FlashcardDeckSummary[];
  /** Tag facets for the current search. */
  tags: string[];
  /** Total number of matching saved learning sessions. */
  totalCount: number;
  /** Current one-based page number. */
  page: number;
  /** Number of requested saved sessions per page. */
  pageSize: number;
}

/**
 * Represents one completed flashcard review.
 */
export interface CompleteFlashcardReviewRequest {
  /** Reviewed flashcard identifier. */
  flashcardId: string;
  /** Whether the answer was known. */
  knewAnswer: boolean;
  /** Optional confidence value from 1 to 5. */
  confidence?: number | null;
}

/**
 * Represents the payload submitted after a flashcard learning session.
 */
export interface CompleteFlashcardSessionRequest {
  /** Optional deck identifier used for the session. */
  deckId?: string | null;
  /** Optional notes for created practice sessions. */
  notes?: string;
  /** Completed card reviews. */
  reviews: CompleteFlashcardReviewRequest[];
}

/**
 * Represents the saved flashcard learning session summary.
 */
export interface CompleteFlashcardSessionResponse {
  /** Number of saved reviews. */
  savedReviews: number;
  /** Number of known answers. */
  knownAnswers: number;
  /** Number of missed answers. */
  missedAnswers: number;
}

/**
 * Represents backup manifest metadata returned by the API.
 */
export interface BackupManifest {
  /** Application name that produced the backup. */
  application: string;
  /** Backup manifest schema version. */
  schemaVersion: number;
  /** UTC date and time when the backup was created. */
  createdAt: string;
  /** Database schema version captured by the backup. */
  databaseSchemaVersion: string;
}

/**
 * Represents the current backup system status.
 */
export interface BackupStatus {
  /** Configured SQLite database path. */
  databasePath: string;
  /** Whether the SQLite database file exists. */
  databaseExists: boolean;
  /** Configured backup directory path. */
  backupDirectory: string;
  /** Current database schema version. */
  databaseSchemaVersion: string;
}

/**
 * Represents backup validation results.
 */
export interface BackupValidation {
  /** Whether the backup is valid for the current app. */
  isValid: boolean;
  /** Validation message. */
  message: string;
  /** Parsed backup manifest, when available. */
  manifest?: BackupManifest | null;
}

/**
 * Represents the result of importing a backup.
 */
export interface ImportBackupResult {
  /** Whether the import completed. */
  imported: boolean;
  /** Import result message. */
  message: string;
  /** Name of the automatic pre-import backup. */
  preImportBackupFileName?: string | null;
  /** Validation result created before import. */
  validation: BackupValidation;
}

/**
 * Represents an editable note page returned by the API.
 */
export interface NotePage {
  /** Unique note page identifier. */
  id: string;
  /** Notebook area the page belongs to. */
  area: NoteArea;
  /** Note page title. */
  title: string;
  /** Editable markdown content. */
  contentMarkdown: string;
  /** Manual display order inside the notebook area. */
  sortOrder: number;
  /** Creation date and time. */
  createdAt: string;
  /** Last update date and time. */
  updatedAt: string;
}

/**
 * Represents the payload used to create a note page.
 */
export interface CreateNotePageRequest {
  /** Notebook area the page belongs to. */
  area: NoteArea;
  /** Note page title. */
  title: string;
  /** Editable markdown content. */
  contentMarkdown?: string;
}

/**
 * Represents the payload used to update a note page.
 */
export interface UpdateNotePageRequest extends CreateNotePageRequest {
  /** Manual display order inside the notebook area. */
  sortOrder: number;
}

/**
 * Represents one wiki page returned by the API.
 */
export interface WikiPage {
  /** Whether the user has manually marked this page as studied. */
  isStudied: boolean;
  isGolden?: boolean;
  reviewEnabled?: boolean;
  reviewIntervalDays?: number | null;
  /** Unique wiki page identifier. */
  id: string;
  /** Optional parent wiki page identifier. */
  parentId?: string | null;
  /** Page title. */
  title: string;
  /** URL-friendly slug unique within the parent page. */
  slug: string;
  /** Slash-separated wiki path. */
  path: string;
  /** Zero-based tree depth. */
  depth: number;
  /** Manual display order inside the parent page. */
  sortOrder: number;
  /** Short page summary. */
  summary?: string | null;
  /** Editable markdown content. */
  contentMarkdown: string;
  /** Whether the page is archived. */
  isArchived: boolean;
  /** Number of direct child pages. */
  childCount: number;
  /** Creation date and time. */
  createdAt: string;
  /** Last update date and time. */
  updatedAt: string;
  /** Loose sources attached to the page. */
  sources: WikiSource[];
  /** Lightweight quiz questions attached to the page. */
  quizQuestions: WikiQuizQuestion[];
  /** Lightweight flashcards attached to the page. */
  flashcards: WikiFlashcard[];
}

export interface WikiStudyModeProgress {
  completedRounds?: number;
  kind: "quiz" | "flashcard";
  total: number;
  covered: number;
  correct: number;
  lastPracticedAt: string | null;
  lastCompletedAt: string | null;
  nextReviewAt: string | null;
}

export interface WikiStudyPageProgress {
  isGolden?: boolean;
  id: string;
  parentId: string | null;
  title: string;
  path: string;
  isArchived: boolean;
  reviewEnabled: boolean;
  effectiveReviewEnabled: boolean;
  intervalDays: number | null;
  modes: WikiStudyModeProgress[];
}

export interface WikiStudyOverview {
  intervalDays: number;
  pages: WikiStudyPageProgress[];
  history: { id: string; completedAt: string; answered: number; correct: number }[];
}

export interface WikiStudyAnswerRequest {
  pageId: string;
  itemId: string;
  kind: "quiz" | "flashcard";
  optionId?: string;
  knew?: boolean;
}

export interface WikiJsonPage extends WikiPage {
  children: WikiJsonPage[];
  images: { id: string; fileName: string | null; reference: string; url: string; sha256: string | null; occurrences: number; lines: number[] }[];
}

export interface WikiJsonDocument { pages: WikiJsonPage[]; }
export interface WikiJsonPageUpdate { id: string; expectedUpdatedAt: string | null; page: UpdateWikiPageRequest; isNew?: boolean; }
export interface WikiJsonUpdateRequest { updates: WikiJsonPageUpdate[]; allowImageRemoval: boolean; }

export interface UpdateWikiPracticeRequest {
  expectedUpdatedAt: string;
  quizQuestions: WikiQuizQuestionRequest[];
  flashcards: WikiFlashcardRequest[];
}

/**
 * Represents one loose source attached to a wiki page.
 */
export interface WikiSource {
  /** Unique source identifier. */
  id: string;
  /** Source title. */
  title: string;
  /** Source type, such as book, article, course, paper, video, or notes. */
  type?: string | null;
  /** Optional author or publisher. */
  author?: string | null;
  /** Optional URL. */
  url?: string | null;
  /** Optional source locator, such as chapter, page, section, or timestamp. */
  locator?: string | null;
  /** Optional notes about the source. */
  notes?: string | null;
  /** Manual display order inside the page. */
  sortOrder: number;
}

/**
 * Represents one lightweight wiki quiz question.
 */
export interface WikiQuizQuestion {
  /** Unique quiz question identifier. */
  id: string;
  /** Quiz prompt. */
  prompt: string;
  /** Optional explanation shown after answering. */
  explanation?: string | null;
  /** Manual display order inside the page. */
  sortOrder: number;
  /** Answer options. */
  options: WikiQuizOption[];
}

/**
 * Represents one lightweight wiki quiz option.
 */
export interface WikiQuizOption {
  /** Unique answer option identifier. */
  id: string;
  /** Answer option text. */
  text: string;
  /** Whether this option is correct. */
  isCorrect: boolean;
  /** Manual display order inside the question. */
  sortOrder: number;
}

/**
 * Represents one lightweight wiki flashcard.
 */
export interface WikiFlashcard {
  /** Unique flashcard identifier. */
  id: string;
  /** Front side. */
  front: string;
  /** Back side. */
  back: string;
  /** Manual display order inside the page. */
  sortOrder: number;
}

/**
 * Represents one locally stored wiki image.
 */
export interface WikiImage {
  /** Unique image identifier. */
  id: string;
  /** Sanitized original file name. */
  fileName: string;
  /** Image media type. */
  contentType: string;
  /** Image size in bytes. */
  sizeBytes: number;
  /** SHA-256 digest used for deduplication. */
  sha256: string;
  /** API URL that returns the image bytes. */
  url: string;
  /** Portable markdown snippet for embedding the image. */
  markdownSnippet: string;
  /** Creation date and time. */
  createdAt: string;
}

/**
 * Represents one wiki page in the navigation tree.
 */
export interface WikiTreeNode {
  /** Whether the user has manually marked this page as studied. */
  isStudied: boolean;
  isGolden?: boolean;
  /** Unique wiki page identifier. */
  id: string;
  /** Optional parent wiki page identifier. */
  parentId?: string | null;
  /** Page title. */
  title: string;
  /** Slash-separated wiki path. */
  path: string;
  /** Zero-based tree depth. */
  depth: number;
  /** Manual display order inside the parent page. */
  sortOrder: number;
  /** Last update date and time. */
  updatedAt: string;
}

/**
 * Represents the payload used to create a wiki page.
 */
export interface CreateWikiPageRequest {
  /** Optional parent wiki page identifier. */
  parentId?: string | null;
  /** Page title. */
  title: string;
  /** Optional URL-friendly slug. */
  slug?: string;
  /** Short page summary. */
  summary?: string;
  /** Editable markdown content. */
  contentMarkdown?: string;
  /** Loose sources attached to the page. */
  sources?: WikiSourceRequest[];
  /** Lightweight quiz questions attached to the page. */
  quizQuestions?: WikiQuizQuestionRequest[];
  /** Lightweight flashcards attached to the page. */
  flashcards?: WikiFlashcardRequest[];
}

/**
 * Represents the payload used to update a wiki page.
 */
export interface UpdateWikiPageRequest extends CreateWikiPageRequest {
  /** Manual display order inside the parent page. */
  sortOrder: number;
  /** Whether the page is archived. */
  isArchived: boolean;
}

/**
 * Represents one nested wiki page in an import payload.
 */
export interface ImportWikiPageNodeRequest {
  /** Page title. */
  title: string;
  /** Optional URL-friendly slug. */
  slug?: string;
  /** Short page summary. */
  summary?: string;
  /** Editable markdown content. */
  contentMarkdown?: string;
  /** Loose sources attached to the page. */
  sources?: WikiSourceRequest[];
  /** Lightweight quiz questions attached to the page. */
  quizQuestions?: WikiQuizQuestionRequest[];
  /** Lightweight flashcards attached to the page. */
  flashcards?: WikiFlashcardRequest[];
  /** Nested child pages. */
  children?: ImportWikiPageNodeRequest[];
}

/**
 * Represents one loose wiki source request.
 */
export interface WikiSourceRequest {
  /** Source title. */
  title: string;
  /** Source type, such as book, article, course, paper, video, or notes. */
  type?: string;
  /** Optional author or publisher. */
  author?: string;
  /** Optional URL. */
  url?: string;
  /** Optional source locator, such as chapter, page, section, or timestamp. */
  locator?: string;
  /** Optional notes about the source. */
  notes?: string;
}

/**
 * Represents one lightweight wiki quiz question request.
 */
export interface WikiQuizQuestionRequest {
  /** Quiz prompt. */
  prompt: string;
  /** Optional explanation shown after answering. */
  explanation?: string;
  /** Answer options. */
  options: WikiQuizOptionRequest[];
}

/**
 * Represents one lightweight wiki quiz answer option request.
 */
export interface WikiQuizOptionRequest {
  /** Answer option text. */
  text: string;
  /** Whether this option is correct. */
  isCorrect: boolean;
}

/**
 * Represents one lightweight wiki flashcard request.
 */
export interface WikiFlashcardRequest {
  /** Front side. */
  front: string;
  /** Back side. */
  back: string;
}

/**
 * Represents a batch wiki import payload.
 */
export interface ImportWikiPagesRequest {
  /** Optional parent page identifier for imported root nodes. */
  parentId?: string | null;
  /** Imported root pages. */
  pages: ImportWikiPageNodeRequest[];
}

/**
 * Represents a batch wiki import result.
 */
export interface ImportWikiPagesResponse {
  /** Number of imported pages including children. */
  importedCount: number;
  /** Imported root pages. */
  rootPages: WikiPage[];
}

/**
 * Represents a paged wiki API response.
 */
export interface PagedWikiPageResponse {
  /** Wiki pages on the current page. */
  items: WikiPage[];
  /** Total number of matching wiki pages. */
  totalCount: number;
  /** Current one-based page number. */
  page: number;
  /** Number of requested wiki pages per page. */
  pageSize: number;
}
