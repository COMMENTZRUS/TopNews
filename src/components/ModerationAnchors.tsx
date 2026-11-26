import { useViewerSession } from "../assets/providers/authBridge";
import { itemModerationLabel } from "../lib/moderationUi";

/** Feed subline: "| delete?" for your items only. */
export function SublineModerationLink(props: {
  author: string | undefined | null;
  viewerName?: string | null;
  onClick: () => void;
}) {
  const { username } = useViewerSession();
  const viewerName = props.viewerName !== undefined ? props.viewerName : username;
  const label = itemModerationLabel(props.author, viewerName);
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
