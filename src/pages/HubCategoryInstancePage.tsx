import { useMemo, type ComponentType } from "react";
import { Link, useLocation } from "react-router-dom";
import "../../public/news.css";
import HeaderMain from "./header";
import { usePrivy } from "@privy-io/react-auth";
import CommentsCrypto from "./CommentsCrypto";
import CommentsAI from "./CommentsAI";
import CommentsMemecoins from "./CommentsMemecoins";
import CommentsDePIN from "./CommentsDePIN";
import CommentsNFT from "./CommentsNFT";
import CommentsDeSci from "./CommentsDeSci";
import CommentsFilm from "./CommentsFilm";
import CommentsGaming from "./CommentsGaming";
import CryptoItems from "../components/crypto/cryptoMainItems";
import AIItems from "../components/ai/aiMainItems";
import MemecoinItems from "../components/memecoins/memecoinsMainItems";
import DePINItems from "../components/depin/DePINMainItems";
import NFTItems from "../components/nft/NFTMainItems";
import DeSciItems from "../components/desci/DeSciMainItems";
import FilmItems from "../components/film/FilmMainItems";
import GamingItems from "../components/gaming/GamingMainItems";

type CategoryConfig = {
  prefix: string;
  title: string;
  accent: string;
  ItemsComponent: ComponentType;
  CommentsComponent: ComponentType;
};

const CATEGORY_CONFIGS: CategoryConfig[] = [
  { prefix: "/denizen/good-books", title: "Books", accent: "#053eff", ItemsComponent: CryptoItems, CommentsComponent: CommentsCrypto },
  { prefix: "/denizen/open-source-ai", title: "OSS AI", accent: "purple", ItemsComponent: AIItems, CommentsComponent: CommentsAI },
  { prefix: "/denizen/cool-hardware", title: "Cool Hardware", accent: "green", ItemsComponent: MemecoinItems, CommentsComponent: CommentsMemecoins },
  { prefix: "/denizen/nature", title: "Nature", accent: "#5d6d2a", ItemsComponent: DePINItems, CommentsComponent: CommentsDePIN },
  { prefix: "/denizen/lo-fi-music", title: "Lo-Fi Music", accent: "red", ItemsComponent: NFTItems, CommentsComponent: CommentsNFT },
  { prefix: "/denizen/ai-agriculture", title: "AI Agriculture", accent: "orange", ItemsComponent: DeSciItems, CommentsComponent: CommentsDeSci },
  { prefix: "/denizen/online-courses", title: "Online Courses", accent: "brown", ItemsComponent: FilmItems, CommentsComponent: CommentsFilm },
  { prefix: "/denizen/travel-destinations", title: "Destinations", accent: "#122ea8", ItemsComponent: GamingItems, CommentsComponent: CommentsGaming },
  { prefix: "/degen/dark-ai", title: "Dark AI", accent: "#053eff", ItemsComponent: AIItems, CommentsComponent: CommentsAI },
  { prefix: "/degen/robotics", title: "Robotics", accent: "orange", ItemsComponent: DePINItems, CommentsComponent: CommentsDePIN },
  { prefix: "/degen/cyberhacks", title: "CyberHacks", accent: "green", ItemsComponent: CryptoItems, CommentsComponent: CommentsCrypto },
  { prefix: "/degen/psychedelics", title: "Psychedelics", accent: "#5d6d2a", ItemsComponent: MemecoinItems, CommentsComponent: CommentsMemecoins },
  { prefix: "/degen/gangsta-rap", title: "Gangsta Rap", accent: "black", ItemsComponent: FilmItems, CommentsComponent: CommentsFilm },
  { prefix: "/degen/politics", title: "Politics", accent: "purple", ItemsComponent: DeSciItems, CommentsComponent: CommentsDeSci },
  { prefix: "/degen/sportsbetting", title: "Sportsbetting", accent: "red", ItemsComponent: GamingItems, CommentsComponent: CommentsGaming },
  { prefix: "/degen/degen", title: "DEGEN", accent: "#122ea8", ItemsComponent: NFTItems, CommentsComponent: CommentsNFT },
];

const SUBNAV = ["new", "comments", "ask", "show", "jobs", "submit"];

export default function HubCategoryInstancePage() {
  const { login } = usePrivy();
  const { pathname } = useLocation();
  const config = useMemo(
    () => CATEGORY_CONFIGS.find((item) => pathname.startsWith(item.prefix)) ?? CATEGORY_CONFIGS[0],
    [pathname]
  );
  const { title, accent, prefix, ItemsComponent, CommentsComponent } = config;
  const isCommentsRoute = pathname.endsWith("/comments");
  const isSubmitRoute = pathname.endsWith("/submit");

  const handleCategorySubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const username = localStorage.getItem("username");
    if (!username || username === "null") {
      login();
      return;
    }

    const formData = new FormData(event.currentTarget);
    const submitTitle = String(formData.get("title") || "").trim();
    const submitUrl = String(formData.get("url") || "").trim();
    const submitText = String(formData.get("text") || "").trim();

    if (!submitTitle) {
      alert("Title is required.");
      return;
    }

    const response = await fetch("https://toptop-api-facbf95cbd23.herokuapp.com/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: submitTitle,
        url: submitUrl,
        points: 0,
        text: submitText,
        author: username,
        isFlagged: 0,
        category: title,
      }),
    });

    if (!response.ok) {
      alert("Submit failed. Please try again.");
      return;
    }

    window.location.href = prefix;
  };

  return (
    <div id="root">
      <script type="module" src="index.mjs"></script>
      <center>
        <table id="hnmain" cellPadding="0" cellSpacing="0" width="85%" style={{ backgroundColor: "#f5f8f8" }}>
          <tbody>
            <tr>
              <td style={{ backgroundColor: accent }}>
                <table cellPadding="0" cellSpacing="0" width="100%" style={{ padding: "2px" }}>
                  <tbody>
                    <tr>
                      <td style={{ lineHeight: "12pt", height: "18px" }}>
                        <span className="pagetop" style={{ color: "white" }}>
                          <b className="hnname" style={{ color: "white" }}>
                            <Link style={{ color: "white", marginLeft: "3px" }} to={prefix}>
                              {title}
                            </Link>{" "}
                          </b>
                          {SUBNAV.map((item, idx) => (
                            <span key={item}>
                              {idx > 0 ? " | " : ""}
                              <Link to={`${prefix}/${item}`} style={{ color: "white" }}>
                                {item}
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
            <tr id="pagespace" style={{ height: "5px" }}></tr>
            <tr>
              <td style={{ padding: "6px 10px 2px", fontSize: "11px", color: "#5c5c5c" }}>
                Instance: <strong>{title}</strong>
              </td>
            </tr>
            <tr>
              <td>
                {isSubmitRoute ? (
                  <table border={0}>
                    <tbody>
                      <tr>
                        <td style={{ padding: "8px 12px", color: "#444", fontSize: "12px" }}>
                          Submitting to category: <strong>{title}</strong>
                        </td>
                      </tr>
                      <tr>
                        <td>
                          <form onSubmit={handleCategorySubmit}>
                            <table border={0}>
                              <tbody>
                                <tr>
                                  <td>title</td>
                                  <td>
                                    <input type="text" name="title" id="title" style={{ minWidth: "314px" }} />
                                  </td>
                                </tr>
                                <tr>
                                  <td>url</td>
                                  <td>
                                    <input
                                      type="url"
                                      name="url"
                                      id="url"
                                      size={50}
                                      style={{ width: "90%", maxWidth: "414px" }}
                                    />
                                  </td>
                                </tr>
                                <tr>
                                  <td>text</td>
                                  <td>
                                    <textarea name="text" rows={4} cols={49} id="body"></textarea>
                                  </td>
                                </tr>
                                <tr>
                                  <td></td>
                                  <td>
                                    <button type="submit">Submit</button>
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </form>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                ) : isCommentsRoute ? (
                  <table cellPadding="0" cellSpacing="0">
                    <tbody>
                      <tr>
                        <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
                          <CommentsComponent />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                ) : (
                  <table cellPadding="0" cellSpacing="0">
                    <tbody>
                      <tr>
                        <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
                          <ItemsComponent />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                )}
              </td>
            </tr>
            <tr>
              <td>
                <img src="./Hacker News_files/s.gif" height="10" width="0" />
                <table width="100%" cellSpacing="0" cellPadding="1">
                  <tbody>
                    <tr>
                      <td style={{ backgroundColor: accent }}></td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </center>
    </div>
  );
}
