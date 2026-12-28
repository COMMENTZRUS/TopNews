import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import CryptoSelectedItem from "../components/crypto/cryptoSelectedItem";
import SelectedItemComments from "../components/crypto/cryptoSelectedItemComments";
import { CommentPostError } from "../components/commentProtocol/CommentPostError";
import { HumanityPayoutPrompt } from "../components/commentProtocol/HumanityPayoutPrompt";
import { CategoryNavLinks, HnPageShell } from "../components/layout/HnPageShell";
import { useProtocolCommentSubmit } from "../hooks/useProtocolCommentSubmit";
import { type LegacyComment } from "../lib/commentProtocol/adapter";
import { categoryInstanceForKey } from "../lib/categoryInstances";

export default function CategoryItemPage({ categoryKey }: { categoryKey: string }) {
  const { id } = useParams<{ id: string }>();
  const instance = useMemo(() => categoryInstanceForKey(categoryKey), [categoryKey]);
  const { pathPrefix, title, accent } = instance;

  const [bodyInput, setBodyInput] = useState("");
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [optimisticComments, setOptimisticComments] = useState<LegacyComment[]>([]);
  const [liveCommentCount, setLiveCommentCount] = useState<number | null>(null);
  const { posting, postError, setPostError, submitComment } = useProtocolCommentSubmit();

  useEffect(() => {
    localStorage.setItem("tnCommentCategory", instance.categoryKey);
    localStorage.setItem("tnItemPathPrefix", pathPrefix);
    if (id) localStorage.setItem("selectedItem", id);
    setOptimisticComments([]);
    setLiveCommentCount(null);
    setPostError(null);
  }, [id, pathPrefix, instance.categoryKey, setPostError]);

  const handleSubmitComment = async () => {
    const created = await submitComment({
      body: bodyInput,
      pathPrefix,
      itemId: id || "",
    });
    if (created) {
      setBodyInput("");
      setOptimisticComments((prev) => [created, ...prev]);
      setRefreshSignal((n) => n + 1);
    }
  };

  return (
    <HnPageShell
      wrapperClassName="crypto-news-item-page"
      accentColor={accent}
      pathPrefix={pathPrefix}
      navLeft={<CategoryNavLinks pathPrefix={pathPrefix} title={title} />}
      pageSpaceHeight={10}
      footerMode="compact"
    >
      <table border={0} cellPadding={0} cellSpacing={0} style={{ marginLeft: "10px" }}>
        <tbody>
          <tr>
            <td>
              <table className="fatitem" border={0}>
                <tbody>
                  <tr>
                    <td>
                      <CryptoSelectedItem
                        pathPrefix={pathPrefix}
                        categoryKey={instance.categoryKey}
                        itemId={id}
                        liveCommentCount={liveCommentCount}
                      />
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
                      />
                      <br />
                      <br />
                      <button
                        type="button"
                        onClick={() => void handleSubmitComment()}
                        disabled={posting || !bodyInput.trim()}
                      >
                        {posting ? "Posting..." : "Add Comment"}
                      </button>
                      <CommentPostError error={postError} />
                      <HumanityPayoutPrompt />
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
                        pathPrefix={pathPrefix}
                        categoryKey={instance.categoryKey}
                        itemId={id}
                        hasSiblingItemMeta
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
    </HnPageShell>
  );
}
