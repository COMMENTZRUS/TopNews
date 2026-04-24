import logoDegen from "../assets/commentmemes/logo-degen.png";
import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

const DegenSection = () => {
  return (
    <TopNewsMenuShell
      variant="image"
      hub="degen"
      logo={<HubBrandedLogoImage src={logoDegen} alt="Top News Degen" />}
    />
  );
};

export default DegenSection;
