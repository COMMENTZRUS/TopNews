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
