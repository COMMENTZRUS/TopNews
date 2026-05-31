import { useEffect, useMemo } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";

import HeaderMain from "./header";
import { DegenCategoryBanner } from "../components/DegenCategoryBanner";
import { DenizenCategoryBanner } from "../components/DenizenCategoryBanner";
import {
  hubBarBackground,
  matchCategoryJobsSelectedPath,
  type CategoryInstanceDef,
} from "../lib/categoryInstances";

const NAV: { seg: string; label: string }[] = [
  { seg: "new", label: "new" },
  { seg: "comments", label: "comments" },
  { seg: "ask", label: "ask" },
  { seg: "show", label: "show" },
  { seg: "jobs", label: "jobs" },
  { seg: "submit", label: "submit" },
];

export default function CategoryJobSelectedPage() {
  const { pathname } = useLocation();
  const def = useMemo(() => matchCategoryJobsSelectedPath(pathname), [pathname]);

  useEffect(() => {
    if (def) {
      localStorage.setItem("tnCommentCategory", def.categoryKey);
      localStorage.setItem("tnItemPathPrefix", def.pathPrefix);
    }
  }, [def]);

  if (!def) {
    return <Navigate to="/" replace />;
  }

  return <JobSelectedShell def={def} />;
}

function JobSelectedShell({ def }: { def: CategoryInstanceDef }) {
  const { title, accent, pathPrefix } = def;
  const showDenizenCategoryBanner = pathPrefix.startsWith("/denizen");
  const showDegenCategoryBanner = pathPrefix.startsWith("/degen");

  useEffect(() => {
    const script = document.createElement("script");
    script.src = "/public/cryptoScripts/indexJobItem.js";
    script.async = true;
    document.body.appendChild(script);
    return () => {
      document.body.removeChild(script);
    };
  }, []);

  return (
    <div id="root">
      <center>
        {showDenizenCategoryBanner ? <DenizenCategoryBanner /> : null}
        {showDegenCategoryBanner ? <DegenCategoryBanner /> : null}
        <table id="hnmain" cellPadding={0} cellSpacing={0} width="85%" style={{ backgroundColor: "#f5f8f8" }}>
          <tbody>
            <tr>
              <td style={{ backgroundColor: hubBarBackground(accent) }}>
                <table cellPadding={0} cellSpacing={0} width="100%" style={{ padding: "2px" }}>
                  <tbody>
                    <tr>
                      <td style={{ lineHeight: "12pt", height: "18px" }}>
                        <span className="pagetop" style={{ color: "white" }}>
                          <b className="hnname" style={{ color: "white" }}>
                            <Link style={{ color: "white", marginLeft: "3px" }} to={pathPrefix}>
                              {title}
                            </Link>{" "}
                          </b>
                          {NAV.map((n, idx) => (
                            <span key={n.seg}>
                              {idx > 0 ? " | " : ""}
                              <Link
                                to={`${pathPrefix}/${n.seg}`}
                                style={{ color: "white" }}
                                rel={n.seg === "submit" ? "nofollow" : undefined}
                              >
                                {n.label}
                              </Link>
                            </span>
                          ))}
                        </span>
                      </td>
                      <td style={{ textAlign: "right", paddingRight: "4px" }}>
                        <span className="pagetop" style={{ color: "white", display: "block" }}>
                          <div id="log" style={{ cursor: "pointer" }} />
                          <HeaderMain />
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
            <tr id="pagespace" style={{ height: "10px" }} />
            <tr>
              <td>
                <table border={0} cellPadding={0} cellSpacing={0} style={{ marginLeft: "10px" }}>
                  <tbody>
                    <tr>
                      <td>
                        <table className="fatitem" border={0}>
                          <tbody>
                            <div id="container111" />
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
            <tr>
              <td>
                <img src="./Hacker News_files/s.gif" height={10} width={0} alt="" />
                <table width="100%" cellSpacing={0} cellPadding={1}>
                  <tbody>
                    <tr>
                      <td style={{ backgroundColor: hubBarBackground(accent) }} />
                    </tr>
                  </tbody>
                </table>
                <br />
                <center style={{ fontSize: "8px" }}>
                  The MIT License (MIT)
                  <br />
                  <br />
                  Copyright (c) 2024 Y Combinator Hacker News
                  <br />
                  <br />
                  Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
                  associated documentation files (the &quot;Software&quot;), to deal in the Software without restriction,
                  including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
                  and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
                  subject to the following conditions:
                  <br />
                  <br />
                  The above copyright notice and this permission notice shall be included in all copies or substantial
                  portions of the Software.
                  <br />
                  <br />
                  THE SOFTWARE IS PROVIDED &quot;AS IS&quot;, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
                  BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
                  NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
                  OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
                  CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
                  <br />
                  <br />
                </center>
              </td>
            </tr>
          </tbody>
        </table>
      </center>
    </div>
  );
}
