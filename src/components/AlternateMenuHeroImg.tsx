type Props = {
  src: string;
  alt: string;
};

/**
 * Shows the top slice of the 1920×1080 exports from `Desktop/commentmemes`
 * so mascot + title artwork appears without duplicating the painted link rows.
 */
export function AlternateMenuHeroImg({ src, alt }: Props) {
  return (
    <header
      style={{
        width: "min(96vw, 920px)",
        marginBottom: "clamp(16px, 4vw, 32px)",
        marginLeft: "auto",
        marginRight: "auto",
      }}
    >
      <div
        style={{
          width: "100%",
          maxHeight: "clamp(240px, 34vw, 420px)",
          overflow: "hidden",
        }}
      >
        <img
          src={src}
          alt={alt}
          style={{ width: "100%", height: "auto", display: "block" }}
        />
      </div>
    </header>
  );
}
