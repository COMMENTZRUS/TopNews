import logoDenizen from "../assets/commentmemes/logo-denizen.png";
import {
  TopNewsMenuShell,
  hubImageLogoStyle,
} from "../components/TopNewsMenuShell";

/** Angel route — new Denizen logo asset + same shell / menu as main hub */
const AngelSection = () => {
  return (
    <TopNewsMenuShell
      logo={
        <img
          src={logoDenizen}
          alt="Top News Denizen"
          width={800}
          height={320}
          loading="eager"
          decoding="async"
          style={hubImageLogoStyle}
        />
      }
    />
  );
};

export default AngelSection;
