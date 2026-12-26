"use client";

// Videos panel (2026-12). Separate from Photos on purpose: videos never go through the photo
// resize step (lib/image-resize.ts can't decode a video). Two ways to add one:
// - Upload an MP4 / MOV (iPhone) / WebM, up to 200 MB: checked in the browser first (type, size,
//   then its width/height from the file's metadata), uploaded straight to Vercel Blob
//   (properties/<id>/videos/; multipart above 5 MB) with a progress bar, then saved as a row by
//   addPropertyVideo, which re-checks the stored size and type.
// - Paste a YouTube / Instagram / TikTok link (addPropertyVideoLink): no storage or data cost.
// Order, captions, posters and removals are form state saved with the property, like photos: a
// removed upload's Blob file is deleted only when the property is saved.
import { useRef, useState } from "react";
import {
  type Control,
  type UseFormGetFieldState,
  type UseFormGetValues,
  type UseFormResetField,
  type UseFormRegister,
  type UseFormSetValue,
  useFieldArray,
} from "react-hook-form";
import { addPropertyVideo, addPropertyVideoLink } from "@/lib/actions/property-videos";
import type { AdminVideoInfo } from "@/lib/db/queries/admin-properties";
import {
  MAX_VIDEOS,
  MAX_VIDEO_MB,
  MULTIPART_FROM_BYTES,
  VIDEO_ACCEPT,
  VIDEO_KIND_LABEL,
  VIDEO_TITLE_MAX,
  formatMb,
  videoContentType,
  videoFileProblem,
  videoPathname,
} from "@/lib/property-videos";
import { uploadPhotoFile } from "@/lib/storage/client";
import { UploadMessage, uploadErrorMessage } from "@/lib/upload-errors";
import type { PropertyData, PropertyFormValues } from "@/lib/validation/property";
import { VideoSources } from "@/components/site/video-sources";
import { AdminIcon } from "../icons";
import ui from "../ui.module.css";
import styles from "./editor.module.css";
import vs from "./videos-field.module.css";

type Upload = {
  key: string;
  name: string;
  size: number;
  progress: number;
  status: "checking" | "uploading" | "saving" | "done" | "error";
  error?: string;
  note?: string;
};

type Props = {
  /** null on /new: the property must be saved once before videos can be added. */
  propertyId: string | null;
  /** Blob folder prefix ("" or "e2e/"), from lib/storage blobPathPrefix(). */
  uploadPrefix: string;
  initialInfo: Record<string, AdminVideoInfo>;
  /** The property's photos in order, for the poster picker. */
  photoOptions: { url: string; label: string }[];
  control: Control<PropertyFormValues, unknown, PropertyData>;
  register: UseFormRegister<PropertyFormValues>;
  setValue: UseFormSetValue<PropertyFormValues>;
  getValues: UseFormGetValues<PropertyFormValues>;
  getFieldState: UseFormGetFieldState<PropertyFormValues>;
  resetField: UseFormResetField<PropertyFormValues>;
  /** Id prefix of this editor instance. */
  scope: string;
};

const STATUS_TEXT: Record<Upload["status"], string> = {
  checking: "Checking…",
  uploading: "Uploading…",
  saving: "Saving…",
  done: "Uploaded",
  error: "Not uploaded",
};

const CANT_PREVIEW =
  "This browser can't preview the video, so it may not play for every visitor. On iPhone, set Settings → Camera → Formats → Most Compatible, or add it as a YouTube link.";

/** Width and height from the file's metadata, or null if this browser can't read it. */
function probeVideo(file: File): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    let settled = false;
    const done = (r: { width: number; height: number } | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = window.setTimeout(() => done(null), 8000);
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () =>
      done(video.videoWidth && video.videoHeight ? { width: video.videoWidth, height: video.videoHeight } : null);
    video.onerror = () => done(null);
    video.src = url;
  });
}

export function VideosField({
  propertyId,
  uploadPrefix,
  initialInfo,
  photoOptions,
  control,
  register,
  setValue,
  getValues,
  getFieldState,
  resetField,
  scope,
}: Props) {
  const videos = useFieldArray({ control, name: "videos", keyName: "key" });
  const [info, setInfo] = useState<Record<string, AdminVideoInfo>>(initialInfo);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [link, setLink] = useState("");
  const [linkMsg, setLinkMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const busy = uploads.some((u) => u.status !== "done" && u.status !== "error");
  const full = videos.fields.length >= MAX_VIDEOS;

  const patch = (key: string, change: Partial<Upload>) =>
    setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...change } : u)));

  /** A saved row joins the list; it isn't an unsaved change on its own (like photos). */
  const addSaved = (saved: AdminVideoInfo & { title: string }) => {
    setInfo((m) => ({ ...m, [saved.id]: saved }));
    const edited = getFieldState("videos").isDirty;
    videos.append({ id: saved.id, title: saved.title, posterUrl: "" }, { shouldFocus: false });
    if (!edited) resetField("videos", { defaultValue: getValues("videos") ?? [] });
  };

  async function uploadOne(file: File, key: string, id: string) {
    try {
      const problem = videoFileProblem(file);
      if (problem) throw new UploadMessage(problem);
      const contentType = videoContentType(file);
      if (!contentType) throw new UploadMessage("Choose an MP4, MOV (iPhone) or WebM video.");
      const size = await probeVideo(file);
      patch(key, { status: "uploading", progress: 0, note: size ? undefined : CANT_PREVIEW });
      const blob = await uploadPhotoFile(videoPathname(uploadPrefix, id, file.name, contentType), file, {
        contentType,
        multipart: file.size > MULTIPART_FROM_BYTES,
        onProgress: (p) => patch(key, { progress: Math.min(99, Math.round(p)) }),
      });
      patch(key, { status: "saving", progress: 99 });
      const saved = await addPropertyVideo({
        propertyId: id,
        url: blob.url,
        pathname: blob.pathname,
        title: "",
        width: size?.width ?? null,
        height: size?.height ?? null,
      });
      if (!saved.ok) throw new UploadMessage(saved.error); // worded for the admin
      addSaved(saved.data);
      patch(key, { status: "done", progress: 100 });
    } catch (e) {
      patch(key, { status: "error", error: uploadErrorMessage(e) });
    }
  }

  async function addFiles(files: FileList | File[]) {
    if (!propertyId) return;
    const list = Array.from(files);
    if (!list.length) return;
    const room = MAX_VIDEOS - (getValues("videos") ?? []).length;
    const batch = list.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, file: f, skip: i >= room }));
    setUploads(
      batch.map(({ key, file, skip }) => ({
        key,
        name: file.name,
        size: file.size,
        progress: 0,
        status: skip ? "error" : "checking",
        error: skip ? `A property can have up to ${MAX_VIDEOS} videos.` : undefined,
      })),
    );
    // One at a time: big files on mobile data are steadier one after another.
    for (const b of batch) {
      if (!b.skip) await uploadOne(b.file, b.key, propertyId);
    }
  }

  async function addLink() {
    if (!propertyId || linkBusy) return;
    setLinkBusy(true);
    setLinkMsg(null);
    try {
      const saved = await addPropertyVideoLink({ propertyId, link, title: "" });
      if (!saved.ok) {
        setLinkMsg({ text: saved.error, error: true });
        return;
      }
      addSaved(saved.data);
      setLink("");
      setLinkMsg({ text: `${VIDEO_KIND_LABEL[saved.data.kind]} video added.` });
    } catch {
      setLinkMsg({ text: "The link couldn't be saved. Please try again.", error: true });
    } finally {
      setLinkBusy(false);
    }
  }

  const removeVideo = (index: number) => {
    const id = getValues(`videos.${index}.id`);
    videos.remove(index);
    if (!id) return;
    setValue("removedVideoIds", [...(getValues("removedVideoIds") ?? []), id], { shouldDirty: true });
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= videos.fields.length || from === to) return;
    videos.move(from, to);
  };

  if (!propertyId) {
    return (
      <div className={styles.comingNext} data-testid="videos-save-first">
        <b>Save the draft first to add videos.</b> Videos are stored with the property, so it needs
        to exist before they can be uploaded.
      </div>
    );
  }

  return (
    <>
      <div className={vs.add}>
        <div className={vs.addBox}>
          <button
            type="button"
            className={`${ui.btn} ${ui.ghost}`}
            disabled={full || busy}
            onClick={() => input.current?.click()}
            aria-describedby={`${scope}video-hint`}
          >
            <AdminIcon name="plus" /> Upload a video
          </button>
          <p id={`${scope}video-hint`} className={styles.dropHint}>
            MP4, MOV (iPhone) or WebM · up to {MAX_VIDEO_MB} MB each · {MAX_VIDEOS} videos at most.
            Under 50 MB loads best on mobile data.
          </p>
          <input
            ref={input}
            type="file"
            accept={VIDEO_ACCEPT}
            multiple
            hidden
            data-testid="video-file-input"
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = ""; // choosing the same file again still triggers a change
            }}
          />
        </div>
        <div className={vs.addBox}>
          <label htmlFor={`${scope}video-link`} className={vs.linkLabel}>
            Or add a YouTube, Instagram or TikTok link
          </label>
          <div className={vs.linkRow}>
            <input
              id={`${scope}video-link`}
              type="url"
              inputMode="url"
              placeholder="https://youtu.be/…"
              value={link}
              disabled={full}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault(); // don't submit the property form
                  void addLink();
                }
              }}
            />
            <button
              type="button"
              className={`${ui.btn} ${ui.ghost}`}
              disabled={full || linkBusy || !link.trim()}
              onClick={() => void addLink()}
            >
              {linkBusy ? "Adding…" : "Add link"}
            </button>
          </div>
          {linkMsg ? (
            <p className={linkMsg.error ? styles.err : styles.dropHint} role={linkMsg.error ? "alert" : "status"}>
              {linkMsg.text}
            </p>
          ) : null}
        </div>
      </div>
      {full ? <p className={styles.dropHint}>{MAX_VIDEOS} videos added — remove one to add another.</p> : null}

      {uploads.length ? (
        <ul className={styles.uploads} aria-label="Video uploads" aria-live="polite" aria-busy={busy}>
          {uploads.map((u) => (
            <li key={u.key} data-status={u.status}>
              <span className={styles.uploadName}>
                {u.name} <span className={vs.size}>({formatMb(u.size)})</span>
              </span>
              {u.status === "error" ? (
                <span className={styles.err}>{u.error}</span>
              ) : (
                <>
                  <progress max={100} value={u.progress} aria-label={`Upload progress for ${u.name}`} />
                  <span className={styles.uploadStatus}>
                    {STATUS_TEXT[u.status]}
                    {u.status === "uploading"
                      ? ` ${formatMb((u.size * u.progress) / 100)} of ${formatMb(u.size)} · ${u.progress}%`
                      : ""}
                  </span>
                  {u.note ? <span className={vs.note}>{u.note}</span> : null}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {videos.fields.length ? (
        <ul className={vs.list} aria-label="Videos">
          {videos.fields.map((field, i) => {
            const meta = info[field.id];
            const captionId = `${scope}video-title-${i}`;
            const posterId = `${scope}video-poster-${i}`;
            return (
              <li key={field.key} className={vs.item} data-video-id={field.id}>
                <div className={vs.preview}>
                  {meta?.kind === "UPLOAD" ? (
                    <video controls muted playsInline preload="metadata">
                      <VideoSources src={meta.url} contentType={meta.contentType} />
                    </video>
                  ) : meta ? (
                    <a href={meta.url} target="_blank" rel="noopener noreferrer" className={vs.linkPreview}>
                      {VIDEO_KIND_LABEL[meta.kind]} ↗
                    </a>
                  ) : null}
                </div>
                <div className={vs.fields}>
                  <div className={vs.meta}>
                    <b>
                      {i + 1}. {meta ? VIDEO_KIND_LABEL[meta.kind] : "Video"}
                    </b>
                    {meta?.sizeBytes ? <span>{formatMb(meta.sizeBytes)}</span> : null}
                    {meta?.width && meta.height ? (
                      <span>{meta.height > meta.width ? "Upright" : "Landscape"}</span>
                    ) : null}
                  </div>
                  <label htmlFor={captionId}>Caption (optional)</label>
                  <input
                    id={captionId}
                    placeholder="e.g. Walk-through of the living room"
                    maxLength={VIDEO_TITLE_MAX}
                    {...register(`videos.${i}.title`)}
                  />
                  {meta?.kind === "UPLOAD" ? (
                    <>
                      <label htmlFor={posterId}>Poster shown before it plays</label>
                      <select id={posterId} {...register(`videos.${i}.posterUrl`)}>
                        <option value="">First frame of the video</option>
                        {photoOptions.map((p) => (
                          <option key={p.url} value={p.url}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </>
                  ) : null}
                </div>
                <div className={styles.ops}>
                  <button
                    type="button"
                    aria-label={`Move video ${i + 1} up`}
                    disabled={i === 0}
                    onClick={() => move(i, i - 1)}
                  >
                    <AdminIcon name="up" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move video ${i + 1} down`}
                    disabled={i === videos.fields.length - 1}
                    onClick={() => move(i, i + 1)}
                  >
                    <AdminIcon name="down" />
                  </button>
                  <button type="button" aria-label={`Remove video ${i + 1}`} onClick={() => removeVideo(i)}>
                    <AdminIcon name="x" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}
