import { useEffect, useRef } from "react";

/** New path (same bytes as legacy `Ttn.jpg`) to bypass browsers/CDNs stuck on old decoded pixels. */
const MENU_LOGO_SRC = "/toptop-menu.jpg?v=1";

const TopNewsNetwork = () => {
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    // #region agent log
    void fetch("http://127.0.0.1:7807/ingest/73eaf3e4-6b68-47ee-b004-3430e4f26c58", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Debug-Session-Id": "d91299",
      },
      body: JSON.stringify({
        sessionId: "d91299",
        hypothesisId: "H1",
        location: "TopNewsNetwork.tsx:mount",
        message: "menu_logo_mount",
        data: { MENU_LOGO_SRC, href: window.location.href },
        timestamp: Date.now(),
      }),
    }).catch(() => {});
    // #endregion
  }, []);

  useEffect(() => {
    const el = imgRef.current;
    if (!el) return;
    const onLoad = () => {
      // #region agent log
      void fetch("http://127.0.0.1:7807/ingest/73eaf3e4-6b68-47ee-b004-3430e4f26c58", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Debug-Session-Id": "d91299",
        },
        body: JSON.stringify({
          sessionId: "d91299",
          hypothesisId: "H2",
          location: "TopNewsNetwork.tsx:img_load",
          message: "menu_logo_loaded",
          data: {
            currentSrc: el.currentSrc,
            naturalWidth: el.naturalWidth,
            naturalHeight: el.naturalHeight,
          },
          timestamp: Date.now(),
        }),
      }).catch(() => {});
      // #endregion
    };
    el.addEventListener("load", onLoad);
    if (el.complete) onLoad();
    return () => el.removeEventListener("load", onLoad);
  }, []);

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
          <img
            ref={imgRef}
            src={MENU_LOGO_SRC}
            alt="TopTop"
            style={{
              border: "1px white solid",
              display: "block",
              width: "30vw",
              minWidth: "350px",
              maxWidth: "1000px",
              height: "auto",
              margin: "auto",
            }}
          />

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
