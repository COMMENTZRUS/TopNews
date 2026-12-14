import IndexCurrentUser from "../components/crypto/profileContent";
import { HnPageShell, TopNewsBoardNavLinks } from "../components/layout/HnPageShell";

function CryptoProfile() {
  return (
    <HnPageShell
      accentColor="grey"
      navLeft={<TopNewsBoardNavLinks />}
      pageSpaceHeight={10}
      contentStyle={{ padding: "16px 20px" }}
      footerMode="full"
    >
      <IndexCurrentUser />
    </HnPageShell>
  );
}

export default CryptoProfile;
