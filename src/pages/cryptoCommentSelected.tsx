import { useEffect, useState } from "react";
import HeaderMain from "./header";
import { usePrivy, useSignMessage, useViewerSession, useWallets } from "../assets/providers/authBridge";
import CryptoSelectedComment from "../components/crypto/cryptoSelectedComment";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { postItemComment } from "../lib/commentProtocol/adapter";
import { solanaSignTransactionFromWallet } from "../lib/commentProtocol/wallet";

function CryptoCommentSelected() {
  const { login, getAccessToken } = usePrivy();
  const { resolveUsername } = useViewerSession();
  const { signMessage } = useSignMessage();
  const { wallets } = useWallets();
  const navigate = useNavigate();
  const [bodyInput, setBodyInput] = useState("");
  const [idInput, setIdInput] = useState("");
  const [replyError, setReplyError] = useState<string | null>(null);
  const { id } = useParams<{ id: string }>();
  const { pathname } = useLocation();

  useEffect(() => {
    const mark = "/comments/selected";
    const i = pathname.indexOf(mark);
    if (i > 0) {
      localStorage.setItem("tnItemPathPrefix", pathname.slice(0, i));
    }
  }, [pathname]);

  useEffect(() => {
    setIdInput(`${id ?? ""}`);
  }, [id]);

  const solanaWallet =
    wallets.find((w) => (w as { chainType?: string }).chainType === "solana") ??
    wallets[0] ??
    null;

  const handleSubmitReply = async () => {
    setReplyError(null);
    const username = await resolveUsername();
    if (!username || !solanaWallet?.address) {
      login();
      return;
    }
    try {
      const token = await getAccessToken();
      const pathPrefix = localStorage.getItem("tnItemPathPrefix") || "/crypto";
      const itemId = localStorage.getItem("selectedItem") || "";
      await postItemComment({
        body: bodyInput,
        pathPrefix,
        itemId,
        parentId: idInput,
        walletAddress: solanaWallet.address,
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
      navigate(`${pathPrefix}/comments`);
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : "Failed to post reply.");
    }
  };

  return (
    <div id="root">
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
                          <CryptoSelectedComment />
                          <br />
                            <tr>
                              <td>
                                <textarea
                                  id="reply"
                                  name="text"
                                  rows={8}
                                  cols={80}
                                  wrap="virtual"
                                  value={bodyInput}
                                  onChange={(e) => setBodyInput(e.target.value)}
                                ></textarea>
                                <br />
                                <br />
                                <button onClick={() => void handleSubmitReply()}>
                                  Reply
                                </button>
                                {replyError ? (
                                  <span style={{ marginLeft: 8, color: "#c00", fontSize: "11px" }}>
                                    {replyError}
                                    {/human verification required/i.test(replyError) ? (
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
                            <div
                              id="commentsIndex"
                              style={{ marginLeft: "3vw" }}
                            ></div>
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
                      <td style={{ backgroundColor: "#053eff" }}></td>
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
}

export default CryptoCommentSelected;
