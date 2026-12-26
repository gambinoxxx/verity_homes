// Property videos (2026-12), under the gallery on the public property page. Uploaded clips play
// in a native <video> (controls, playsinline, preload="metadata", never autoplay; poster = one of
// the listing's photos if chosen). YouTube / Instagram / TikTok links use the site's own player
// in an <iframe> (hosts allowed in next.config.ts frame-src). Upright clips (phone videos, reels,
// TikToks, Shorts) get a narrow tall player so they aren't letterboxed. Hidden with no videos.
import type { PropertyVideoView } from "@/lib/db/queries/properties";
import { VIDEO_KIND_LABEL } from "@/lib/property-videos";
import { VideoSources } from "../video-sources";
import styles from "./videos.module.css";

function aspect(v: PropertyVideoView): string {
  if (v.width && v.height) return `${v.width} / ${v.height}`;
  return v.vertical ? "9 / 16" : "16 / 9";
}

function Player({ video: v, index }: { video: PropertyVideoView; index: number }) {
  const label = v.title || `Video ${index + 1}`;
  if (v.kind === "UPLOAD")
    return (
      <video
        className={styles.player}
        style={{ aspectRatio: aspect(v) }}
        controls
        playsInline
        preload="metadata"
        poster={v.poster ?? undefined}
        aria-label={label}
        data-testid="property-video"
      >
        <VideoSources src={v.url} contentType={v.contentType} />
        <a href={v.url}>Download the video</a>
      </video>
    );
  return (
    <iframe
      className={styles.player}
      style={{ aspectRatio: aspect(v) }}
      src={v.embed ?? undefined}
      title={`${label} (${VIDEO_KIND_LABEL[v.kind]})`}
      loading="lazy"
      allow="encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      data-testid="property-video-embed"
    />
  );
}

export function PropertyVideos({ videos }: { videos: PropertyVideoView[] }) {
  if (!videos.length) return null;
  return (
    <section className={styles.videos} aria-labelledby="videos-h" id="videos">
      <h2 id="videos-h">{videos.length === 1 ? "Video" : "Videos"}</h2>
      <ul className={styles.list}>
        {videos.map((v, i) => (
          <li key={v.id} className={v.vertical ? styles.vertical : styles.wide}>
            <figure>
              <Player video={v} index={i} />
              {v.title || v.kind !== "UPLOAD" ? (
                <figcaption>
                  {v.title}
                  {v.kind !== "UPLOAD" ? (
                    <a href={v.url} target="_blank" rel="noopener noreferrer">
                      Watch on {VIDEO_KIND_LABEL[v.kind]}
                    </a>
                  ) : null}
                </figcaption>
              ) : null}
            </figure>
          </li>
        ))}
      </ul>
    </section>
  );
}
