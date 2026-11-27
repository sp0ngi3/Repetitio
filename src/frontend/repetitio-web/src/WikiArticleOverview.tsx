import { useEffect, useMemo, useState } from "react";
import { getWikiStudy } from "./api";
import { ActionIcon } from "./ActionIcon";
import type { WikiStudyPageProgress } from "./types";
import "./wiki.css";

const pageSize = 12;

function groupByTree(pages: WikiStudyPageProgress[]) {
  const archived = new Set(pages.filter(page => page.isArchived).map(page => page.path));
  const trees = new Map<string, { title: string; articles: WikiStudyPageProgress[] }>();
  for (const page of [...pages].sort((a, b) => a.path.localeCompare(b.path))) {
    const segments = page.path.split("/");
    if (segments.some((_, index) => archived.has(segments.slice(0, index + 1).join("/")))) continue;
    const root = segments[0];
    let tree = trees.get(root);
    if (!tree) {
      tree = { title: root, articles: [] };
      trees.set(root, tree);
    }
    if (segments.length === 1) tree.title = page.title;
    tree.articles.push(page);
  }
  return trees;
}

export function WikiArticleOverview({ onOpenArticle, onBack }: {
  onOpenArticle: (id: string) => void;
  onBack: () => void;
}) {
  const [articles, setArticles] = useState<WikiStudyPageProgress[] | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selectedTree, setSelectedTree] = useState<string>();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    getWikiStudy().then(result => {
      if (active) setArticles(result.pages);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [revision]);

  const trees = useMemo(() => groupByTree(articles ?? []), [articles]);
  const treeKey = selectedTree ?? trees.keys().next().value ?? "";
  const branch = treeKey ? trees.get(treeKey)?.articles ?? [] : [...trees.values()].flatMap(tree => tree.articles);
  const query = search.trim().toLowerCase();
  const matches = branch.filter(article => (article.title + " " + article.path).toLowerCase().includes(query));
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const goldenCount = branch.filter(article => article.isGolden).length;
  const modes = branch.flatMap(article => article.modes);
  const checks = modes.reduce((sum, mode) => sum + mode.total, 0);
  const covered = modes.reduce((sum, mode) => sum + mode.covered, 0);

  return <section className="panel data-panel wiki-article-overview" aria-labelledby="wiki-article-overview-title">
    <header className="section-heading">
      <h2 id="wiki-article-overview-title">Wiki progress</h2>
      <button type="button" className="secondary-button compact-button" onClick={onBack}><ActionIcon label="Previous" />Overview</button>
    </header>
    {error ? <p className="error-banner" role="alert">Unable to load Wiki progress.{" "}
      <button type="button" className="text-button" onClick={() => { setError(false); setRevision(value => value + 1); }}>Retry</button>
    </p> : null}
    {!articles && !error ? <p role="status">Loading Wiki progress...</p> : null}
    {articles ? <>
      {trees.size ? <>
        <div className="wiki-overview-controls">
          <label>Topic tree<select value={treeKey} onChange={event => { setSelectedTree(event.target.value); setPage(1); }}>
            <option value="">All trees</option>
            {[...trees].map(([key, tree]) => <option key={key} value={key}>{tree.title}</option>)}
          </select></label>
          <label>Find an article<input type="search" value={search}
            onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        </div>
        <p>{branch.length} {branch.length === 1 ? "article" : "articles"} · {goldenCount} Golden
          {checks ? ` · ${covered} / ${checks} checks covered` : ""}</p>
        <ul className="stack-list">
          {matches.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(article => {
            const availableModes = article.modes.filter(mode => mode.total > 0);
            return <li className="list-row" key={article.id}>
              <div>
                <strong>{article.title}{article.isGolden ? " · ★ Golden" : ""}</strong>
                <small>{article.path}</small>
                {availableModes.length ? <span>{availableModes.map(mode =>
                  `${mode.kind === "quiz" ? "Quiz" : "Flashcards"} ${Math.min(mode.completedRounds ?? 0, 6)}/6`).join(" · ")}
                  {!article.effectiveReviewEnabled ? " · Tracking off" : ""}</span> : null}
              </div>
              <button type="button" className="secondary-button compact-button" aria-label={`Open article ${article.title}`}
                onClick={() => onOpenArticle(article.id)}>Open</button>
            </li>;
          })}
        </ul>
        {!matches.length ? <p className="empty-state">No articles match your search.</p> : null}
        {pageCount > 1 ? <div className="pagination-row">
          <button type="button" className="secondary-button compact-button" disabled={currentPage === 1}
            onClick={() => setPage(currentPage - 1)}><ActionIcon label="Previous" />Previous</button>
          <span>{currentPage} / {pageCount} · {matches.length} articles</span>
          <button type="button" className="secondary-button compact-button" disabled={currentPage === pageCount}
            onClick={() => setPage(currentPage + 1)}><ActionIcon label="Next" />Next</button>
        </div> : null}
      </> : <p className="empty-state">No active Wiki articles yet.</p>}
    </> : null}
  </section>;
}
