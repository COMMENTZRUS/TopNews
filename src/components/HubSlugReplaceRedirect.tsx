import { Navigate, useLocation } from "react-router-dom";

type Props = { fromPrefix: string; toPrefix: string };

/** Preserves path suffix, query, and hash (e.g. `/denizen/old/new` → `/denizen/new-slug/new`). */
export function HubSlugReplaceRedirect({ fromPrefix, toPrefix }: Props) {
  const { pathname, search, hash } = useLocation();
  const normFrom = fromPrefix.toLowerCase();
  const normPath = pathname.toLowerCase();
  if (
    !normPath.startsWith(normFrom) ||
    (normPath.length > normFrom.length && normPath[normFrom.length] !== "/")
  ) {
    return <Navigate to={`${toPrefix}${search}${hash}`} replace />;
  }
  const suffix = pathname.slice(fromPrefix.length);
  const to = `${toPrefix}${suffix}${search}${hash}`;
  return <Navigate to={to} replace />;
}
