// <source> children for a <video> (2026-12). iPhone clips are QuickTime (.mov) holding H.264:
// Safari plays them as video/quicktime, while Chrome/Firefox/Android only pick a source whose
// type they report as playable — so a .mov also gets a "video/mp4" source for the same file,
// which those browsers then play (the H.264/AAC inside is the same as an MP4's).
// HEVC ("High Efficiency") iPhone clips still need a browser with HEVC support.

/** Guess the type from the address when the stored content type isn't known. */
function typeFromUrl(src: string): string | undefined {
  const path = src.split(/[?#]/, 1)[0]?.toLowerCase() ?? "";
  if (path.endsWith(".mov")) return "video/quicktime";
  if (path.endsWith(".webm")) return "video/webm";
  if (path.endsWith(".mp4") || path.endsWith(".m4v")) return "video/mp4";
  return undefined;
}

export function VideoSources({ src, contentType }: { src: string; contentType?: string | null }) {
  const type = contentType ?? typeFromUrl(src);
  if (type === "video/quicktime")
    return (
      <>
        <source src={src} type="video/quicktime" />
        <source src={src} type="video/mp4" />
      </>
    );
  return <source src={src} type={type} />;
}
