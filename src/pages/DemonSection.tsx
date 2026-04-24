import logoDegen from "../assets/commentmemes/logo-degen.png";
import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

const DemonSection = () => {
  return (
    <TopNewsMenuShell
      variant="image"
      logo={<HubBrandedLogoImage src={logoDegen} alt="Top News Degen" />}
    />
  );
};

export default DemonSection;
