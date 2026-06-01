import { useEffect, useState } from "react";

import { Link, useParams } from "react-router-dom";

import { usePrivy, useSignMessage, useWallets } from "@privy-io/react-auth";



import HeaderMain from "./header";

import CryptoSelectedItem from "../components/crypto/cryptoSelectedItem";

import SelectedItemComments from "../components/crypto/cryptoSelectedItemComments";

import { postItemComment } from "../lib/commentProtocol/adapter";

import { hubBarBackground, type CategoryInstanceDef } from "../lib/categoryInstances";

import { getApiBase } from "../lib/apiBase";



const SUBNAV = ["new", "comments", "ask", "show", "jobs", "submit"] as const;



type CryptoNewsItemProps = { categoryInstance: CategoryInstanceDef };



const CryptoNewsItem = ({ categoryInstance }: CryptoNewsItemProps) => {

  const { id } = useParams<{ id: string }>();

  const { pathPrefix, title, accent, categoryKey } = categoryInstance;

  const barBg = hubBarBackground(accent);

  const [idInput, setIdInput] = useState("");

  const [bodyInput, setBodyInput] = useState("");

  const { login, user, getAccessToken } = usePrivy();

  const { signMessage } = useSignMessage();

  const { wallets } = useWallets();



  useEffect(() => {

    localStorage.setItem("tnCommentCategory", categoryKey);

    localStorage.setItem("tnItemPathPrefix", pathPrefix);

    if (id) localStorage.setItem("selectedItem", id);

    setIdInput(`${id ?? ""}`);

  }, [id, pathPrefix, categoryKey]);



  const solanaWallet = wallets.find(

    (w) => (w as { chainType?: string }).chainType === "solana",

  ) ?? wallets[0] ?? null;



  const resolveUsername = async (): Promise<string | null> => {

    if (user?.id) {

      try {

        const r = await fetch(

          `${getApiBase()}/users/find/privy/${encodeURIComponent(String(user.id))}`,

        );

        if (r.ok) {

          const doc = await r.json();

          const fromPrivy = String(doc?.username || "");

          if (fromPrivy) {

            localStorage.setItem("username", fromPrivy);

            return fromPrivy;

          }

        }

      } catch {

        // fall through

      }

    }

    const cached = localStorage.getItem("username");

    if (!cached || cached === "null") return null;

    return cached;

  };



  const handleSubmitComment = async () => {

    const username = await resolveUsername();

    if (!username || !solanaWallet?.address) {

      login();

      return;

    }

    const token = await getAccessToken();

    await postItemComment({

      body: bodyInput,

      pathPrefix,

      itemId: idInput,

      walletAddress: solanaWallet.address,

      accessToken: token,

      signMessage: async (message, address) => {

        const { signature } = await signMessage(

          { message },

          { address, uiOptions: { showWalletUIs: false } },

        );

        return signature;

      },

      signTransaction: async (tx) => {

        const w = solanaWallet as { signTransaction?: (t: typeof tx) => Promise<typeof tx> };

        if (!w.signTransaction) throw new Error("Wallet cannot sign transactions");

        return w.signTransaction(tx);

      },

    });

    window.location.href = `${pathPrefix}/item/${idInput}`;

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

                            <CryptoSelectedItem />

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

                                <button onClick={handleSubmitComment}>Add Comment</button>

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

                                <SelectedItemComments />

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

                <img src="./Hacker News_files/s.gif" height={10} width={0} alt="" />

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


