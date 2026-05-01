import { useState } from "react";
import { DEFAULT_ITEM_EMOJI, SUBMIT_EMOJI_CHOICES } from "../lib/submitEmojis";

type Props = {
  value: string;
  onChange: (emoji: string) => void;
};

/** Table row: label + emoji toggle + picker grid (HN-style submit forms). */
export function SubmitEmojiRow({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <tr>
      <td>emoji</td>
      <td>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {value || DEFAULT_ITEM_EMOJI}
        </button>
        <span style={{ marginLeft: 8, fontSize: 11, color: "#666" }}>
          Tap to choose; defaults to {DEFAULT_ITEM_EMOJI} if you do not change it.
        </span>
        {open ? (
          <div
            role="listbox"
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 4,
              maxWidth: 340,
              marginTop: 8,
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
      </td>
    </tr>
  );
}
