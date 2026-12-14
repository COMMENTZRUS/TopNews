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
      {/human verification required/i.test(error) ? (
        <>
          {" "}
          <Link
            to="/profile?verifyHuman=1#usdc-wallets"
            style={{ color: "#053eff", fontWeight: 700, textDecoration: "underline" }}
          >
            Add $1.00 USDC on Profile →
          </Link>
        </>
      ) : null}
    </span>
  );
}
