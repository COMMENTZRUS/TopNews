import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { useCommentVote } from "../../hooks/useCommentVote";
import RenderReplies from "./renderReplies";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../../lib/itemThreadPath";
import {
  fetchRecentComments,
  isPrivateHeadlineBoard,
  type LegacyComment,
} from "../../lib/commentProtocol/adapter";
import { CommentHeader } from "../commentProtocol/CommentHeader";

type CommentsPageProps = { categoryKey?: string; pathPrefix?: string };

const CommentsPage: React.FC<CommentsPageProps> = ({ categoryKey = "Crypto", pathPrefix }) => {
  const apiCategory = categoryKey;
  const basePathPrefix = pathPrefix ?? pathPrefixForCategoryKey(apiCategory);
  const [comments, setComments] = useState<LegacyComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageNumber, setPageNumber] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const legacyPageMapRef = useRef<Map<number, number>>(new Map([[0, 0]]));
  const { login, authenticated, getAccessToken } = usePrivy();
  const { username, upvotedSubmissionIds } = useViewerSession();

  // M7: Reset pagination and legacy-page offsets when switching categories.
  useEffect(() => {
    setPageNumber(0);
    setHasMore(false);
    setComments([]);
    setLoading(true);
    legacyPageMapRef.current = new Map([[0, 0]]);
  }, [apiCategory]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setHasMore(false);
    void (async () => {
      try {
        const token =
          apiCategory === "a-rich-mans-news" && authenticated
            ? await getAccessToken().catch(() => null)
            : null;
        const legacyPage = legacyPageMapRef.current.get(pageNumber) ?? 0;
        const list = await fetchRecentComments(apiCategory, pageNumber, token, {
          legacyPage,
          onPartialComments: (partial) => {
            if (cancelled) return;
            setComments(partial);
            setLoading(false);
          },
          onMeta: (meta) => {
            if (cancelled) return;
            setHasMore(meta.hasMore);
            const nextLegacyPage = meta.legacyCount > 0 ? legacyPage + 1 : legacyPage;
            legacyPageMapRef.current.set(pageNumber + 1, nextLegacyPage);
          },
        });
        if (!cancelled) {
          setComments(list || []);
          setLoading(false);
        }
      } catch (error) {
        console.error("Error fetching comments:", error);
        if (!cancelled) {
          setComments([]);
          setHasMore(false);
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pageNumber, apiCategory, authenticated, getAccessToken, refreshNonce]);

  const adjustPoints = useCallback((id: string, delta: number) => {
    setComments((prev) =>
      prev.map((c) => (c._id === id ? { ...c, points: c.points + delta } : c)),
    );
  }, []);

  const { handleVoteComment } = useCommentVote({
    onAdjustPoints: adjustPoints,
    categoryKey: apiCategory,
    pathPrefix: basePathPrefix,
  });

  return (
    <div>
      {loading && comments.length === 0 ? (
        <div style={{ color: "#828282", fontSize: "9pt", padding: "12px 16px" }}>
          Loading comments…
        </div>
      ) : null}
      {!loading && comments.length === 0 ? (
        <div style={{ color: "#828282", fontSize: "9pt", padding: "12px 16px" }}>
          {pageNumber > 0 ? "No more comments." : "No comments yet."}
        </div>
      ) : null}
      {comments.map((comment) => {
        const canVote =
          !comment.isLegacy || isPrivateHeadlineBoard(comment.category, basePathPrefix);
        const isUpvoted = canVote && upvotedSubmissionIds.has(comment._id);
        const itemId = String(comment.item ?? "").trim();
        const replyQuery = itemId ? `?item=${encodeURIComponent(itemId)}` : "";

        return (
          <div key={comment._id} style={{ marginBottom: "14px" }}>
            <div className="default">
              <div style={{ marginTop: "2px", marginBottom: "-10px" }}>
                <CommentHeader
                  comment={comment}
                  isUpvoted={isUpvoted}
                  onVote={handleVoteComment}
                  voteClassVariant="comment"
                  contextLink={
                    itemId
                      ? {
                          to: itemThreadHref(basePathPrefix, itemId),
                          itemId,
                          onClick: () =>
                            primeItemThreadNavigation(basePathPrefix, apiCategory, itemId),
                        }
                      : null
                  }
                />
              </div>
              <br />
              <div className="comment">
                <div className="commtext c00" style={{ marginLeft: "40px" }}>
                  {comment.comment}
                </div>
                <div style={{ marginLeft: "40px" }}>
                  <p>
                    <u>
                      <Link
                        className="reply"
                        id={`${comment._id}&`}
                        rel="nofollow"
                        style={{ cursor: "pointer" }}
                        to={`${basePathPrefix}/comments/selected/${encodeURIComponent(comment._id)}${replyQuery}`}
                        onClick={(e) => {
                          const viewer = username ?? localStorage.getItem("username");
                          if (!viewer || viewer === "null") {
                            e.preventDefault();
                            login();
                            return;
                          }
                          localStorage.setItem("selectedCommentIn", comment._id);
                          if (itemId) {
                            primeItemThreadNavigation(basePathPrefix, apiCategory, itemId);
                          }
                        }}
                      >
                        reply
                      </Link>
                    </u>
                  </p>
                </div>
              </div>
            </div>
            {comment.replyNodes?.length || comment.replies?.length ? (
              <div style={{ marginLeft: "40px", marginTop: "12px" }}>
                <RenderReplies
                  replies={comment.replies}
                  replyNodes={comment.replyNodes}
                  pathPrefix={basePathPrefix}
                  itemId={itemId}
                  onReplyPosted={() => setRefreshNonce((n) => n + 1)}
                />
              </div>
            ) : null}
          </div>
        );
      })}

      <div
        style={{
          display: "flex",
          flexDirection: "row",
          marginTop: "20px",
          marginLeft: "30px",
        }}
      >
        {pageNumber > 0 ? (
          <div
            id="back-page"
            style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
            onClick={() => setPageNumber((prevPage) => Math.max(0, prevPage - 1))}
          >
            Back
          </div>
        ) : null}
        {!loading && hasMore && comments.length > 0 ? (
          <div
            id="next-page"
            style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
            onClick={() => setPageNumber((prevPage) => prevPage + 1)}
          >
            Next
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default CommentsPage;
