import { useState } from "react";
import { DEFAULT_ITEM_EMOJI, SUBMIT_EMOJI_CHOICES } from "../lib/submitEmojis";

type Props = {
  value: string;
  onChange: (emoji: string) => void;
};

/**
 * Headline emoji control for submit forms: sits on the same line as the title
 * input; picker opens below the button row inside the title cell.
 */
export function SubmitEmojiRow({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <span
      style={{
        display: "inline-flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: open ? 8 : 0,
        verticalAlign: "middle",
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Choose headline emoji"
        style={{
          fontSize: 18,
          lineHeight: 1,
          padding: "2px 10px",
          cursor: "pointer",
          border: "1px solid #ccc",
          background: "#fafafa",
        }}
      >
        {value || DEFAULT_ITEM_EMOJI}
      </button>
      {open ? (
        <div
          role="listbox"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 4,
            maxWidth: 360,
            padding: 6,
            border: "1px solid #ccc",
            background: "#fff",
          }}
        >
          {SUBMIT_EMOJI_CHOICES.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => {
                onChange(em);
                setOpen(false);
              }}
              style={{
                fontSize: 20,
                lineHeight: 1,
                padding: "4px 6px",
                cursor: "pointer",
                border: value === em ? "2px solid #053eff" : "1px solid #ddd",
                background: "#fafafa",
              }}
            >
              {em}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}
