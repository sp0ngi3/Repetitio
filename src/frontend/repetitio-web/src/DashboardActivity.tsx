import { useState } from "react";
import type { Dashboard, DashboardPracticeDay } from "./types";
import "./dashboardActivity.css";

const areas = [
  { key: "dsa", label: "DSA" },
  { key: "problems", label: "Problems" },
  { key: "basics", label: "Basics" },
  { key: "flashcards", label: "Flashcards" },
  { key: "wiki", label: "Wiki" }
] as const;

const totalSessions = (day: DashboardPracticeDay) => areas.reduce((sum, area) => sum + day[area.key], 0);
const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const displayDate = (date: string) => shortDate.format(new Date(date + "T00:00:00Z"));

export function DashboardActivity({ dashboard }: { dashboard: Dashboard | null }) {
  const [range, setRange] = useState<7 | 28>(7);
  const days = dashboard?.activity?.slice(-range) ?? [];
  const totals = days.map(totalSessions);
  const peak = Math.max(1, ...totals);
  const total = totals.reduce((sum, count) => sum + count, 0);
  const activeDays = totals.filter(count => count > 0).length;
  const rankedAreas = areas.map(area => ({
    ...area, count: days.reduce((sum, day) => sum + day[area.key], 0)
  })).sort((a, b) => b.count - a.count);
  const quizAnswers = days.reduce((sum, day) => sum + day.wikiQuizAnswers, 0);
  const flashcardAnswers = days.reduce((sum, day) => sum + day.wikiFlashcardAnswers, 0);

  if (!days.length) return null;
  const recent = dashboard?.activity?.slice(-7) ?? [];
  const previous = dashboard?.activity?.slice(-14, -7) ?? [];
  const recentTotal = recent.reduce((sum, day) => sum + totalSessions(day), 0);
  const previousTotal = previous.reduce((sum, day) => sum + totalSessions(day), 0);
  const recentActive = recent.filter(day => totalSessions(day) > 0).length;
  const increase = recentTotal - previousTotal;

  return <section className="dashboard-activity" aria-labelledby="dashboard-activity-title">
    <header className="section-heading">
      <h2 id="dashboard-activity-title">Study activity</h2>
      <div className="dashboard-period" role="group" aria-label="Activity period">
        {([7, 28] as const).map(days => <button key={days} className="secondary-button compact-button" type="button"
          aria-pressed={range === days} onClick={() => setRange(days)}>{days} days</button>)}
      </div>
    </header>
    <div className="dashboard-week-highlight">
      <div>
        <strong>{recentActive ? `You studied on ${recentActive} of the last 7 days` : "Your next study session starts the week’s activity"}</strong>
        {previous.length === 7 && previousTotal > 0 && increase > 0
          ? <span>{increase} more {increase === 1 ? "session" : "sessions"} than the previous 7 days</span>
          : null}
      </div>
      <div className="dashboard-week-days" aria-label="Study days in the last seven days">
        {recent.map(day => <span key={day.date} data-active={totalSessions(day) > 0}
          aria-label={`${displayDate(day.date)}: ${totalSessions(day)} sessions`}
          title={`${displayDate(day.date)} · ${totalSessions(day)} sessions`}>{day.date.slice(-2)}</span>)}
      </div>
    </div>
    <div className="dashboard-activity-grid">
      <section className="panel data-panel dashboard-chart-panel" aria-labelledby="dashboard-trend-title">
        <h3 id="dashboard-trend-title">Practice by day</h3>
        <p className="dashboard-chart-summary"><strong>{total}</strong> {total === 1 ? "session" : "sessions"} · {activeDays} active {activeDays === 1 ? "day" : "days"}</p>
        <div className="dashboard-trend" aria-hidden="true">
          <div className="dashboard-chart-axis"><span>{peak}</span><span>0</span></div>
          <div className="dashboard-chart-columns">
            {days.map((day, index) => <div key={day.date} className="dashboard-chart-day"
              title={`${displayDate(day.date)} · ${totals[index]} sessions`}>
              {totals[index] > 0 ? <span className="dashboard-chart-bar" style={{ height: `${totals[index] / peak * 100}%` }} /> : null}
            </div>)}
          </div>
        </div>
        <div className="dashboard-chart-dates" aria-hidden="true">
          <span>{displayDate(days[0].date)}</span><span>{displayDate(days[days.length - 1].date)}</span>
        </div>
        <details className="dashboard-daily-detail">
          <summary>Daily counts</summary>
          <dl>{days.map((day, index) => <div key={day.date}><dt>{displayDate(day.date)}</dt><dd>{totals[index]}</dd></div>)}</dl>
        </details>
      </section>
      <section className="panel data-panel dashboard-chart-panel" aria-labelledby="dashboard-area-title">
        <h3 id="dashboard-area-title">Practice by area</h3>
        <p className="dashboard-chart-summary">{rankedAreas[0].count > (rankedAreas[1]?.count ?? 0)
          ? `Most practiced: ${rankedAreas[0].label}` : "Sessions in the selected period"}</p>
        <ul className="dashboard-area-list">
          {rankedAreas.map(area => <li key={area.key}>
            <span>{area.label}</span><strong>{area.count}</strong>
            <div className="dashboard-area-track" aria-hidden="true">
              <span style={{ width: `${total ? area.count / total * 100 : 0}%` }} />
            </div>
          </li>)}
        </ul>
        <div className="dashboard-wiki-breakdown">
          <strong>Wiki</strong>
          <span>{quizAnswers} quiz {quizAnswers === 1 ? "answer" : "answers"} · {flashcardAnswers} {flashcardAnswers === 1 ? "flashcard" : "flashcards"} reviewed</span>
        </div>
      </section>
    </div>
  </section>;
}
