import { useMemo } from "react";
import { useLocation } from "react-router-dom";
import logoDegen from "../assets/commentmemes/logo-degen.png";
import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

const DEGEN_CATEGORY_TITLES: Record<string, string> = {
  "/degen/dark-ai": "Dark AI",
  "/degen/robotics": "Robotics",
  "/degen/cyberhacks": "CyberHacks",
  "/degen/psychedelics": "Psychedelics",
  "/degen/gangsta-rap": "Gangsta Rap",
  "/degen/politics": "Politics",
  "/degen/sportsbetting": "Sportsbetting",
  "/degen/degen": "DEGEN",
};

export default function DegenCategoryPage() {
  const { pathname } = useLocation();
  const categoryTitle = useMemo(
    () => DEGEN_CATEGORY_TITLES[pathname] ?? "Degen Category",
    [pathname]
  );

  return (
    <div>
      <TopNewsMenuShell
        variant="image"
        hub="degen"
        logo={<HubBrandedLogoImage src={logoDegen} alt="Top News Degen" />}
      />
      <div
        style={{
          position: "fixed",
          bottom: "20px",
          left: "50%",
          transform: "translateX(-50%)",
          background: "#fff",
          border: "1px solid rgba(0,0,0,0.2)",
          borderRadius: "6px",
          padding: "8px 14px",
          fontFamily: "Verdana, Geneva, sans-serif",
          fontSize: "12px",
          color: "#333",
        }}
      >
        Degen category: <strong>{categoryTitle}</strong>
      </div>
    </div>
  );
}
