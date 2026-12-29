import { Link } from "react-router-dom";
import { HnPageShell } from "../components/layout/HnPageShell";

const sectionHeadingStyle: React.CSSProperties = {
  fontSize: "14px",
  fontWeight: 700,
  color: "#111",
  margin: "20px 0 6px",
  borderBottom: "1px solid #d5dede",
  paddingBottom: "3px",
};

const listStyle: React.CSSProperties = {
  margin: "6px 0 12px",
  paddingLeft: "20px",
  lineHeight: 1.6,
};

const paragraphStyle: React.CSSProperties = {
  margin: "0 0 10px",
  lineHeight: 1.6,
};

export default function PrivacyPage() {
  return (
    <HnPageShell
      accentColor="#053eff"
      footerMode="compact"
      navLeft={
        <>
          <b className="hnname" style={{ color: "white", marginLeft: "4px" }}>
            <Link to="/" style={{ color: "white" }}>
              TopNews Network
            </Link>
          </b>
          {" | "}
          <Link to="/pools" style={{ color: "white" }}>
            Prize Pools
          </Link>
          {" | "}
          <Link to="/terms" style={{ color: "white" }}>
            Terms of Service
          </Link>
        </>
      }
      contentStyle={{
        padding: "18px 20px",
        fontFamily: "Verdana, Geneva, sans-serif",
        fontSize: "12px",
        color: "#222",
      }}
    >
      <div style={{ maxWidth: "780px", margin: "0 auto", textAlign: "left" }}>
        <p style={{ fontSize: "11px", color: "#666", margin: "0 0 12px" }}>
          <strong>TopNews Network — Unstoppable Code LLC</strong>
          <br />
          Site: <a href="https://topnews.network">https://topnews.network</a>
          <br />
          Last updated: <time dateTime="2026-12-29">29 December 2026</time>
        </p>

        <h1 style={{ fontSize: "18px", margin: "0 0 10px", color: "#000" }}>Privacy Policy</h1>

        <p style={paragraphStyle}>
          This Privacy Policy explains how <strong>Unstoppable Code LLC</strong>, a Wyoming limited
          liability company (&ldquo;<strong>we</strong>,&rdquo; &ldquo;<strong>us</strong>,&rdquo;
          or &ldquo;<strong>our</strong>&rdquo;), collects, uses, and shares information when you
          use <a href="https://topnews.network">topnews.network</a> and its related APIs and
          features (the &ldquo;<strong>Services</strong>&rdquo;). By using the Services, you also
          agree to our <Link to="/terms">Terms of Service</Link>.
        </p>

        <h2 style={sectionHeadingStyle}>1. Information We Collect</h2>
        <ul style={listStyle}>
          <li>
            <strong>Account &amp; authentication data.</strong> We use{" "}
            <a href="https://www.privy.io/" target="_blank" rel="noopener noreferrer">
              Privy
            </a>{" "}
            with email-required onboarding (<code>loginMethods: [&quot;email&quot;]</code>) to
            authenticate users; after signing in with a verified email address, you may also link
            external Solana or Ethereum wallets in your profile. We store your Privy identifier,
            public username, required email address (and notification preferences), linked public
            wallet addresses, karma/reputation scores, and OG69 NFT verification status.
          </li>
          <li>
            <strong>Public submissions &amp; messages.</strong> News links, job postings, comments,
            replies, upvotes, and leaderboard rankings you submit are public by design. Direct
            messages between users are stored to deliver messaging functionality.
          </li>
          <li>
            <strong>Payments, Prize Pools &amp; withdrawals.</strong> When you fund a Prize Pool,
            tip another user, check out by card via{" "}
            <a href="https://stripe.com/privacy" rel="noopener noreferrer">
              Stripe
            </a>
            , or claim/withdraw USDC, we record transaction hashes, amounts, wallet addresses, and
            ledger entries. Full payment card numbers are processed directly by Stripe and are not
            stored on our servers.
          </li>
          <li>
            <strong>Tax &amp; compliance records.</strong> Where required by law (such as OFAC
            sanctions compliance or IRS Form 1099-MISC / Form W-9 / Form W-8BEN reporting for Prize
            Pool payouts), we may collect and retain identity and tax documentation.
          </li>
          <li>
            <strong>Proof-of-Humanity verification.</strong> To protect Prize Pools against bots and
            sybil accounts, users may optionally verify humanity via{" "}
            <a href="https://www.humanity.org/" rel="noopener noreferrer">
              Humanity Protocol
            </a>{" "}
            (zero-knowledge palm scan) or{" "}
            <a href="https://passport.human.tech/" rel="noopener noreferrer">
              Gitcoin / Human Passport
            </a>{" "}
            (public Humanity score check on your linked Ethereum wallet address). TopNews receives
            only verification status / attestation signals and score eligibility—
            <strong>no biometric photos, palm images, or raw biometric templates are collected or
            stored by TopNews</strong>.
          </li>
          <li>
            <strong>Analytics, telemetry &amp; ad-cohort technologies.</strong> On public news
            boards, we use <strong>Google Analytics 4</strong> (<code>gtag.js</code>, with
            sensitive OAuth/checkout query parameters stripped) for aggregate traffic and navigation
            analytics, <strong>Microsoft Clarity</strong> for usability diagnostics on public pages
            (with masking on sensitive UI containers), <strong>Cloudflare Web Analytics</strong>{" "}
            for privacy-first page performance metrics, and the{" "}
            <a href="https://fairtradedata.org/" target="_blank" rel="noopener noreferrer">
              Fair Trade Data Protocol (FTDP)
            </a>{" "}
            v1.7.0 Free Compliance Suite SDK to capture anonymous page views, clicks, and scroll
            depth only (with automatic form capture, cookie reading, and cookie bridging disabled).
            GA4, Microsoft Clarity, and FTDP are automatically suppressed on private and sensitive
            routes (account/profile, wallets, DMs, notifications, user votes, profile jobs,
            token-gated boards, humanity verification callbacks, and admin routes).
          </li>
          <li>
            <strong>Technical &amp; security logs.</strong> Our hosting, CDN, and API infrastructure
            may log IP addresses, browser user agents, request timestamps, and diagnostic data to
            prevent abuse, bots, and fraud.
          </li>
        </ul>

        <h2 style={sectionHeadingStyle}>2. How We Use Information</h2>
        <ul style={listStyle}>
          <li>Operate discussion boards, search, notifications, and daily Top-30 leaderboards;</li>
          <li>Verify OG69 NFT ownership for token-gated boards and badges;</li>
          <li>Verify Proof-of-Humanity eligibility (Humanity Protocol / Gitcoin Human Passport) for Prize Pool payouts;</li>
          <li>Process Prize Pool contributions, tips, and USDC reward claims;</li>
          <li>Measure site performance, improve usability, and support privacy-safe ad cohorts;</li>
          <li>Detect spam, bots, vote manipulation, and sanctions violations;</li>
          <li>Comply with tax reporting and other legal obligations.</li>
        </ul>

        <h2 style={sectionHeadingStyle}>3. Sharing &amp; Third-Party Services</h2>
        <p style={paragraphStyle}>
          We share information only as needed with infrastructure and service providers—including{" "}
          <strong>Privy</strong> (authentication &amp; wallets), <strong>Stripe</strong> (card
          checkout), <strong>Humanity Protocol</strong> and{" "}
          <strong>Gitcoin / Human Passport</strong> (zero-knowledge Proof-of-Humanity and public
          wallet score checks), <strong>Google Analytics 4</strong>,{" "}
          <strong>Microsoft Clarity</strong>, <strong>Cloudflare Web Analytics</strong>,{" "}
          <strong>Fair Trade Data Protocol (FTDP / fairtradedata.org)</strong>, hosting/database
          providers, blockchain RPC nodes, and integrated ecosystem services such as Comment
          Protocol and Panorama Protocol—or when required by law. We do not sell personal
          information to third-party data brokers.
        </p>

        <h2 style={sectionHeadingStyle}>4. Retention &amp; On-Chain Permanence</h2>
        <p style={paragraphStyle}>
          We retain off-chain account, content, and ledger data for as long as needed to operate the
          Services and satisfy legal, tax, and anti-fraud obligations.{" "}
          <strong>
            Blockchain transactions, wallet addresses, and IPFS-anchored protocol records are
            public and permanent by design and cannot be erased or modified
          </strong>{" "}
          even if you delete your account or request removal of off-chain content.
        </p>

        <h2 style={sectionHeadingStyle}>5. Your Rights &amp; Choices</h2>
        <p style={paragraphStyle}>
          Depending on where you live (including under GDPR, UK GDPR, or California CCPA/CPRA), you
          may request access to, correction of, or deletion of off-chain personal data we hold about
          you, subject to legal and recordkeeping exceptions. You can manage email notifications in
          your profile or contact us below to submit a privacy request.
        </p>

        <h2 style={sectionHeadingStyle}>6. Children</h2>
        <p style={paragraphStyle}>
          The Services are not directed to children under <strong>13</strong> (and Prize Pool
          payouts, card payments, and wallet features require users to be at least{" "}
          <strong>18</strong>). If you believe a child under 13 has provided personal information,
          contact us and we will promptly delete it.
        </p>

        <h2 style={sectionHeadingStyle}>7. Contact</h2>
        <p style={paragraphStyle}>
          <strong>Unstoppable Code LLC</strong> (Wyoming Limited Liability Company)
          <br />
          Email: <a href="mailto:hello@unstoppablecode.com">hello@unstoppablecode.com</a>
          <br />
          See also: <Link to="/terms">Terms of Service</Link> ·{" "}
          <Link to="/terms#prize-pools">Prize Pool Rules</Link> ·{" "}
          <Link to="/terms#og69">OG69 NFT Terms</Link>
        </p>
      </div>
    </HnPageShell>
  );
}
