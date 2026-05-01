import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

/** `public/denizen-hub-logo.png` — replace that file and redeploy. `?v=` uses commit SHA so caches refresh each deploy. */
const DENIZEN_HUB_LOGO_SRC =
  __GIT_COMMIT__.length > 0
    ? `/denizen-hub-logo.png?v=${encodeURIComponent(__GIT_COMMIT__.slice(0, 12))}`
    : "/denizen-hub-logo.png";

const DenizenSection = () => {
  return (
    <TopNewsMenuShell
      variant="image"
      hub="denizen"
      logo={
        <HubBrandedLogoImage
          src={DENIZEN_HUB_LOGO_SRC}
          alt="Top News Denizen"
          zoom={1.08}
          yOffset={6}
        />
      }
    />
  );
};

export default DenizenSection;
