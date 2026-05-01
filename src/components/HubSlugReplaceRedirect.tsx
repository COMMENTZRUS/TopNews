import { Navigate, useLocation } from "react-router-dom";

type Props = { fromPrefix: string; toPrefix: string };

/** Preserves path suffix, query, and hash (e.g. `/denizen/old/new` → `/denizen/new-slug/new`). */
export function HubSlugReplaceRedirect({ fromPrefix, toPrefix }: Props) {
  const { pathname, search, hash } = useLocation();
  if (!pathname.startsWith(fromPrefix)) {
    return <Navigate to="/denizen" replace />;
  }
  const to = pathname.replace(fromPrefix, toPrefix) + search + hash;
  return <Navigate to={to} replace />;
}
