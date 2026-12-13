import { useEffect, useRef, useState } from "react";
import { getScans } from "../api.js";
import FilterPill from "../components/FilterPill.jsx";
import Highlight from "../components/Highlight.jsx";

const PAGE_SIZE = 25;

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "all", label: "All time" },
];
const STATUSES = [
  { value: "all", label: "All" },
  { value: "entered", label: "Entered", color: "#2e7d4f" },
  { value: "denied", label: "Denied", color: "#b23a3a" },
  { value: "incomplete", label: "Missing COR or photo", color: "#b8892b" },
];

// What happened to each scan, shown as a badge
const OUTCOMES = {
  verified: { label: "Verified", tone: "bg-ok/10 text-ok" },
  let_in: { label: "Let in by guard", tone: "bg-brass/15 text-brass" },
  guard_denied: { label: "Denied by guard", tone: "bg-bad/10 text-bad" },
  unrecognized: { label: "QR not recognized", tone: "bg-bad/10 text-bad" },
  denied: { label: "Denied", tone: "bg-bad/10 text-bad" },
};

const th = "bg-paper px-4 py-3 text-sm font-semibold text-muted";
const td = "border-b border-line px-4 py-3.5";

/* ---------- Small pieces ---------- */

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

function RefreshIcon({ spinning }) {
  return (
    <svg viewBox="0 0 24 24" className={`size-4 ${spinning ? "animate-spin" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.3-5.6" />
      <path d="M20 4v5h-5" />
    </svg>
  );
}

// Waits a moment after typing stops, so the server is not asked on every keystroke
function useDebounced(value, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

const dayKey = (iso) => iso.slice(0, 10);

function dayLabel(key) {
  const day = new Date(key + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return day.toLocaleDateString("en-PH", { weekday: "long", month: "short", day: "numeric" });
}

const timeLabel = (iso) => new Date(iso).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });

// The student's name and number, or a note when the scan has no student
function StudentName({ scan, query }) {
  return (
    <>
      {scan.name ? (
        <p className="truncate font-medium" title={scan.name}>
          <Highlight text={scan.name} query={query} />
        </p>
      ) : (
        <p className="truncate font-medium italic text-muted">{scan.studentID ? "Record deleted" : "Unknown QR code"}</p>
      )}
      {scan.studentID && (
        <p className="truncate text-sm tabular-nums text-muted">
          <Highlight text={scan.studentID} query={query} />
        </p>
      )}
    </>
  );
}

function ResultBadge({ scan }) {
  const entered = scan.status === "entered";
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold ${
        entered ? "bg-ok/10 text-ok" : "bg-bad/10 text-bad"
      }`}
    >
      {entered ? "Entered" : "Denied"}
    </span>
  );
}

// What happened to the scan, plus what was missing at that moment
function VerificationBadges({ scan }) {
  const outcome = OUTCOMES[scan.outcome] ?? OUTCOMES.denied;
  return (
    <div className="flex flex-wrap gap-1.5">
      <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${outcome.tone}`}>{outcome.label}</span>
      {scan.missingCor && (
        <span className="whitespace-nowrap rounded-full bg-bad/10 px-2.5 py-0.5 text-xs font-semibold text-bad">No COR</span>
      )}
      {scan.missingPhoto && (
        <span className="whitespace-nowrap rounded-full bg-brass/15 px-2.5 py-0.5 text-xs font-semibold text-brass">No photo</span>
      )}
    </div>
  );
}

/* ---------- Page ---------- */

export default function EntryLog() {
  const [period, setPeriod] = useState("today");
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0); // goes up when the Refresh button is pressed
  const searchRef = useRef(null);
  const q = useDebounced(query.trim());

  // Ask the server for the current page, and again every 30 seconds so new scans show up
  useEffect(() => {
    let ignore = false; // a slow answer for an old choice must not replace a newer one
    function load() {
      setLoading(true);
      getScans({ period, status, q, page, pageSize: PAGE_SIZE })
        .then((result) => {
          if (ignore) return;
          setData(result);
          setError("");
        })
        .catch((e) => !ignore && setError(e.message))
        .finally(() => !ignore && setLoading(false));
    }
    load();
    const timer = setInterval(load, 30000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [period, status, q, page, refreshTick]);

  // If new scans or a narrower search leave fewer pages than the one we are on, step back
  useEffect(() => {
    if (data && page > data.pages) setPage(Math.max(1, data.pages));
  }, [data, page]);

  // Press "/" anywhere on the page to jump to the search box
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const narrowed = q !== "" || status !== "all";

  function clearFilters() {
    setQuery("");
    setStatus("all");
    setPage(1);
  }

  // Group the rows of this page by day
  const groups = [];
  for (const item of data?.items ?? []) {
    const key = dayKey(item.scannedAt);
    if (groups.length === 0 || groups[groups.length - 1].key !== key) groups.push({ key, items: [] });
    groups[groups.length - 1].items.push(item);
  }

  const from = data && data.total > 0 ? (page - 1) * PAGE_SIZE + 1 : 0;
  const to = data ? Math.min(page * PAGE_SIZE, data.total) : 0;

  return (
    <>
      <h1 className="sr-only">Entry Log</h1>

      {/* Search and refresh */}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-auto sm:min-w-72 sm:max-w-md sm:flex-1">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted">
            <SearchIcon />
          </span>
          <input
            ref={searchRef}
            type="text"
            autoComplete="off"
            className="w-full rounded-xl border border-line bg-white py-2.5 pl-11 pr-11 shadow-sm transition placeholder:text-muted/70 focus:border-navy focus:outline-none focus:ring-4 focus:ring-navy/15"
            placeholder="Search by name, number, course or section"
            aria-label="Search the entry log"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                setPage(1);
                searchRef.current?.focus();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted hover:bg-paper hover:text-ink"
            >
              <CloseIcon />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-line bg-paper px-1.5 text-xs text-muted sm:block">
              /
            </kbd>
          )}
        </div>

        <button
          className="flex items-center gap-2 rounded-md border border-line bg-white px-4 py-2.5 font-semibold hover:bg-paper sm:ml-auto"
          onClick={() => setRefreshTick((t) => t + 1)}
        >
          <RefreshIcon spinning={loading} />
          Refresh
        </button>
      </div>

      {/* Time period */}
      <div role="group" aria-label="Time period" className="mb-3 flex flex-wrap gap-2">
        {PERIODS.map((p) => (
          <FilterPill
            key={p.value}
            label={p.label}
            active={period === p.value}
            onClick={() => {
              setPeriod(p.value);
              setPage(1);
            }}
          />
        ))}
      </div>

      {/* What happened, with the number of scans for each */}
      <div role="group" aria-label="Filter by result" className="mb-5 flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <FilterPill
            key={s.value}
            label={s.label}
            count={data ? data.counts[s.value] : 0}
            color={s.color}
            active={status === s.value}
            onClick={() => {
              setStatus(s.value);
              setPage(1);
            }}
          />
        ))}
      </div>

      {error && <p className="mb-4 text-bad" role="alert">{error}</p>}
      {!data && !error && <p className="text-muted">Loading the entry log...</p>}

      {data && data.items.length === 0 && (
        <div className="grid justify-items-center gap-2 rounded-xl border border-dashed border-line bg-white px-4 py-12 text-center">
          <p className="font-semibold">{narrowed ? "No scans found" : "No scans in this period"}</p>
          <p className="text-sm text-muted">
            {narrowed ? "Try a different search or another result filter." : "Scans appear here as soon as a guard scans a student ID."}
          </p>
          {narrowed && (
            <button className="mt-2 rounded-md border border-line bg-white px-5 py-2.5 font-semibold hover:bg-paper" onClick={clearFilters}>
              Clear search and filters
            </button>
          )}
        </div>
      )}

      {data && data.items.length > 0 && (
        <div className={`overflow-hidden rounded-xl border border-line bg-white shadow-sm transition-opacity ${loading ? "opacity-60" : ""}`}>
          {/* Wide screens: a normal table */}
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full min-w-[58rem] table-fixed border-collapse text-left">
              <colgroup>
                <col className="w-28" />
                <col />
                <col className="w-24" />
                <col className="w-28" />
                <col className="w-28" />
                <col className="w-28" />
                <col className="w-56" />
              </colgroup>
              <thead>
                <tr>
                  <th className={`${th} text-left`}>Time</th>
                  <th className={`${th} text-left`}>Student</th>
                  <th className={`${th} text-center`}>Section</th>
                  <th className={`${th} text-center`}>Course</th>
                  <th className={`${th} text-center`}>Year</th>
                  <th className={`${th} text-center`}>Result</th>
                  <th className={`${th} text-left`}>Verification</th>
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g.key} className="[&:last-child>tr:last-child>td]:border-b-0">
                  <tr>
                    <th colSpan={7} scope="colgroup" className="border-b border-line bg-navy/5 px-4 py-2 text-left text-sm font-semibold text-navy">
                      {dayLabel(g.key)}
                    </th>
                  </tr>
                  {g.items.map((s) => (
                    <tr key={s.scanID} className="hover:bg-paper">
                      <td className={`${td} whitespace-nowrap tabular-nums`}>{timeLabel(s.scannedAt)}</td>
                      <td className={td}>
                        <StudentName scan={s} query={query} />
                      </td>
                      <td className={`${td} text-center`}>{s.section ? <Highlight text={s.section} query={query} /> : "-"}</td>
                      <td className={`${td} text-center`}>{s.course ? <Highlight text={s.course} query={query} /> : "-"}</td>
                      <td className={`${td} whitespace-nowrap text-center`}>{s.year ?? "-"}</td>
                      <td className={`${td} text-center`}>
                        <ResultBadge scan={s} />
                      </td>
                      <td className={td}>
                        <VerificationBadges scan={s} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>

          {/* Phones and tablets: one small card per scan */}
          <div className="xl:hidden">
            {groups.map((g) => (
              <section key={g.key} aria-label={dayLabel(g.key)}>
                <h3 className="border-b border-line bg-navy/5 px-4 py-2 text-sm font-semibold text-navy">{dayLabel(g.key)}</h3>
                <ul>
                  {g.items.map((s) => {
                    const details = [s.course, s.year, s.section && `Section ${s.section}`].filter(Boolean).join(" · ");
                    return (
                      <li key={s.scanID} className="border-b border-line p-4 last:border-b-0">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <StudentName scan={s} query={query} />
                            {details && <p className="text-sm text-muted">{details}</p>}
                          </div>
                          <ResultBadge scan={s} />
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                          <span className="text-sm tabular-nums text-muted">{timeLabel(s.scannedAt)}</span>
                          <VerificationBadges scan={s} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper px-4 py-3 text-sm">
            <span className="text-muted">
              {from}-{to} of {data.total}
            </span>
            <div className="flex items-center gap-2">
              <button
                className="rounded-md border border-line bg-white px-3 py-1.5 font-semibold hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
              >
                Previous
              </button>
              <span className="px-1 tabular-nums text-muted">
                Page {page} of {data.pages}
              </span>
              <button
                className="rounded-md border border-line bg-white px-3 py-1.5 font-semibold hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => setPage((p) => Math.min(data.pages, p + 1))}
                disabled={page >= data.pages}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
