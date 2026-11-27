import { useEffect, useState } from "react";
import HeaderMain from "./header";
import { usePrivy, useSignMessage, useViewerSession, useWallets } from "../assets/providers/authBridge";
import CryptoSelectedItem from "../components/crypto/cryptoSelectedItem";
import SelectedItemComments from "../components/crypto/cryptoSelectedItemComments";
import { Link, useParams } from "react-router-dom";
import { postItemComment, type LegacyComment } from "../lib/commentProtocol/adapter";
import { solanaSignTransactionFromWallet } from "../lib/commentProtocol/wallet";

const AINewsItem = () => {
  const { id } = useParams<{ id: string }>();

  const { ready, authenticated, login, getAccessToken } = usePrivy();
  const { resolveUsername } = useViewerSession();
  const { signMessage } = useSignMessage();
  const { wallets, ensureSolanaWallet } = useWallets();
  const [bodyInput, setBodyInput] = useState("");
  const [idInput, setIdInput] = useState("");
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [optimisticComments, setOptimisticComments] = useState<LegacyComment[]>([]);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem("tnCommentCategory", "AI");
    localStorage.setItem("tnItemPathPrefix", "/ai");
    if (id) localStorage.setItem("selectedItem", id);
    setIdInput(`${id ?? ""}`);
    setOptimisticComments([]);
  }, [id]);

  const solanaWallet =
    wallets.find((w) => (w as { chainType?: string }).chainType === "solana") ??
    wallets[0] ??
    null;

  const handleSubmitComment = async () => {
    if (posting || !bodyInput.trim()) return;
    setPostError(null);
    if (!ready) {
      setPostError("Connecting wallet, try again in a second...");
      return;
    }
    if (!authenticated) {
      login();
      return;
    }
    const username = await resolveUsername();
    if (!username) {
      login();
      return;
    }
    const walletAddress = solanaWallet?.address ?? (await ensureSolanaWallet());
    if (!walletAddress) {
      setPostError("Connect a Solana wallet to post comments.");
      return;
    }
    setPosting(true);
    try {
      const token = await getAccessToken();
      const created = await postItemComment({
        body: bodyInput,
        pathPrefix: "/ai",
        itemId: id || idInput,
        walletAddress,
        authorLabel: username,
        accessToken: token,
        signMessage: async (message, address) => {
          const { signature } = await signMessage(
            { message },
            { address, uiOptions: { showWalletUIs: false } },
          );
          return signature;
        },
        signTransaction: solanaSignTransactionFromWallet(solanaWallet),
      });
      setBodyInput("");
      setOptimisticComments((prev) => [created, ...prev]);
      setRefreshSignal((n) => n + 1);
    } catch (err) {
      setPostError(err instanceof Error ? err.message : "Failed to post comment.");
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="ai-news-item-page">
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
            <td style={{ backgroundColor: "purple" }}>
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
                            <Link style={{ color: "white", marginLeft: "3px" }} to="/ai">
                              AI
                            </Link>{" "}
                          </b>
                          <Link to="/ai/new" style={{ color: "white" }}>new</Link>{" | "}
                          <Link to="/ai/comments" style={{ color: "white" }}>comments</Link>{" | "}
                          <Link to="/ai/ask" style={{ color: "white" }}>ask</Link>{" | "}
                          <Link to="/ai/show" style={{ color: "white" }}>show</Link>{" | "}
                          <Link to="/ai/jobs" style={{ color: "white" }}>jobs</Link>{" | "}
                          <Link to="/ai/submit" style={{ color: "white" }} rel="nofollow">submit</Link>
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
                          {/* <a
                            style={{ paddingLeft: '5px', color: 'white', cursor: 'pointer' }}
                            id="loginButton"
                            onClick={clickLog}
                          >
                            {username ? `${username} |` : 'login'}
                          </a> */}
                        
                          <HeaderMain />
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
            <tr id="pagespace" title="" style={{ height: "10px" }}></tr>
            <tr>
              <td>
                <table
                  border={0}
                  cellPadding={0}
                  cellSpacing={0}
                  style={{ marginLeft: "10px" }}
                >
                  <tbody>
                    <tr>
                      <td>
                        <table className="fatitem" border={0}>
                          <tbody>
                            <tr>
                              <td>
                                <CryptoSelectedItem />
                              </td>
                            </tr>
                            <tr>
                              <td>
                                <textarea
                                  id="comment"
                                  name="text"
                                  rows={8}
                                  cols={80}
                                  wrap="virtual"
                                  value={bodyInput}
                                  onChange={(e) => setBodyInput(e.target.value)}
                                ></textarea>
                                <br />
                                <br />
                                <button onClick={() => void handleSubmitComment()} disabled={posting}>
                                  {posting ? "Posting..." : "Add Comment"}
                                </button>
                                {postError ? (
                                  <span style={{ marginLeft: 8, color: "#c00", fontSize: "11px" }}>
                                    {postError}
                                    {/human verification required/i.test(postError) ? (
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
                                ) : null}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                        <br />
                        <br />
                        <table border={0} className="comment-tree">
                          <tbody>
                            <tr>
                              <td style={{ paddingLeft: "40px" }}>
                                <SelectedItemComments
                                  refreshSignal={refreshSignal}
                                  optimisticComments={optimisticComments}
                                />
                              </td>
                            </tr>
                          </tbody>
                        </table>
                        <br />
                        <br />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
            <tr>
              <td>
                <div style={{ height: 10 }} />
                <table width="100%" cellSpacing={0} cellPadding={1}>
                  <tbody>
                    <tr>
                      <td style={{ backgroundColor: "purple" }}></td>
                    </tr>
                  </tbody>
                </table>
                <br />
                <center style={{ fontSize: "8px" }}>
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
};

export default AINewsItem;
