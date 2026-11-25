import { TopNewsMenuShell } from "../components/TopNewsMenuShell";

const TopNewsNetwork = () => {
  const arrowIconStyle = {
    width: "clamp(54px, 13vw, 92px)",
    height: "clamp(54px, 13vw, 92px)",
    borderRadius: "clamp(9px, 2vw, 14px)",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    background: "linear-gradient(180deg, #68b0ff 0%, #4d95f2 100%)",
    boxShadow: "inset 0 3px 10px rgba(255,255,255,0.35), 0 2px 6px rgba(0,0,0,0.18)",
    border: "1px solid rgba(56, 128, 219, 0.85)",
    color: "#fff",
    fontSize: "clamp(32px, 8vw, 56px)",
    lineHeight: 1,
    fontWeight: 900,
    fontFamily: "Arial, Helvetica, sans-serif",
    flexShrink: 0,
  };

  const wordStyle = {
    fontSize: "clamp(68px, 17vw, 120px)",
    fontFamily: "serif",
    color: "#000",
  };

  return (
    <TopNewsMenuShell
      variant="main"
      logo={
        <>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "clamp(8px, 2vw, 14px)",
              lineHeight: 1,
            }}
          >
            <span aria-label="Up arrow icon" style={arrowIconStyle}>
              ↑
            </span>
            <span style={wordStyle}>Top</span>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "clamp(8px, 2vw, 14px)",
              lineHeight: 1,
            }}
          >
            <span aria-label="Up arrow icon" style={arrowIconStyle}>
              ↑
            </span>
            <span style={wordStyle}>News</span>
          </div>
        </>
      }
    />
  );
};

export default TopNewsNetwork;
