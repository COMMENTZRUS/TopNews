import { itemModerationLabel } from "../lib/moderationUi";

function viewerFromStorage(): string | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage.getItem("username");
}

/** Feed subline: "| delete?" for your items only. */
export function SublineModerationLink(props: {
  author: string | undefined | null;
  onClick: () => void;
}) {
  const label = itemModerationLabel(props.author, viewerFromStorage());
  if (!label) return null;
  return (
    <a
      href="#"
      onClick={(e) => {
        e.preventDefault();
        props.onClick();
      }}
      style={{ cursor: "pointer", visibility: "visible" }}
    >
      | {label}
    </a>
  );
}

/** Comments / replies: same label rules; hidden when logged out. */
export function ThreadModerationLink(props: {
  author: string | undefined | null;
  viewerName: string | null;
  anchorId: string;
  onClick: () => void;
  className?: string;
}) {
  const label = itemModerationLabel(props.author, props.viewerName);
  if (!label) return null;
  const visible =
    props.viewerName && props.viewerName !== "null" ? "visible" : "hidden";
  return (
    <a
      {...(props.className ? { className: props.className } : {})}
      style={{ cursor: "pointer", visibility: visible }}
      id={props.anchorId}
      onClick={props.onClick}
    >
      | {label}
    </a>
  );
}
