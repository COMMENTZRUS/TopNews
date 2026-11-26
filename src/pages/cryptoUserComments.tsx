import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import HeaderMain from "./header";
import { usePrivy } from "../assets/providers/authBridge";
import { getApiBase } from "../lib/apiBase";
import { safeExternalHref } from "../lib/safeUrl";

function CryptoUserComments() {
  const { user, authenticated, getAccessToken } = usePrivy();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>("Your unified comments");
  const [comments, setComments] = useState<
    Array<{
      source: string;
      id: string;
      body: string;
      createdAt: string;
      score: number;
      threadTitle: string;
      threadUrl: string | null;
    }>
  >([]);

  useEffect(() => {
    const loadUnifiedComments = async () => {
      if (!authenticated || !user?.id) {
        setComments([]);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const accessToken = await getAccessToken?.();
        const res = await fetch(
          `${getApiBase()}/users/find/privy/${encodeURIComponent(String(user.id))}/comments/unified`,
          {
            headers: accessToken
              ? { Authorization: `Bearer ${accessToken}` }
              : undefined,
          },
        );
        if (!res.ok) {
          throw new Error(`Failed to load comments (${res.status})`);
        }
        const payload = await res.json();
        const displayName =
          payload?.topnews?.username ||
          payload?.commentProtocol?.username ||
          "Your";
        setUserName(`${displayName}'s comments (TopNews + Comment Protocol)`);
        setComments(Array.isArray(payload?.merged) ? payload.merged : []);
      } catch (err: unknown) {
        const msg =
          err && typeof err === "object" && "message" in err
            ? String((err as { message?: string }).message || "Failed to load comments")
            : "Failed to load comments";
        setError(msg);
      } finally {
        setLoading(false);
      }
    };
    loadUnifiedComments();
  }, [authenticated, getAccessToken, user?.id]);

  return (
    <div id="root">
      {/* <Helmet>
        <title>Crypto</title>
        <link rel="icon" type="image/png" href="/tpp.png" />
      </Helmet> */}
      <center>
        <table
          id="hnmain"
          cellPadding="0"
          cellSpacing="0"
          width="85%"
          style={{ backgroundColor: "#f5f8f8" }}
        >
          <tbody>
            <tr>
              <td style={{ backgroundColor: "#053eff" }}>
                <table
                  cellPadding="0"
                  cellSpacing="0"
                  width="100%"
                  style={{ padding: "2px" }}
                >
                  <tbody>
                    <tr>
                      <td style={{ lineHeight: "12pt", height: "18px" }}>
                      <span className="pagetop" style={{ color: "white" }}>
                          <b className="hnname" style={{ color: "white" }}>
                            <Link style={{ color: "white", marginLeft: "3px" }} to="/crypto">Crypto</Link>{" "}
                          </b>
                          <Link to="/crypto/new" style={{ color: "white" }}>new</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/comments">comments</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/ask">ask</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/show">show</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/jobs">jobs</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/submit" rel="nofollow">submit</Link>
                        </span>
                      </td>
                      <td style={{ textAlign: "right", paddingRight: "4px" }}>
                        <span
                          className="pagetop"
                          style={{ color: "white", display: "block" }}
                        >
                          <div id="log" style={{ cursor: "pointer" }}>
                            {/* Optional Login Info */}
                          </div>

                     
                          <HeaderMain></HeaderMain>
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
            <tr id="pagespace" style={{ height: "10px" }}></tr>
            <tr>
              <td>
                <table cellPadding="0" cellSpacing="0">
                  <tbody>
                    <div style={{ marginLeft: "32px", marginBottom: "10px" }} id="nameContainer">
                      {userName}
                    </div>
                    <div id="container" style={{ paddingLeft: "8px", paddingRight: "8px", marginLeft: "1vw" }}>
                      {loading ? (
                        <div>Loading comments...</div>
                      ) : error ? (
                        <div>{error}</div>
                      ) : comments.length === 0 ? (
                        <div>No comments yet.</div>
                      ) : (
                        comments.map((comment) => (
                          <div key={`${comment.source}-${comment.id}`} style={{ marginBottom: "14px" }}>
                            <div style={{ fontSize: "12px", color: "#666" }}>
                              [{comment.source}] {new Date(comment.createdAt).toLocaleString()} | {comment.score} points
                            </div>
                            <div style={{ marginTop: "2px" }}>{comment.body}</div>
                            {comment.threadUrl ? (
                              (() => {
                                const safeThreadHref = /^\/(?![/\\])/.test(comment.threadUrl)
                                  ? `https://commentprotocol.com${comment.threadUrl}`
                                  : safeExternalHref(comment.threadUrl);
                                return safeThreadHref ? (
                                  <div style={{ fontSize: "12px", marginTop: "2px" }}>
                                    <a
                                      href={safeThreadHref}
                                      target="_blank"
                                      rel="noopener noreferrer nofollow ugc"
                                    >
                                      {comment.threadTitle || "context"}
                                    </a>
                                  </div>
                                ) : null;
                              })()
                            ) : null}
                          </div>
                        ))
                      )}
                    </div>
                  </tbody>
                </table>
                <div
                  id="pagination-controls"
                  style={{
                    paddingTop: "10px",
                    paddingLeft: "20px",
                    color: "black",
                  }}
                >
                  <div style={{ display: "flex", flexDirection: "row" }}>
                    <div
                      id="back-page"
                      style={{
                        color: "#828282",
                        margin: "10px",
                        marginTop: "0px",
                        visibility: "hidden"
                      }}
                    >
                      Back
                    </div>
                    <div
                      id="next-page"
                      style={{
                        color: "#828282",
                        margin: "10px",
                        marginTop: "0px",
                        visibility: "hidden"
                      }}
                    >
                      More
                    </div>
                  </div>
                </div>
              </td>
            </tr>
            <tr>
              <td>
                <div style={{ height: 10 }} />
                <table width="100%" cellSpacing="0" cellPadding="1">
                  <tbody>
                    <tr>
                      <td style={{ backgroundColor: "#053eff" }}></td>
                    </tr>
                  </tbody>
                </table>
                <br />
                <center
                  style={{
                    fontSize: "8px",
                    paddingLeft: "8px",
                    paddingRight: "8px",
                  }}
                >
                    The MIT License (MIT)

                  Copyright (c) 2024 Y Combinator Hacker News

                  Permission is hereby granted, free of charge, to any person
                  obtaining a copy of this software and associated documentation
                  files (the "Software"), to deal in the Software without
                  restriction, including without limitation the rights to use,
                  copy, modify, merge, publish, distribute, sublicense, and/or
                  sell copies of the Software, and to permit persons to whom the
                  Software is furnished to do so, subject to the following
                  conditions:

                  The above copyright notice and this permission notice shall be
                  included in all copies or substantial portions of the
                  Software.

                  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY
                  KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
                  WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
                  PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
                  COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
                  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
                  OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
                  SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
                  <br />
                  {/* <br />
                  Permission is hereby granted, free of charge, to any person
                  obtaining a copy of this software and associated documentation
                  files (the "Software"), to deal in the Software without
                  restriction, including without limitation the rights to use,
                  copy, modify, merge, publish, distribute, sublicense, and/or
                  sell copies of the Software, and to permit persons to whom the
                  Software is furnished to do so, subject to the following
                  conditions:
                  <br />
                  The above copyright notice and this permission notice shall be
                  included in all copies or substantial portions of the
                  Software.
                  <br />
                  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY
                  KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
                  WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
                  PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
                  COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
                  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
                  OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
                  SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE. */}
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

export default CryptoUserComments;
