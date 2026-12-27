import type { CSSProperties, ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import HeaderMain from "../../pages/header";
import { trackCategoryLinkClick } from "../../lib/analytics";
import {
  CATEGORY_INSTANCES,
  hubBarBackground,
  type CategoryView,
} from "../../lib/categoryInstances";
import { prefetchCategoryRoute } from "../../lib/feedPrefetch";
import { HubCategoryBanner } from "../HubCategoryBanner";

const CATEGORY_SUBNAV: CategoryView[] = ["new", "comments", "ask", "show", "jobs", "submit"];

export function CategoryNavLinks({
  pathPrefix,
  title,
  enablePrefetch = false,
}: {
  pathPrefix: string;
  title: string;
  enablePrefetch?: boolean;
}) {
  return (
    <>
      <b className="hnname" style={{ color: "white" }}>
        <Link
          style={{ color: "white", marginLeft: "3px" }}
          to={pathPrefix}
          onClick={() => trackCategoryLinkClick(pathPrefix, "category_header")}
        >
          {title}
        </Link>{" "}
      </b>
      {CATEGORY_SUBNAV.map((item, idx) => (
        <span key={item}>
          {idx > 0 ? " | " : ""}
          <Link
            to={`${pathPrefix}/${item}`}
            style={{ color: "white" }}
            rel={item === "submit" ? "nofollow" : undefined}
            onPointerEnter={
              enablePrefetch && (item === "new" || item === "ask" || item === "show")
                ? () => prefetchCategoryRoute(`${pathPrefix}/${item}`)
                : undefined
            }
            onFocus={
              enablePrefetch && (item === "new" || item === "ask" || item === "show")
                ? () => prefetchCategoryRoute(`${pathPrefix}/${item}`)
                : undefined
            }
          >
            {item}
          </Link>
        </span>
      ))}
    </>
  );
}

const MAIN_TEXT_BOARDS = CATEGORY_INSTANCES.filter((c) => c.hub === "main" && !c.emojiOnlyInHub);

export function TopNewsBoardNavLinks() {
  return (
    <>
      <b className="hnname" style={{ color: "white" }}>
        <Link style={{ color: "white", marginLeft: "3px" }} to="/">
          TopNews Network
        </Link>{" "}
      </b>
      {MAIN_TEXT_BOARDS.map((board, idx) => (
        <span key={board.pathPrefix}>
          {idx > 0 ? " | " : ""}
          <Link
            to={board.pathPrefix}
            style={{ color: "white" }}
            onClick={() => trackCategoryLinkClick(board, "top_nav")}
          >
            {board.title}
          </Link>
        </span>
      ))}
    </>
  );
}

export type FooterMode = "none" | "compact" | "full" | "category-search";

export function MitFooter({
  accentColor,
  mode = "compact",
}: {
  accentColor: string;
  mode?: Exclude<FooterMode, "none">;
}) {
  const navigate = useNavigate();
  const bg = hubBarBackground(accentColor);

  return (
    <tr>
      <td>
        <div style={{ height: 10 }} />
        <table width="100%" cellSpacing={0} cellPadding={1}>
          <tbody>
            <tr>
              <td style={{ backgroundColor: bg }} />
            </tr>
          </tbody>
        </table>
        <br />
        {mode === "category-search" ? (
          <center style={{ fontSize: "11px", color: "#828282", marginBottom: "10px" }}>
            <Link to="/top" style={{ color: "#828282" }}>
              Top Today
            </Link>
            {" | "}
            <Link to="/leaders" style={{ color: "#828282" }}>
              Leaders
            </Link>
            {" | "}
            <Link to="/pools" style={{ color: "#828282" }}>
              Prize Pools
            </Link>
            {" | "}
            <Link to="/search" style={{ color: "#828282" }}>
              Search
            </Link>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const input = e.currentTarget.elements.namedItem("q") as HTMLInputElement | null;
                const q = input?.value.trim() || "";
                if (q) navigate(`/search?q=${encodeURIComponent(q)}`);
              }}
              style={{ marginTop: "6px" }}
            >
              <span style={{ marginRight: "6px" }}>Search:</span>
              <input
                type="search"
                name="q"
                size={18}
                style={{ fontSize: "11px", padding: "2px 4px" }}
                aria-label="Search TopNews"
              />
            </form>
          </center>
        ) : null}
        {mode === "compact" ? (
          <>
            <center style={{ fontSize: "10px", color: "#828282", marginBottom: "6px" }}>
              <Link to="/terms" style={{ color: "#828282" }}>
                Terms of Service
              </Link>
              {" | "}
              <Link to="/terms#prize-pools" style={{ color: "#828282" }}>
                Prize Pool Rules
              </Link>
              {" | "}
              <Link to="/privacy" style={{ color: "#828282" }}>
                Privacy Policy
              </Link>
            </center>
            <center style={{ fontSize: "8px", paddingBottom: "8px" }}>
              Unstoppable Code LLC · The MIT License (MIT) · Copyright (c) 2024 Y Combinator Hacker News
            </center>
          </>
        ) : (
          <center style={{ fontSize: "8px", paddingLeft: "8px", paddingRight: "8px", paddingBottom: "8px" }}>
            <div style={{ fontSize: "10px", color: "#828282", marginBottom: "4px" }}>
              <Link to="/terms" style={{ color: "#828282" }}>
                Terms of Service
              </Link>
              {" | "}
              <Link to="/terms#prize-pools" style={{ color: "#828282" }}>
                Prize Pool Rules
              </Link>
              {" | "}
              <Link to="/privacy" style={{ color: "#828282" }}>
                Privacy Policy
              </Link>
            </div>
            {mode === "category-search" ? (
              <div
                style={{
                  fontSize: "9px",
                  color: "#828282",
                  maxWidth: "680px",
                  margin: "0 auto 6px",
                  lineHeight: 1.4,
                }}
              >
                No purchase necessary on standard boards. Prize pool contributions are final,
                non-refundable, and not tax-deductible charitable donations. Operated by
                Unstoppable Code LLC (Wyoming).
              </div>
            ) : null}
            The MIT License (MIT)
            <br />
            Copyright (c) 2024 Y Combinator Hacker News
            <br />
            Permission is hereby granted, free of charge, to any person obtaining a copy of this
            software and associated documentation files (the &quot;Software&quot;), to deal in the
            Software without restriction, including without limitation the rights to use, copy,
            modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
            to permit persons to whom the Software is furnished to do so, subject to the following
            conditions:
            <br />
            The above copyright notice and this permission notice shall be included in all copies or
            substantial portions of the Software.
            <br />
            THE SOFTWARE IS PROVIDED &quot;AS IS&quot;, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
            IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
            PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
            HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
            CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR
            THE USE OR OTHER DEALINGS IN THE SOFTWARE.
            <br />
          </center>
        )}
      </td>
    </tr>
  );
}

export interface HnPageShellProps {
  accentColor?: string;
  navLeft: ReactNode;
  navMid?: ReactNode;
  /** Optional hub banner above `#hnmain` (inferred from `pathPrefix` if passed). */
  pathPrefix?: string;
  footerMode?: FooterMode;
  pageSpaceHeight?: number;
  contentStyle?: CSSProperties;
  wrapperClassName?: string;
  children: ReactNode;
}

export function HnPageShell({
  accentColor = "#053eff",
  navLeft,
  navMid,
  pathPrefix,
  footerMode = "none",
  pageSpaceHeight,
  contentStyle,
  wrapperClassName,
  children,
}: HnPageShellProps) {
  const barBg = hubBarBackground(accentColor);
  const bannerHub: "denizen" | "degen" | null = pathPrefix?.startsWith("/denizen")
    ? "denizen"
    : pathPrefix?.startsWith("/degen")
      ? "degen"
      : null;

  const content = (
    <center>
      {bannerHub ? <HubCategoryBanner hub={bannerHub} /> : null}
      <table
        id="hnmain"
        cellPadding={0}
        cellSpacing={0}
        width="85%"
        style={{ backgroundColor: "#f5f8f8" }}
      >
        <tbody>
          <tr>
            <td style={{ backgroundColor: barBg }}>
              <table
                className={
                  navMid
                    ? "tn-header-bar-table tn-header-bar-table--with-mid"
                    : "tn-header-bar-table"
                }
                cellPadding={0}
                cellSpacing={0}
                width="100%"
                style={{ padding: "2px" }}
              >
                <tbody>
                  <tr
                    className={
                      navMid
                        ? "tn-header-bar-row tn-header-bar-row--with-mid"
                        : "tn-header-bar-row"
                    }
                  >
                    <td
                      className={navMid ? "tn-header-bar-left" : undefined}
                      style={{ lineHeight: "12pt", height: "18px" }}
                    >
                      <span className="pagetop" style={{ color: "white" }}>
                        {navLeft}
                      </span>
                    </td>
                    {navMid ? <td className="tn-header-bar-mid">{navMid}</td> : null}
                    <td
                      className={navMid ? "tn-header-bar-right" : undefined}
                      style={{ textAlign: "right", paddingRight: "4px" }}
                    >
                      <span className="pagetop" style={{ color: "white", display: "block" }}>
                        <HeaderMain />
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
          {pageSpaceHeight ? (
            <tr id="pagespace" style={{ height: `${pageSpaceHeight}px` }} />
          ) : null}
          <tr>
            <td style={contentStyle}>{children}</td>
          </tr>
          {footerMode !== "none" ? <MitFooter accentColor={accentColor} mode={footerMode} /> : null}
        </tbody>
      </table>
    </center>
  );

  if (wrapperClassName) {
    return <div className={wrapperClassName}>{content}</div>;
  }
  return content;
}
