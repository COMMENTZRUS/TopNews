import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { usePrivy, useSignMessage, useViewerSession, useWallets } from "../assets/providers/authBridge";
import HeaderMain from "./header";
import CryptoSelectedItem from "../components/crypto/cryptoSelectedItem";
import SelectedItemComments from "../components/crypto/cryptoSelectedItemComments";
import { postItemComment, type LegacyComment } from "../lib/commentProtocol/adapter";
import { solanaSignTransactionFromWallet } from "../lib/commentProtocol/wallet";
import { hubBarBackground, type CategoryInstanceDef } from "../lib/categoryInstances";

const SUBNAV = ["new", "comments", "ask", "show", "jobs", "submit"] as const;

type CryptoNewsItemProps = { categoryInstance: CategoryInstanceDef };

const CryptoNewsItem = ({ categoryInstance }: CryptoNewsItemProps) => {
  const { id } = useParams<{ id: string }>();
  const { pathPrefix, title, accent, categoryKey } = categoryInstance;
  const barBg = hubBarBackground(accent);
  const [idInput, setIdInput] = useState("");
  const [bodyInput, setBodyInput] = useState("");
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [optimisticComments, setOptimisticComments] = useState<LegacyComment[]>([]);
  const [liveCommentCount, setLiveCommentCount] = useState<number | null>(null);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const { ready, authenticated, login, getAccessToken } = usePrivy();
  const { resolveUsername } = useViewerSession();
  const { signMessage } = useSignMessage();
  const { wallets, ensureSolanaWallet } = useWallets();

  useEffect(() => {
    localStorage.setItem("tnCommentCategory", categoryKey);
    localStorage.setItem("tnItemPathPrefix", pathPrefix);
    if (id) localStorage.setItem("selectedItem", id);
    setIdInput(`${id ?? ""}`);
    setOptimisticComments([]);
    setLiveCommentCount(null);
  }, [id, pathPrefix, categoryKey]);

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
        pathPrefix,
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

    <div className="crypto-news-item-page">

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

              <td style={{ backgroundColor: barBg }}>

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

                            <Link style={{ color: "white", marginLeft: "3px" }} to={pathPrefix}>

                              {title}

                            </Link>{" "}

                          </b>

                          {SUBNAV.map((seg, idx) => (

                            <span key={seg}>

                              {idx > 0 ? " | " : ""}

                              <Link

                                to={`${pathPrefix}/${seg}`}

                                style={{ color: "white" }}

                                rel={seg === "submit" ? "nofollow" : undefined}

                              >

                                {seg}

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
                                <CryptoSelectedItem liveCommentCount={liveCommentCount} />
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
                                  onTotalCountChange={setLiveCommentCount}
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

                      <td style={{ backgroundColor: barBg }}></td>

                    </tr>

                  </tbody>

                </table>

                <br />

                <center style={{ fontSize: "8px" }}>

                  The MIT License (MIT)

                  <br />

                  Copyright (c) 2024 Y Combinator Hacker News

                </center>

              </td>

            </tr>

          </tbody>

        </table>

      </center>

    </div>

  );

};



export default CryptoNewsItem;


