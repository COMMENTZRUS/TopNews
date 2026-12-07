import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { SublineModerationLink } from "../ModerationAnchors";
import { usePopup } from "../../assets/providers/popupContext";
import { getApiBase } from "../../lib/apiBase";
import { resolveCategoryFeedKey } from "../../lib/categoryFeedKey";
import { invalidateAllCachedFeeds } from "../../lib/feedPrefetch";
import { itemThreadHref, primeItemThreadNavigation, threadCommentCount } from "../../lib/itemThreadPath";
import { safeExternalHref, stripToDomain, timeSince } from "../../lib/safeUrl";
import { ItemBountyPill } from "../commentProtocol/BountyBadge";

interface Item {
  _id: string;
  id?: string;
  author: string;
  title: string;
  url?: string;
  category?: string;
  comments: string[] | number;
  commentCount?: number;
  createdAt: string;
  points: number;
  replies?: string[];
  item?: string;
  text?: string;
  bountyAmount?: number | null;
  bountyMint?: string | null;
  bountyWinnerCommentId?: string | null;
  bountyAwardedTx?: string | null;
}

const CryptoSelectedItem: React.FC<{ liveCommentCount?: number | null }> = ({
  liveCommentCount = null,
}) => {
  const [item, setItem] = useState<Item | null>(null);
  const [loading, setLoading] = useState(true);
  const { login, authenticated, getAccessToken } = usePrivy();
  const { username, upvotedSubmissionIds, markItemUpvotedLocal } = useViewerSession();
  const { setItemComments, activeItemBounty, setActiveItemBounty } = usePopup();
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    void (async () => {
      try {
        const headers: Record<string, string> = {};
        if (authenticated) {
          const token = await getAccessToken();
          if (token) headers.Authorization = `Bearer ${token}`;
        }
        const response = await fetch(`${getApiBase()}/items/${encodeURIComponent(id)}`, {
          method: "GET",
          headers,
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401 || response.status === 403) {
          if (!location.pathname.startsWith("/a-rich-mans-news/")) {
            navigate(`/a-rich-mans-news/item/${encodeURIComponent(id)}`, { replace: true });
            return;
          }
          throw new Error(`Error: ${response.status}`);
        }
        if (!response.ok) throw new Error(`Error: ${response.status}`);
        const data = (await response.json()) as Item | null;
        if (controller.signal.aborted) return;
        if (
          data?.category === "a-rich-mans-news" &&
          !location.pathname.startsWith("/a-rich-mans-news/")
        ) {
          navigate(`/a-rich-mans-news/item/${encodeURIComponent(id)}`, { replace: true });
          return;
        }
        setItem(data);
        setItemComments(Array.isArray(data?.comments) ? data.comments : undefined);
        if (
          data &&
          typeof data.bountyAmount === "number" &&
          data.bountyAmount > 0 &&
          (data.bountyMint === "SOL" || data.bountyMint === "USDC")
        ) {
          setActiveItemBounty({
            itemId: String(data._id ?? data.id ?? id),
            itemAuthor: data.author,
            bountyAmount: data.bountyAmount,
            bountyMint: data.bountyMint,
            bountyWinnerCommentId: data.bountyWinnerCommentId ?? null,
            bountyAwardedTx: data.bountyAwardedTx ?? null,
          });
        } else {
          setActiveItemBounty(null);
        }
      } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") return;
        console.error("Fetch error:", error);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => {
      controller.abort();
      setActiveItemBounty(null);
    };
  }, [id, authenticated, getAccessToken, location.pathname, navigate, setItemComments, setActiveItemBounty]);

  const handleVote = async (itemId: string, isUpvote: boolean) => {
    if (!itemId) return;
    if (!authenticated) {
      login();
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }

    const delta = isUpvote ? 1 : -1;
    markItemUpvotedLocal(itemId, isUpvote);
    setItem((prev) =>
      prev ? { ...prev, points: Math.max(0, (prev.points ?? 0) + delta) } : prev,
    );

    const endpoint = isUpvote ? "upVote" : "downVote";
    try {
      const response = await fetch(`${getApiBase()}/items/${endpoint}/${encodeURIComponent(itemId)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error("Network response was not ok");
      const updated = (await response.json()) as Item | null;
      if (updated) setItem(updated);
      invalidateAllCachedFeeds();
    } catch (error) {
      console.error("Vote error:", error);
      markItemUpvotedLocal(itemId, !isUpvote);
      setItem((prev) =>
        prev ? { ...prev, points: Math.max(0, (prev.points ?? 0) - delta) } : prev,
      );
    }
  };

  const handleDelete = async (itemId: string) => {
    if (!itemId) return;
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    try {
      const response = await fetch(`${getApiBase()}/items/${encodeURIComponent(itemId)}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      if (response.ok) {
        invalidateAllCachedFeeds();
        setItem(null);
      }
    } catch (error) {
      console.error("Delete error:", error);
    }
  };

  const pathPrefix =
    typeof localStorage !== "undefined"
      ? (localStorage.getItem("tnItemPathPrefix") ?? "/crypto")
      : "/crypto";
  const feedKey = resolveCategoryFeedKey(
    typeof localStorage !== "undefined"
      ? (localStorage.getItem("tnCommentCategory") ?? "Crypto")
      : "Crypto",
  );

  const rowId = String(item?._id ?? item?.id ?? id ?? "");
  const isUpvoted = Boolean(rowId) && upvotedSubmissionIds.has(rowId);
  const safeUrl = safeExternalHref(item?.url);
  const domain = safeUrl ? stripToDomain(safeUrl) : "";
  const apiCommentCount = threadCommentCount(item ?? ({} as Item));
  const commentDisplayCount =
    typeof liveCommentCount === "number" && Number.isFinite(liveCommentCount) && liveCommentCount >= 0
      ? Math.max(liveCommentCount, apiCommentCount)
      : apiCommentCount;
  const commentLabel = commentDisplayCount === 1 ? "1 comment" : `${commentDisplayCount} comments`;
  const effectiveBountyAmount =
    activeItemBounty && activeItemBounty.itemId === rowId
      ? activeItemBounty.bountyAmount
      : item?.bountyAmount ?? null;
  const effectiveBountyMint =
    activeItemBounty && activeItemBounty.itemId === rowId
      ? activeItemBounty.bountyMint
      : item?.bountyMint ?? null;
  const effectiveAwardedTx =
    activeItemBounty && activeItemBounty.itemId === rowId
      ? activeItemBounty.bountyAwardedTx ?? null
      : item?.bountyAwardedTx ?? null;
  const isItemOwner = Boolean(username && item?.author && username === item.author);

  if (loading && !item) {
    return (
      <div style={{ padding: "8px 16px", fontSize: "12px", color: "#666" }}>
        Loading story...
      </div>
    );
  }

  return (
    <div>
      <table id="container">
        <tbody style={{ display: "grid" }}>
          <React.Fragment key={rowId}>
            <tr className="athing">
              <td className="title">
                <span
                  style={{
                    color: "black",
                    display: "flex",
                    gap: "5px",
                    marginTop: "5px",
                  }}
                  className="titleline"
                >
                  <span style={{ color: "black", minWidth: "23px" }} className="rank">
                    1.
                  </span>
                  <span style={{ fontSize: "11px", color: "black" }}>
                    <img
                      onClick={() => void handleVote(rowId, true)}
                      style={{
                        cursor: "pointer",
                        marginRight: "8px",
                        visibility: isUpvoted ? "hidden" : "visible",
                      }}
                      src="/tpp.png"
                      height="18"
                      width="18"
                      decoding="async"
                      alt="Upvote"
                      className="cnUpVote"
                      id={rowId}
                    />
                  </span>
                  {safeUrl ? (
                    <a
                      style={{ color: "black" }}
                      href={safeUrl}
                      rel="noopener noreferrer nofollow ugc"
                    >
                      {item?.title}
                    </a>
                  ) : (
                    <span style={{ color: "black" }}>{item?.title}</span>
                  )}
                  <ItemBountyPill
                    amount={effectiveBountyAmount}
                    mint={effectiveBountyMint}
                    awardedTx={effectiveAwardedTx}
                  />
                  <span className="sitebit comhead">{domain ? `(${domain})` : ""}</span>
                </span>
              </td>
            </tr>
            <tr>
              <td colSpan={2}>
                <span
                  className="subline"
                  style={{
                    marginLeft: "59px",
                    fontSize: "10px",
                  }}
                >
                  <span className="score">{item?.points ?? 0} points</span> | by{" "}
                  <Link
                    className="cnUser"
                    style={{ cursor: "pointer" }}
                    to={`/user/${encodeURIComponent(String(item?.author ?? ""))}`}
                    onClick={() => {
                      localStorage.setItem("SelectedUser", String(item?.author ?? ""));
                    }}
                  >
                    {item?.author}
                  </Link>{" "}
                  <span className="age" title={item?.createdAt}>
                    | {timeSince(item?.createdAt)}
                  </span>{" "}
                  <Link
                    className="cnComment"
                    style={{ cursor: "pointer" }}
                    to={itemThreadHref(pathPrefix, rowId)}
                    id={`${rowId}*`}
                    onClick={() => primeItemThreadNavigation(pathPrefix, feedKey, rowId)}
                  >
                    | {commentLabel}
                  </Link>{" "}
                  <SublineModerationLink
                    author={item?.author}
                    onClick={() => void handleDelete(rowId)}
                  />{" "}
                  <a
                    id={`${rowId}$`}
                    className="cnDownVote"
                    onClick={() => void handleVote(rowId, false)}
                    style={{
                      cursor: "pointer",
                      visibility: isUpvoted ? "visible" : "hidden",
                      pointerEvents: isUpvoted ? "auto" : "none",
                    }}
                  >
                    | unvote
                  </a>
                </span>
              </td>
            </tr>
            {item?.text ? (
              <tr>
                <td style={{ paddingTop: "12px", paddingLeft: "59px" }}>
                  <span>{item.text}</span>
                </td>
              </tr>
            ) : null}
            {effectiveBountyAmount && effectiveBountyAmount > 0 && effectiveBountyMint ? (
              <tr>
                <td style={{ paddingTop: "6px", paddingLeft: "59px", fontSize: "10px", color: "#828282" }}>
                  {effectiveAwardedTx ? (
                    <>
                      bounty:{" "}
                      {effectiveBountyMint === "USDC"
                        ? `$${effectiveBountyAmount} USDC`
                        : `${effectiveBountyAmount} ${effectiveBountyMint}`}{" "}
                      awarded
                      {/^[1-9A-HJ-NP-Za-km-z]{32,128}$/.test(effectiveAwardedTx) ? (
                        <>
                          {" ("}
                          <a
                            href={`https://solscan.io/tx/${encodeURIComponent(effectiveAwardedTx)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: "#828282", textDecoration: "underline" }}
                          >
                            tx
                          </a>
                          )
                        </>
                      ) : null}
                    </>
                  ) : isItemOwner ? (
                    <>
                      bounty:{" "}
                      {effectiveBountyMint === "USDC"
                        ? `$${effectiveBountyAmount} USDC`
                        : `${effectiveBountyAmount} ${effectiveBountyMint}`}{" "}
                      open — click &ldquo;award&rdquo; on a comment below to pay in USDC
                    </>
                  ) : (
                    <>
                      bounty:{" "}
                      {effectiveBountyMint === "USDC"
                        ? `$${effectiveBountyAmount} USDC`
                        : `${effectiveBountyAmount} ${effectiveBountyMint}`}{" "}
                      open
                    </>
                  )}
                </td>
              </tr>
            ) : null}
          </React.Fragment>
        </tbody>
      </table>
    </div>
  );
};

export default CryptoSelectedItem;
