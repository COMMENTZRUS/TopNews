import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  DEFAULT_ITEM_EMOJI,
  isAllowedHeadlineEmoji,
  orderedEmojiChoicesForTitle,
  SUBMIT_EMOJI_CHOICES,
  titleSuggestedEmojis,
} from "../lib/submitEmojis";

type Props = {
  value: string;
  onChange: (emoji: string) => void;
  /** Live title text; quick picks reorder from keyword hints. */
  titleHint?: string;
};

const PANEL_WIDTH = 408;
const PICKER_WIDTH = 400;
const PICKER_HEIGHT = 450;

type EmojiClickDetail = {
  unicode?: string;
  emoji?: { unicode?: string };
};

/**
 * Full Unicode emoji grid via `emoji-picker-element` (web component + IndexedDB).
 * Replaces `emoji-picker-react`, which could render an empty panel (internal error boundary)
 * while quick picks still showed — felt like a “limited” menu.
 */
function EmojiLibraryWebPicker({
  width,
  height,
  onPickUnicode,
}: {
  width: number;
  height: number;
  onPickUnicode: (unicode: string) => void;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  /** Avoid re-mounting the web component when the parent passes a new `pick` function identity each render. */
  const onPickRef = useRef(onPickUnicode);
  onPickRef.current = onPickUnicode;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let cancelled = false;
    let picker: HTMLElement | null = null;

    const onEmojiClick = (ev: Event) => {
      const detail = (ev as CustomEvent<EmojiClickDetail>).detail;
      const unicode = detail?.unicode ?? detail?.emoji?.unicode;
      if (typeof unicode === "string" && unicode) {
        onPickRef.current(unicode);
      }
    };

    void import("emoji-picker-element/picker.js")
      .then(() => {
        if (cancelled || !mountRef.current) return;
        mount.replaceChildren();
        picker = document.createElement("emoji-picker");
        picker.classList.add("light");
        /** Show full catalog even when the OS/font would otherwise hide “unsupported” glyphs. */
        picker.setAttribute("emoji-version", "15.0");
        picker.style.width = `${width}px`;
        picker.style.height = `${height}px`;
        picker.style.maxWidth = "100%";
        picker.addEventListener("emoji-click", onEmojiClick as EventListener);
        mount.appendChild(picker);
      })
      .catch(() => {
        /* fallback to quick picks below if picker fails to load */
      });

    return () => {
      cancelled = true;
      if (picker) {
        picker.removeEventListener("emoji-click", onEmojiClick as EventListener);
      }
      mount.replaceChildren();
    };
  }, [width, height]);

  return <div ref={mountRef} style={{ width: "100%", minHeight: height }} />;
}

/**
 * Headline emoji control for submit forms: sits on the same line as the title
 * input. The full picker is portaled to `document.body` so HN-style nested
 * tables never clip it.
 */
function EmojiPickerButton({
  em,
  value,
  onPick,
}: {
  em: string;
  value: string;
  onPick: (e: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onPick(em)}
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
  );
}

export function SubmitEmojiRow({ value, onChange, titleHint = "" }: Props) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState({ top: 0, left: 0 });

  const orderedChoices = useMemo(
    () => orderedEmojiChoicesForTitle(titleHint),
    [titleHint],
  );
  const suggested = useMemo(() => titleSuggestedEmojis(titleHint), [titleHint]);
  const restChoices = useMemo(
    () => SUBMIT_EMOJI_CHOICES.filter((e) => !suggested.includes(e)),
    [suggested],
  );

  const pick = useCallback(
    (em: string) => {
      if (!isAllowedHeadlineEmoji(em)) return;
      onChange(em);
      setOpen(false);
    },
    [onChange],
  );

  const recomputePosition = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    let left = r.left;
    if (left + PANEL_WIDTH > vw - 8) {
      left = Math.max(8, vw - PANEL_WIDTH - 8);
    }
    setCoords({ top: r.bottom + 6, left });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    recomputePosition();
  }, [open, recomputePosition, titleHint, value, suggested.length]);

  useEffect(() => {
    if (!open) return;
    const onScroll = () => recomputePosition();
    window.addEventListener("resize", recomputePosition);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", recomputePosition);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, recomputePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const pop = popoverRef.current;
      const anc = anchorRef.current;
      /** `contains()` misses targets inside a child’s Shadow DOM — that was closing the popover on the first grid click. */
      const path = e.composedPath();
      if (pop && path.includes(pop)) return;
      if (anc && path.includes(anc)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const popover =
    open &&
    createPortal(
      <div
        ref={popoverRef}
        className="tn-submit-emoji-popover"
        role="dialog"
        aria-label="Headline emoji"
        data-tn-emoji-library="1"
        style={{
          position: "fixed",
          top: coords.top,
          left: coords.left,
          zIndex: 99999,
          width: PANEL_WIDTH,
          maxWidth: "calc(100vw - 16px)",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: 10,
          border: "1px solid #ccc",
          background: "#fff",
          boxShadow: "0 8px 28px rgba(0,0,0,0.18)",
          overflow: "visible",
        }}
      >
        <div>
          <div
            style={{
              fontSize: 12,
              color: "#222",
              marginBottom: 6,
              fontWeight: 700,
              letterSpacing: "0.02em",
            }}
          >
            Emoji Library
          </div>
          <p style={{ margin: "0 0 8px", fontSize: 11, color: "#555", lineHeight: 1.4 }}>
            Search and browse every standard emoji below (native font / OS). Quick picks stay shortcuts only.
          </p>
          <div
            className="tn-submit-emoji-picker-root"
            style={{
              width: PICKER_WIDTH,
              maxWidth: "100%",
              minHeight: PICKER_HEIGHT,
              overflow: "visible",
            }}
          >
            <EmojiLibraryWebPicker
              width={PICKER_WIDTH}
              height={PICKER_HEIGHT}
              onPickUnicode={pick}
            />
          </div>
        </div>
        {suggested.length > 0 ? (
          <div>
            <div
              style={{
                fontSize: 11,
                color: "#444",
                marginBottom: 4,
                fontWeight: 600,
                letterSpacing: "0.02em",
              }}
            >
              Suggested from your title
            </div>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 4,
                padding: 6,
                borderRadius: 4,
                background: "#eef6ff",
                border: "1px solid #cfe2ff",
              }}
            >
              {suggested.map((em) => (
                <EmojiPickerButton key={`s-${em}`} em={em} value={value} onPick={pick} />
              ))}
            </div>
          </div>
        ) : null}
        <div>
          <div
            style={{
              fontSize: 11,
              color: "#666",
              marginBottom: 4,
              fontWeight: suggested.length > 0 ? 600 : 400,
            }}
          >
            Quick picks
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {(suggested.length > 0 ? restChoices : orderedChoices).map((em) => (
              <EmojiPickerButton key={em} em={em} value={value} onPick={pick} />
            ))}
          </div>
        </div>
      </div>,
      document.body,
    );

  return (
    <span
      ref={anchorRef}
      style={{
        display: "inline-flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 4,
        verticalAlign: "middle",
        position: "relative",
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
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
      {titleHint.trim() && suggested.length > 0 ? (
        <span
          aria-live="polite"
          style={{
            fontSize: 11,
            color: "#555",
            maxWidth: 320,
            lineHeight: 1.35,
          }}
          title="Suggested quick picks from your title (updates as you type)"
        >
          <span style={{ fontWeight: 600, color: "#333" }}>From title: </span>
          {suggested.join(" ")}
        </span>
      ) : null}
      {popover}
    </span>
  );
}
