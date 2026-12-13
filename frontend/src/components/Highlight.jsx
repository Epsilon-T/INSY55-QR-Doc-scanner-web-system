const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Marks the part of a text that matches what was typed in a search box
export default function Highlight({ text, query }) {
  const q = (query ?? "").trim();
  const value = String(text ?? "");
  if (!q) return value;
  const parts = value.split(new RegExp(`(${escapeRegExp(q)})`, "gi"));
  return parts.map((part, i) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={i} className="rounded bg-brass/25 px-0.5 text-inherit">{part}</mark>
    ) : (
      part
    )
  );
}
