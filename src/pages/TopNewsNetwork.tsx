const TopNewsNetwork = () => {
  const arrowIconStyle = {
    width: "92px",
    height: "92px",
    borderRadius: "14px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    background: "linear-gradient(180deg, #68b0ff 0%, #4d95f2 100%)",
    boxShadow: "inset 0 3px 10px rgba(255,255,255,0.35), 0 2px 6px rgba(0,0,0,0.18)",
    border: "1px solid rgba(56, 128, 219, 0.85)",
    color: "#fff",
    fontSize: "56px",
    lineHeight: 1,
    fontWeight: 900,
    fontFamily: "Arial, Helvetica, sans-serif",
  };

  return (
    <div
      style={{
        display: "table",
        position: "absolute",
        top: 0,
        left: 0,
        height: "100%",
        width: "100%",
      }}
    >
      <div
        style={{
          display: "table-cell",
          verticalAlign: "middle",
        }}
      >
        <div
          style={{
            fontSize: "36px",
            marginLeft: "auto",
            marginRight: "auto",
            fontFamily: "auto",
          }}
        >
          <div
            aria-label="Top News logo"
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              margin: "0 auto 8px",
              width: "30vw",
              minWidth: "350px",
              maxWidth: "1000px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "14px",
                lineHeight: 1,
              }}
            >
              <span aria-label="Up arrow icon" style={arrowIconStyle}>
                ↑
              </span>
              <span style={{ fontSize: "120px", fontFamily: "serif", color: "#000" }}>
                Top
              </span>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "14px",
                lineHeight: 1,
              }}
            >
              <span aria-label="Up arrow icon" style={arrowIconStyle}>
                ↑
              </span>
              <span style={{ fontSize: "120px", fontFamily: "serif", color: "#000" }}>
                News
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "row",
              justifyContent: "center",
            }}
          >
            <div style={{ color: "#053eff", margin: "5px", marginLeft: "0px" }}>
              <a style={{ color: "#053eff", margin: "5px" }} href="/crypto">
                <u>Crypto</u>
              </a>
            </div>
            <div style={{ margin: "5px", marginLeft: "0px" }}>
              <a style={{ color: "purple", margin: "5px" }} href="/ai">
                <u>AI</u>
              </a>
            </div>
            <div style={{ margin: "5px", marginLeft: "0px" }}>
              <a style={{ color: "green", margin: "5px" }} href="/memecoins">
                <u>Memecoins</u>
              </a>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "row",
              justifyContent: "center",
            }}
          >
            <div style={{ margin: "5px", marginLeft: "0px" }}>
              <a style={{ color: "red", margin: "5px" }} href="/depin">
                <u>DePIN</u>
              </a>
            </div>
            <div style={{ margin: "5px", marginLeft: "0px" }}>
              <a style={{ color: "#d1d10a", margin: "5px" }} href="/nft">
                <u>NFT</u>
              </a>
            </div>
            <div style={{ margin: "5px", marginLeft: "0px" }}>
              <a style={{ color: "orange", margin: "5px" }} href="/desci">
                <u>DeSci</u>
              </a>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "row",
              justifyContent: "center",
            }}
          >
            <div style={{ margin: "5px", marginLeft: "0px" }}>
              <a style={{ color: "black", margin: "5px" }} href="/film">
                <u>Film</u>
              </a>
            </div>
            <div
              style={{
                margin: "5px",
                marginLeft: "0px",
                justifyContent: "center",
                display: "flex",
                color: "brown",
              }}
            >
              <a style={{ color: "brown" }} href="/gaming">
                <u>Gaming</u>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TopNewsNetwork;
