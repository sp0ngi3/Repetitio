import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { DashboardActivity } from "./DashboardActivity";
import type { Dashboard } from "./types";

it("shows active days and the leading area, and expands the period with exact counts", () => {
  const activity = Array.from({ length: 28 }, (_, index) => ({
    date: `2026-11-${String(index + 1).padStart(2, "0")}`,
    basics: 0, dsa: index === 4 ? 4 : 0, problems: 0, flashcards: 0,
    wiki: index === 27 ? 2 : 0, wikiQuizAnswers: index === 27 ? 5 : 0, wikiFlashcardAnswers: index === 27 ? 3 : 0
  }));
  const dashboard: Dashboard = { activity, practicesToday: 2, practicesThisWeek: 2,
    dueReviewCount: 0, neverPracticedCount: 0, dueReviews: [], recentPractice: [], interviewPlan: [], weaknessMap: [] };
  render(<DashboardActivity dashboard={dashboard} />);
  expect(screen.getByText("You studied on 1 of the last 7 days")).toBeInTheDocument();
  expect(screen.getByText("Most practiced: Wiki")).toBeInTheDocument();
  expect(screen.getByText("5 quiz answers · 3 flashcards reviewed")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "28 days" }));
  expect(screen.getByRole("button", { name: "28 days" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("Most practiced: DSA")).toBeInTheDocument();
  const trend = screen.getByRole("region", { name: "Practice by day" });
  fireEvent.click(within(trend).getByText("Daily counts"));
  expect(within(trend).getAllByRole("term")).toHaveLength(28);
});
