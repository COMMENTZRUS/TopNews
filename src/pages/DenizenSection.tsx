import logoDenizen from "../assets/commentmemes/logo-denizen.png";
import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

const DenizenSection = () => {
  return (
    <TopNewsMenuShell
      variant="image"
      logo={<HubBrandedLogoImage src={logoDenizen} alt="Top News Denizen" />}
    />
  );
};

export default DenizenSection;
