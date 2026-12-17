import { Link } from "react-router-dom";

export function CommentPostError({
  error,
  marginLeft = 8,
}: {
  error: string | null;
  marginLeft?: number;
}) {
  if (!error) return null;
  return (
    <span style={{ marginLeft, color: "#c00", fontSize: "11px" }}>
      {error}
      {/human verification required|hand scan verification/i.test(error) ? (
        <>
          {" "}
          <Link
            to="/profile?verifyHuman=1#humanity-verification"
            style={{ color: "#0d7a4f", fontWeight: 700, textDecoration: "underline" }}
          >
            🖐️ Verify Hand Scan (Humanity Protocol) →
          </Link>
        </>
      ) : null}
    </span>
  );
}
