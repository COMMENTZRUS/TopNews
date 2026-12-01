import type { ThreadFilter, ThreadSort } from "../../lib/commentProtocol/thread-options";
import { THREAD_SORT_OPTIONS } from "../../lib/commentProtocol/thread-options";
import { ThreadIntelligenceBar } from "./ThreadIntelligenceBar";

type Props = {
  sort: ThreadSort;
  filter: ThreadFilter;
  onSortChange: (sort: ThreadSort) => void;
  onFilterChange: (filter: ThreadFilter) => void;
  pathPrefix?: string;
  itemId?: string;
};

const FILTER_CYCLE: ThreadFilter[] = ["all", "verified_human", "high_reputation", "staked_claims"];

const FILTER_LABEL: Record<ThreadFilter, string> = {
  all: "All comments",
  verified_human: "Verified humans only",
  high_reputation: "High reputation only",
  staked_claims: "Staked claims only",
};

export function ThreadTrustControls({
  sort,
  filter,
  onSortChange,
  onFilterChange,
  pathPrefix,
  itemId,
}: Props) {
  const nextFilter = () => {
    const idx = FILTER_CYCLE.indexOf(filter);
    onFilterChange(FILTER_CYCLE[(idx + 1) % FILTER_CYCLE.length]);
  };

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
        onClick={nextFilter}
        style={{
          cursor: "pointer",
          fontWeight: filter !== "all" ? "bold" : "normal",
          background: "none",
          border: "none",
          color: filter !== "all" ? "#000" : "#828282",
          fontSize: 11,
          padding: 0,
        }}
      >
        {FILTER_LABEL[filter]}
      </button>
      {pathPrefix && itemId ? (
        <ThreadIntelligenceBar pathPrefix={pathPrefix} itemId={itemId} inline />
      ) : null}
    </div>
  );
}
