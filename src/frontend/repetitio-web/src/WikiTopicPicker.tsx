import { useEffect, useMemo, useState } from "react";
import { getWikiTree } from "./api";
import type { WikiTreeNode } from "./types";

export function WikiTopicPicker({ value, currentTitle, emptyLabel, allowUnlinked, onChange }: {
  value: string;
  currentTitle?: string;
  emptyLabel: string;
  allowUnlinked?: boolean;
  onChange: (id: string) => void;
}) {
  const [topics, setTopics] = useState<WikiTreeNode[] | null>(null);
  const [search, setSearch] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void getWikiTree(true).then(nodes => {
      if (current) setTopics(nodes);
    }).catch(() => {
      if (current) setFailed(true);
    });
    return () => { current = false; };
  }, [attempt]);

  const options = useMemo(() => {
    const byId = new Map((topics ?? []).map(topic => [topic.id, topic]));
    return (topics ?? []).map(topic => {
      const titles = [topic.title];
      const seen = new Set([topic.id]);
      for (let parent = topic.parentId ? byId.get(topic.parentId) : undefined;
        parent && !seen.has(parent.id);
        parent = parent.parentId ? byId.get(parent.parentId) : undefined) {
        seen.add(parent.id);
        titles.unshift(parent.title);
      }
      return { id: topic.id, title: titles.join(" / ") };
    });
  }, [topics]);

  const term = search.trim().toLocaleLowerCase();
  const matches = options.filter(topic => topic.title.toLocaleLowerCase().includes(term));
  const visible = matches.slice(0, 40);
  const current = options.find(topic => topic.id === value);

  return <div className="wiki-topic-picker">
    <label>
      Find Wiki topic
      <input type="search" value={search} onChange={event => setSearch(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault(); }}
        placeholder="Search tree or article title" />
    </label>
    <label>
      Wiki topic
      <select value={value} onChange={event => onChange(event.target.value)}>
        <option value="">{emptyLabel}</option>
        {allowUnlinked && <option value="unlinked">Without a Wiki link</option>}
        {value && value !== "unlinked" && !visible.some(topic => topic.id === value) &&
          <option value={value}>{current?.title ?? currentTitle ?? "Selected topic"}</option>}
        {visible.map(topic => <option value={topic.id} key={topic.id}>{topic.title}</option>)}
      </select>
    </label>
    {failed ? <button className="secondary-button" type="button" onClick={() => {
      setFailed(false);
      setAttempt(n => n + 1);
    }}>Retry loading Wiki topics</button> : !topics ? <small role="status">Loading Wiki topics…</small>
      : matches.length > visible.length ? <small>Showing {visible.length} of {matches.length}. Refine the search to see other topics.</small>
      : !matches.length ? <small>No Wiki topics found.</small> : null}
  </div>;
}
