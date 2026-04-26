import { useMemo } from "react";
import { useLocation } from "react-router-dom";
import logoDenizen from "../assets/commentmemes/logo-denizen.png";
import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

const DENIZEN_CATEGORY_TITLES: Record<string, string> = {
  "/denizen/good-books": "Good Books",
  "/denizen/open-source-ai": "Open Source AI",
  "/denizen/cool-hardware": "Cool Hardware",
  "/denizen/nature": "Nature",
  "/denizen/lo-fi-music": "Lo-Fi Music",
  "/denizen/ai-agriculture": "AI Agriculture",
  "/denizen/online-courses": "Online Courses",
  "/denizen/travel-destinations": "Travel Destinations",
};

export default function DenizenCategoryPage() {
  const { pathname } = useLocation();
  const categoryTitle = useMemo(
    () => DENIZEN_CATEGORY_TITLES[pathname] ?? "Denizen Category",
    [pathname]
  );

  return (
    <div>
      <TopNewsMenuShell
        variant="image"
        hub="denizen"
        logo={<HubBrandedLogoImage src={logoDenizen} alt="Top News Denizen" />}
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
        Denizen category: <strong>{categoryTitle}</strong>
      </div>
    </div>
  );
}
