import type { ThreadFilter, ThreadSort } from "../../lib/commentProtocol/thread-options";
import { THREAD_SORT_OPTIONS } from "../../lib/commentProtocol/thread-options";

type Props = {
  sort: ThreadSort;
  filter: ThreadFilter;
  onSortChange: (sort: ThreadSort) => void;
  onFilterChange: (filter: ThreadFilter) => void;
};

export function ThreadTrustControls({ sort, filter, onSortChange, onFilterChange }: Props) {
  return (
    <div style={{ fontSize: 11, color: "#828282", marginBottom: 8, marginLeft: 4 }}>
      Sort:{" "}
      {THREAD_SORT_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onSortChange(opt.value)}
          style={{
            marginRight: 8,
            cursor: "pointer",
            fontWeight: sort === opt.value ? "bold" : "normal",
            background: "none",
            border: "none",
            color: sort === opt.value ? "#000" : "#828282",
            fontSize: 11,
            padding: 0,
          }}
        >
          {opt.label}
        </button>
      ))}
      {" · "}
      <button
        type="button"
        onClick={() => onFilterChange(filter === "all" ? "verified_human" : "all")}
        style={{
          cursor: "pointer",
          fontWeight: filter === "verified_human" ? "bold" : "normal",
          background: "none",
          border: "none",
          color: filter === "verified_human" ? "#000" : "#828282",
          fontSize: 11,
          padding: 0,
        }}
      >
        {filter === "verified_human" ? "Verified humans only" : "All comments"}
      </button>
    </div>
  );
}
