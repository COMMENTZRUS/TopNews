import IndexSelectedUser from "../components/crypto/userContent";
import { HnPageShell, TopNewsBoardNavLinks } from "../components/layout/HnPageShell";

function CryptoUser() {
  return (
    <HnPageShell
      wrapperClassName="crypto-user-page"
      accentColor="grey"
      navLeft={<TopNewsBoardNavLinks />}
      pageSpaceHeight={10}
      contentStyle={{ padding: "12px 20px" }}
      footerMode="full"
    >
      <IndexSelectedUser />
    </HnPageShell>
  );
}

export default CryptoUser;
