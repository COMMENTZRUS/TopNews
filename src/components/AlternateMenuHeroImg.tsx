type Props = {
  src: string;
  alt: string;
};

/**
 * Hero from bundled PNGs (Vite `import` → `/assets/...` in prod).
 * `object-fit: cover` + top anchor fills width and shows the real Canva header
 * without shrinking it to a tiny strip.
 */
export function AlternateMenuHeroImg({ src, alt }: Props) {
  return (
    <header
      style={{
        width: "min(96vw, 960px)",
        marginBottom: "clamp(12px, 3vw, 28px)",
        marginLeft: "auto",
        marginRight: "auto",
      }}
    >
      <div
        style={{
          width: "100%",
          height: "clamp(300px, 44vw, 520px)",
          overflow: "hidden",
          borderRadius: "4px",
        }}
      >
        <img
          src={src}
          alt={alt}
          width={1920}
          height={1080}
          loading="eager"
          decoding="async"
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "top center",
            display: "block",
          }}
        />
      </div>
    </header>
  );
}
