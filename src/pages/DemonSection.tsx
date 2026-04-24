import logoDegen from "../assets/commentmemes/logo-degen.png";
import {
  TopNewsMenuShell,
  hubImageLogoStyle,
} from "../components/TopNewsMenuShell";

/** Demon route — new Degen logo asset + same shell / menu as main hub */
const DemonSection = () => {
  return (
    <TopNewsMenuShell
      logo={
        <img
          src={logoDegen}
          alt="Top News Degen"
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

export default DemonSection;
