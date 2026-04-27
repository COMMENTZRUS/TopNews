// import "./App.css";
// import { usePrivy } from "@privy-io/react-auth";
import { useEffect, useState } from "react";
import "../../public/news.css"; // Adjust the path to your CSS file
import HeaderMain from "./header";
import { usePrivy } from "@privy-io/react-auth";
import { getApiBase } from "../lib/apiBase";
// import { Helmet } from "react-helmet-async";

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
                            <a
                              style={{ color: "white", marginLeft: "3px" }}
                              href="/crypto"
                            >
                              Crypto
                            </a>{" "}
                          </b>
                          <a href="/crypto-new" style={{ color: "white" }}>
                            new
                          </a>{" "}
                          |{" "}
                          <a style={{ color: "white" }} href="/crypto-comments">
                            comments
                          </a>{" "}
                          |{" "}
                          <a style={{ color: "white" }} href="/crypto-ask">
                            ask
                          </a>{" "}
                          |{" "}
                          <a style={{ color: "white" }} href="/crypto-show">
                            show
                          </a>{" "}
                          |{" "}
                          <a style={{ color: "white" }} href="/crypto/jobs">
                            jobs
                          </a>{" "}
                          |{" "}
                          <a
                            style={{ color: "white" }}
                            // onClick={clickSubmit}
                            href="/crypto-submit"
                            rel="nofollow"
                          >
                            submit
                          </a>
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
                              <div style={{ fontSize: "12px", marginTop: "2px" }}>
                                <a
                                  href={
                                    comment.threadUrl.startsWith("/")
                                      ? `https://commentprotocol.com${comment.threadUrl}`
                                      : comment.threadUrl
                                  }
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {comment.threadTitle || "context"}
                                </a>
                              </div>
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
                <img src="./Hacker News_files/s.gif" height="10" width="0" />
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
