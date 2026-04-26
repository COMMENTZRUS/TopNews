import { useMemo, type ComponentType } from "react";
import { Link, useLocation } from "react-router-dom";
import "../../public/news.css";
import HeaderMain from "./header";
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
};

const CATEGORY_CONFIGS: CategoryConfig[] = [
  { prefix: "/denizen/good-books", title: "Books", accent: "#053eff", ItemsComponent: CryptoItems },
  { prefix: "/denizen/open-source-ai", title: "OSS AI", accent: "purple", ItemsComponent: AIItems },
  { prefix: "/denizen/cool-hardware", title: "Cool Hardware", accent: "green", ItemsComponent: MemecoinItems },
  { prefix: "/denizen/nature", title: "Nature", accent: "#5d6d2a", ItemsComponent: DePINItems },
  { prefix: "/denizen/lo-fi-music", title: "Lo-Fi Music", accent: "red", ItemsComponent: NFTItems },
  { prefix: "/denizen/ai-agriculture", title: "AI Agriculture", accent: "orange", ItemsComponent: DeSciItems },
  { prefix: "/denizen/online-courses", title: "Online Courses", accent: "brown", ItemsComponent: FilmItems },
  { prefix: "/denizen/travel-destinations", title: "Destinations", accent: "#122ea8", ItemsComponent: GamingItems },
  { prefix: "/degen/dark-ai", title: "Dark AI", accent: "#053eff", ItemsComponent: AIItems },
  { prefix: "/degen/robotics", title: "Robotics", accent: "purple", ItemsComponent: DePINItems },
  { prefix: "/degen/cyberhacks", title: "CyberHacks", accent: "green", ItemsComponent: CryptoItems },
  { prefix: "/degen/psychedelics", title: "Psychedelics", accent: "#5d6d2a", ItemsComponent: MemecoinItems },
  { prefix: "/degen/gangsta-rap", title: "Gangsta Rap", accent: "black", ItemsComponent: FilmItems },
  { prefix: "/degen/politics", title: "Politics", accent: "orange", ItemsComponent: DeSciItems },
  { prefix: "/degen/sportsbetting", title: "Sportsbetting", accent: "red", ItemsComponent: GamingItems },
  { prefix: "/degen/degen", title: "DEGEN", accent: "#122ea8", ItemsComponent: NFTItems },
];

const SUBNAV = ["new", "comments", "ask", "show", "jobs", "submit"];

export default function HubCategoryInstancePage() {
  const { pathname } = useLocation();
  const config = useMemo(
    () => CATEGORY_CONFIGS.find((item) => pathname.startsWith(item.prefix)) ?? CATEGORY_CONFIGS[0],
    [pathname]
  );
  const { title, accent, prefix, ItemsComponent } = config;

  return (
    <div id="root">
      <script type="module" src="index.mjs"></script>
      <center>
        <table id="hnmain" cellPadding="0" cellSpacing="0" width="85%" style={{ backgroundColor: "#f5f8f8" }}>
          <tbody>
            <tr>
              <td style={{ backgroundColor: "#053eff" }}>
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
                <table cellPadding="0" cellSpacing="0">
                  <tbody>
                    <tr>
                      <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
                        <ItemsComponent />
                      </td>
                    </tr>
                  </tbody>
                </table>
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
