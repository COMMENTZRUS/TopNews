import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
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

export default function TermsPage() {
  const { hash } = useLocation();

  useEffect(() => {
    if (!hash) return;
    const targetId = hash.slice(1);
    if (!targetId) return;
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [hash]);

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
          <Link to="/privacy" style={{ color: "white" }}>
            Privacy Policy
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
          Last updated: <time dateTime="2026-12-23">23 December 2026</time>
        </p>

        <h1 style={{ fontSize: "18px", margin: "0 0 10px", color: "#000" }}>
          Terms of Service, Official Prize Pool Rules &amp; NFT Terms
        </h1>

        <p style={paragraphStyle}>
          These Terms of Service (the &ldquo;<strong>Terms</strong>&rdquo;) are a binding agreement
          between you and <strong>Unstoppable Code LLC</strong>, a Wyoming limited liability
          company (&ldquo;<strong>Unstoppable Code</strong>,&rdquo; &ldquo;<strong>we</strong>
          ,&rdquo; &ldquo;<strong>us</strong>,&rdquo; or &ldquo;<strong>our</strong>&rdquo;),
          governing your access to and use of{" "}
          <a href="https://topnews.network">topnews.network</a>, its discussion boards, APIs,
          wallets, smart contract interfaces, and token-gated features (the &ldquo;
          <strong>Services</strong>&rdquo;). By using the Services, you agree to these Terms and our{" "}
          <Link to="/privacy">Privacy Policy</Link>.
        </p>

        <h2 style={sectionHeadingStyle}>1. Eligibility &amp; Sanctions Compliance</h2>
        <ul style={listStyle}>
          <li>
            <strong>Age.</strong> You must be at least <strong>13 years old</strong> to browse or
            post, and at least <strong>18 years old</strong> (or the age of majority in your
            jurisdiction) to fund Prize Pools, use Tip Jar / card checkout / wallet features, hold
            gated NFTs for access, or claim USDC rewards.
          </li>
          <li>
            <strong>OFAC Sanctions.</strong> You represent that you are not located in, organized
            in, or a resident of any jurisdiction subject to comprehensive U.S. OFAC sanctions, and
            that neither you nor any wallet address you use appears on the OFAC SDN list or any
            restricted party list. We may block access, wallets, or withdrawals to comply with
            applicable law.
          </li>
          <li>
            <strong>Void Where Prohibited.</strong> Participation in Prize Pools is void where
            prohibited or restricted by law.
          </li>
        </ul>

        <h2 id="prize-pools" style={sectionHeadingStyle}>
          2. Prize Pools &amp; Official Skill-Contest Rules
        </h2>
        <p style={paragraphStyle}>
          TopNews operates skill- and merit-based community reward pools (&ldquo;
          <strong>Prize Pools</strong>&rdquo;) across its discussion boards.
        </p>
        <ul style={listStyle}>
          <li>
            <strong>NO PURCHASE NECESSARY ON STANDARD BOARDS.</strong> Posting links, commenting,
            replying, earning upvotes/karma, and competing for Prize Pool distributions across all
            public TopNews boards is <strong>free</strong>. No NFT purchase, card payment, or USDC
            contribution is required to participate or win on public boards. (See Section 4 below
            for special rules governing the token-gated <em>A Rich Man&apos;s News</em> board.)
          </li>
          <li>
            <strong>Daily Epoch &amp; 1% Split.</strong> Each daily window runs for 24 hours ending
            at <strong>08:00 UTC (3:00 AM EST / Midnight PST)</strong>. Once a board&apos;s Prize
            Pool holds at least <strong>$1.00 USDC</strong>, the system distributes{" "}
            <strong>1.00% (100 bps)</strong> of the active pool balance per day equally across up to
            the <strong>Top 30 contributors</strong> on that board for that day (headline posts,
            upvotes, comments, and replies).
          </li>
          <li>
            <strong>Unfilled Slots &amp; Rounding.</strong> Each qualifying Top-30 contributor
            receives <strong>1/30th</strong> of the 1% daily budget. If fewer than 30 eligible
            contributors qualify, unused slots remain untouched in the pool reserve. When all 30
            slots are filled, sub-cent rounding dust (&lt; 30 micro-USDC) goes to rank #1.
          </li>
          <li>
            <strong>Tie-Breakers &amp; Anti-Manipulation.</strong> Deterministic tie-breakers use
            reputation score, activity count, and account identifier. Bots, alt/sybil accounts,
            vote-buying, self-voting rings, spam, and coordinated brigading are strictly prohibited.
            Flagged accounts or content are automatically excluded from rankings, and Unstoppable
            Code LLC reserves the sole right to audit, withhold, or forfeit accrued rewards in
            cases of suspected manipulation or Terms violations.
          </li>
          <li>
            <strong>Proof of Humanity (100-Comment Payout Gate).</strong> To protect Prize Pools
            from bots and sybil farming, accounts may participate in daily Prize Pool distributions
            for their first <strong>100 comments</strong> without verification. After reaching{" "}
            <strong>100 comments</strong>, you must complete Proof of Humanity verification via{" "}
            <strong>Humanity Protocol</strong> (zero-knowledge palm scan) or{" "}
            <strong>Gitcoin / Human Passport</strong> (linked Ethereum wallet score check) to
            remain eligible for daily Prize Pool payouts.
          </li>
          <li>
            <strong>Collecting &amp; Withdrawing Rewards.</strong> Off-chain accrued earnings can be
            collected into your Comment Earnings balance once they reach{" "}
            <strong>$0.01 USDC</strong>. Minimum USDC withdrawal thresholds from Comment Earnings
            are <strong>$1.00 USDC</strong> on Unified L1 wallets and <strong>$5.00 USDC</strong>{" "}
            on legacy off-chain wallets (Reputation Wallet and Tip Jar balances are non-withdrawable).
            Earnings dripped into an on-chain Solana Multi-Splitter PDA vault are withdrawn directly
            on-chain via <code>withdraw_usdc</code> (user pays standard network fees). On-chain
            Solana splitter parameters allow the pool owner to decrease <code>daily_bps</code>{" "}
            immediately, require a <strong>48-hour timelock</strong> for any <code>daily_bps</code>{" "}
            increase, and include a <strong>72-hour timelocked emergency owner recovery</strong> by
            protocol governance.
          </li>
        </ul>

        <h2 id="fees" style={sectionHeadingStyle}>
          3. Pool Funding &amp; 3.5% Protocol Fee (Not Charitable Donations)
        </h2>
        <ul style={listStyle}>
          <li>
            <strong>Not Tax-Deductible Donations.</strong> Unstoppable Code LLC is a{" "}
            <strong>for-profit Wyoming LLC</strong>. Although the interface may use the word
            &ldquo;Donate&rdquo; as shorthand for funding a board&apos;s Prize Pool,{" "}
            <strong>
              Prize Pool contributions are NOT charitable contributions and are NOT tax-deductible
            </strong>
            .
          </li>
          <li>
            <strong>96.5% / 3.5% Allocation.</strong> For each verified Prize Pool contribution on
            Solana or Ethereum, <strong>96.5%</strong> funds the board&apos;s Prize Pool reserve and{" "}
            <strong>3.5% (350 bps)</strong> is retained by Unstoppable Code LLC as a non-refundable
            protocol fee.
          </li>
          <li>
            <strong>Final &amp; Non-Refundable.</strong> All on-chain USDC transfers and Prize Pool
            contributions are final, irreversible, and non-refundable.
          </li>
        </ul>

        <h2 id="og69" style={sectionHeadingStyle}>
          4. Original Sixty Nine (OG69) NFTs &amp; Token-Gated Access
        </h2>
        <ul style={listStyle}>
          <li>
            <strong>Digital Collectible &amp; Access Pass Only.</strong> The{" "}
            <strong>Original Sixty Nine (OG69)</strong> ERC-721 collection (69 editions on Ethereum,
            ERC-2981 creator royalties) is a digital collectible and membership pass that currently
            unlocks access to the <em>A Rich Man&apos;s News</em> board and verified badge display.
            OG69 NFTs are <strong>not</strong> securities, equity, debt, profit-sharing rights, or
            investment contracts, and come with no promise of future value, resale liquidity, or
            revenue share. No fungible token is offered.
          </li>
          <li>
            <strong>Limited License.</strong> While you lawfully hold an OG69 NFT in a wallet you
            control, Unstoppable Code LLC grants you a personal, non-exclusive, non-transferable
            (except upon transfer of the underlying NFT) license to display the associated artwork
            for personal, non-commercial use. All underlying trademarks, brand names, and platform
            IP remain the exclusive property of Unstoppable Code LLC.
          </li>
          <li>
            <strong>Token-Gated Board Rules &amp; Restricted Jurisdictions.</strong> Access to{" "}
            <em>A Rich Man&apos;s News</em> is an optional membership perk that we may modify,
            suspend, or discontinue at any time. Because holding an OG69 NFT is required to access{" "}
            <em>A Rich Man&apos;s News</em>, any Prize Pool participation on that token-gated board
            is <strong>void where paid-entry skill contests are restricted or prohibited</strong>{" "}
            (including, without limitation, residents of Arizona, Arkansas, Louisiana, South
            Carolina, Tennessee, and any other jurisdiction where such gated participation is
            unlawful).
          </li>
        </ul>

        <h2 id="wallets" style={sectionHeadingStyle}>
          5. Wallets, Tipping, Card Checkout &amp; Non-Deposit Notice
        </h2>
        <p style={paragraphStyle}>
          TopNews integrates Privy authentication, optional card checkout via Stripe, Tip Jar
          balances, USDC tipping, Comment Earnings, and crypto withdrawals. You are solely
          responsible for verifying destination wallet addresses; blockchain transfers cannot be
          reversed.
        </p>
        <p style={paragraphStyle}>
          <strong>Not a Bank Account:</strong> Platform balances, Tip Jar balances, Comment
          Earnings, and smart contract vaults are <strong>not</strong> bank deposits, checking
          accounts, or insured stored value, are <strong>not FDIC- or SIPC-insured</strong>, and
          earn no interest. We may delay, limit, or pause withdrawals to perform fraud checks,
          chargeback holds, OFAC sanctions screening, cross-chain liquidity rebalancing, or tax
          verification.
        </p>

        <h2 id="taxes" style={sectionHeadingStyle}>
          6. Taxes &amp; Identity Verification (W-9 / W-8BEN)
        </h2>
        <p style={paragraphStyle}>
          You are solely responsible for reporting and paying all applicable taxes on USDC rewards,
          tips, and NFT transactions. Unstoppable Code LLC reserves the right to condition any
          payout or withdrawal on identity verification and delivery of a valid{" "}
          <strong>IRS Form W-9</strong> (U.S. persons, including for Form 1099-MISC reporting at
          or above applicable IRS thresholds, such as $2,000 per calendar year starting in tax year
          2026) or <strong>IRS Form W-8BEN / W-8BEN-E</strong> (non-U.S. persons, subject to any
          applicable U.S. tax withholding).
        </p>

        <h2 id="dmca" style={sectionHeadingStyle}>
          7. User Submissions, On-Chain Permanence &amp; DMCA Policy
        </h2>
        <ul style={listStyle}>
          <li>
            <strong>Content &amp; Copyright Warranty.</strong> You retain rights to your original
            posts and comments and grant Unstoppable Code LLC a worldwide, non-exclusive,
            royalty-free license to display, distribute, and index them on the Services. Do not
            paste full third-party copyrighted news articles, paywalled text, or unlicensed images;
            share links, headlines, and original commentary only.
          </li>
          <li>
            <strong>On-Chain &amp; Cross-Protocol Permanence.</strong> Comments bridged to or from
            Comment Protocol and on-chain Prize Pool transactions may be anchored permanently to
            IPFS and public blockchains (Solana / Ethereum). Public blockchain hashes and wallet
            records cannot be deleted even if content is removed from TopNews.
          </li>
          <li>
            <strong>DMCA Takedown Notice.</strong> To report copyright infringement under 17 U.S.C.
            § 512, email our DMCA Designated Agent at{" "}
            <a href="mailto:hello@unstoppablecode.com?subject=DMCA%20Takedown%20Notice%20-%20TopNews">
              hello@unstoppablecode.com
            </a>{" "}
            with: (1) identification of the copyrighted work; (2) the exact TopNews URL of the
            allegedly infringing material; (3) your contact details; (4) a good-faith statement that
            the use is unauthorized; (5) a statement under penalty of perjury that the notice is
            accurate and you are authorized to act; and (6) your signature. We may terminate repeat
            infringers.
          </li>
        </ul>

        <h2 style={sectionHeadingStyle}>8. Disclaimers, Liability Cap &amp; Governing Law</h2>
        <p style={paragraphStyle}>
          THE SERVICES, PRIZE POOLS, NFTS, AND SMART CONTRACTS ARE PROVIDED &ldquo;
          <strong>AS IS</strong>&rdquo; AND &ldquo;<strong>AS AVAILABLE</strong>&rdquo; WITHOUT
          WARRANTIES OF ANY KIND. ANY ILLUSTRATIVE POOL SIZES OR EARNINGS EXAMPLES ARE NOT
          GUARANTEES OF INCOME. TO THE MAXIMUM EXTENT PERMITTED BY LAW, UNSTOPPABLE CODE LLC SHALL
          NOT BE LIABLE FOR INDIRECT, INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS OF
          DIGITAL ASSETS, AND OUR TOTAL AGGREGATE LIABILITY SHALL NOT EXCEED THE GREATER OF{" "}
          <strong>$100 USD</strong> OR THE PROTOCOL FEES YOU PAID TO UNSTOPPABLE CODE LLC IN THE
          PRECEDING 12 MONTHS.
        </p>
        <p style={paragraphStyle}>
          You agree to indemnify Unstoppable Code LLC against claims arising from your submissions,
          violation of these Terms, or tax obligations. These Terms are governed by the laws of the{" "}
          <strong>State of Wyoming</strong>, without regard to conflict-of-law rules, with exclusive
          venue in the state or federal courts located in Wyoming. We may update these Terms by
          posting a revised &ldquo;Last updated&rdquo; date above.
        </p>

        <h2 style={sectionHeadingStyle}>9. Contact</h2>
        <p style={paragraphStyle}>
          <strong>Unstoppable Code LLC</strong> (Wyoming Limited Liability Company)
          <br />
          Email: <a href="mailto:hello@unstoppablecode.com">hello@unstoppablecode.com</a>
          <br />
          Studio:{" "}
          <a href="https://unstoppablecode.com" target="_blank" rel="noopener noreferrer">
            https://unstoppablecode.com
          </a>
        </p>
      </div>
    </HnPageShell>
  );
}
