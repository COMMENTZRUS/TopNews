import { TopNewsMenuShell } from "../components/TopNewsMenuShell";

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
    <div style={{ position: "relative", width: "100%", minHeight: "100vh" }}>
      <TopNewsMenuShell
        variant="main"
        logo={
          <>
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
          </>
        }
      />
    </div>
  );
};

export default TopNewsNetwork;
