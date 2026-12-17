"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { usePrivateFile } from "./usePrivateFile";
import { openPrivateFile } from "@/lib/providerApplication-client";

/**
 * An applicant's documents, looked at in place: no download, no new tab.
 *
 * Staff check an ID, a degree and a licence for every application; opening
 * each in a tab of its own — which a phone turns into a download — is slow,
 * and leaves copies of somebody's passport in Downloads. Here the file is
 * fetched through the Storage rules (owner or staff, usePrivateFile), held
 * only in this page's memory, and let go when the viewer closes.
 *
 * Pictures are shown as they are (tap to see them full size). PDFs use the
 * browser's own viewer on a computer, which has zoom and search; phones and
 * tablets mostly have none in a page — Android has none at all — so there
 * the pages are drawn here with pdf.js, loaded only when it is needed.
 *
 * ← → move between documents, Esc closes. `aside` is drawn under the file,
 * for staff to say what they made of it without closing the viewer.
 */

export type ViewerFile = { id: string; path: string; title: string; subtitle?: string };

/** A long PDF is shown to this page; the rest is a tap away in its own tab. */
const MAX_PAGES = 40;

const useHasDocument = () =>
  useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

/** The browser's own PDF viewer, where there is one worth using: a computer with a mouse. */
function nativePdfViewer(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.pdfViewerEnabled === true && window.matchMedia("(pointer: fine)").matches;
}

function PdfPages({ src, title }: { src: string; title: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ src: string; status: "ready" | "failed"; pages: number; shown: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => Promise<void>) | null = null;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      if (!pdfjs.GlobalWorkerOptions.workerSrc) {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      }
      const data = await (await fetch(src)).arrayBuffer();
      // pdf.js 5 never evaluates code from a PDF (fonts included), and runs
      // none of its scripts: a PDF is somebody else's file.
      const doc = await pdfjs.getDocument({ data }).promise;
      destroy = () => doc.destroy();
      const box = host.current;
      if (cancelled || !box) return;
      box.replaceChildren();
      const width = Math.min(box.clientWidth, 900);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const shown = Math.min(doc.numPages, MAX_PAGES);
      for (let n = 1; n <= shown; n++) {
        const page = await doc.getPage(n);
        if (cancelled) return;
        const fit = width / page.getViewport({ scale: 1 }).width;
        const viewport = page.getViewport({ scale: fit * ratio });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
        canvas.className = "mx-auto mb-4 block max-w-full rounded-md bg-white shadow-lg";
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `${title}, page ${n} of ${doc.numPages}`);
        box.appendChild(canvas);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("No canvas");
        await page.render({ canvasContext: context, canvas, viewport }).promise;
      }
      if (!cancelled) setState({ src, status: "ready", pages: doc.numPages, shown });
    })().catch(() => {
      if (!cancelled) setState({ src, status: "failed", pages: 0, shown: 0 });
    });
    return () => {
      cancelled = true;
      void destroy?.().catch(() => {});
    };
  }, [src, title]);

  const current = state?.src === src ? state : null;
  return (
    <div className="mx-auto w-full max-w-[900px] px-3 py-4">
      {!current ? <p className="py-16 text-center text-[14px] text-white/70">Drawing the pages…</p> : null}
      {current?.status === "failed" ? (
        <p className="py-16 text-center text-[14px] text-white/80">This PDF could not be shown here. Use “Open” at the top.</p>
      ) : null}
      <div ref={host} />
      {current && current.pages > current.shown ? (
        <p className="pb-6 text-center text-[13px] text-white/70">
          The first {current.shown} of {current.pages} pages. Use “Open” at the top for the rest.
        </p>
      ) : null}
    </div>
  );
}

function Body({ file, enabled }: { file: ViewerFile; enabled: boolean }) {
  const loaded = usePrivateFile(file.path, enabled);
  const [zoomed, setZoomed] = useState(false);

  if (loaded.status === "idle" || loaded.status === "loading") {
    return <p className="m-auto text-[14px] text-white/70">Opening {file.title.toLowerCase()}…</p>;
  }
  if (loaded.status === "failed") {
    return (
      <p className="m-auto max-w-[360px] px-6 text-center text-[14px] text-white/80">
        This file could not be opened. Check your connection, then close this and try again.
      </p>
    );
  }
  if (loaded.type === "application/pdf") {
    return nativePdfViewer() ? (
      <iframe src={loaded.src} title={file.title} className="h-full w-full flex-1 bg-white" />
    ) : (
      <div className="flex-1 overflow-y-auto">
        <PdfPages src={loaded.src} title={file.title} />
      </div>
    );
  }
  return (
    <div className={`flex-1 ${zoomed ? "overflow-auto" : "flex items-center justify-center overflow-hidden p-3"}`}>
      <button
        type="button"
        onClick={() => setZoomed((z) => !z)}
        aria-label={zoomed ? "Fit to the screen" : "Show full size"}
        className={zoomed ? "block cursor-zoom-out" : "flex h-full w-full cursor-zoom-in items-center justify-center"}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a private blob, which next/image cannot fetch */}
        <img
          src={loaded.src}
          alt={file.title}
          className={zoomed ? "max-w-none" : "max-h-full max-w-full rounded-md object-contain shadow-lg"}
        />
      </button>
    </div>
  );
}

export default function FileViewer({
  files,
  index,
  onIndex,
  aside,
  enabled = true,
}: {
  files: ViewerFile[];
  /** Which file is open; null when the viewer is closed. */
  index: number | null;
  onIndex: (index: number | null) => void;
  aside?: (file: ViewerFile) => React.ReactNode;
  /** False holds off fetching — for staff, until their sign-in can open files. */
  enabled?: boolean;
}) {
  const hasDocument = useHasDocument();
  const dialog = useRef<HTMLDivElement>(null);
  const [opening, setOpening] = useState(false);
  const open = index !== null && index >= 0 && index < files.length;
  const file = open ? files[index] : null;

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => dialog.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = overflow;
      if (before && document.contains(before)) before.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onIndex(null);
      else if (event.key === "ArrowRight" && index! < files.length - 1) onIndex(index! + 1);
      else if (event.key === "ArrowLeft" && index! > 0) onIndex(index! - 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, index, files.length, onIndex]);

  if (!hasDocument || !file) return null;

  async function openSeparately() {
    if (!file) return;
    setOpening(true);
    try {
      await openPrivateFile(file.path);
    } catch {
      // The viewer already says when a file cannot be fetched.
    } finally {
      setOpening(false);
    }
  }

  const navButton =
    "flex h-11 items-center gap-1.5 rounded-full px-4 text-[13.5px] font-medium text-white hover:bg-white/10 disabled:opacity-35 disabled:hover:bg-transparent";

  return createPortal(
    <div
      ref={dialog}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={file.title}
      className="fixed inset-0 z-[70] flex flex-col bg-[#1f1715]/95 text-white outline-none backdrop-blur-sm"
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-white/10 px-4 py-3 md:px-6">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{file.title}</p>
          <p className="truncate text-[12px] text-white/60">
            {files.length > 1 ? `${index! + 1} of ${files.length}` : ""}
            {files.length > 1 && file.subtitle ? " · " : ""}
            {file.subtitle ?? ""}
          </p>
        </div>
        <button type="button" onClick={() => void openSeparately()} disabled={opening} className={navButton}>
          {opening ? "Opening…" : <><span className="sm:hidden">Open</span><span className="hidden sm:inline">Open in new tab</span></>}
        </button>
        <button
          type="button"
          onClick={() => onIndex(null)}
          aria-label="Close"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <Body key={file.path} file={file} enabled={enabled} />
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-3 border-t border-white/10 px-3 py-3 md:px-6">
        <button type="button" onClick={() => onIndex(index! - 1)} disabled={index === 0} className={navButton}>
          <span aria-hidden>←</span> Previous
        </button>
        <div className="order-last w-full sm:order-none sm:w-auto sm:flex-1">{aside ? aside(file) : null}</div>
        <button type="button" onClick={() => onIndex(index! + 1)} disabled={index === files.length - 1} className={`${navButton} ml-auto sm:ml-0`}>
          Next <span aria-hidden>→</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
