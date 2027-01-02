"use client";

import Image from "next/image";

interface BroadcastPreviewProps {
  title: string;
  body: string;
}

/** The message as people will see it. */
export function BroadcastPreview({ title, body }: BroadcastPreviewProps) {
  return (
    <div className="flex items-start gap-3 rounded-(--radius-panel) border border-(--border) bg-(--surface-elevated) p-4">
      <Image
        src="/icons/icon-192.png"
        alt=""
        width={36}
        height={36}
        className="w-9 h-9 rounded-(--radius-control) shrink-0"
      />
      <div className="min-w-0">
        <p className="type-caption">CubeDev · now</p>
        <p className="type-label wrap-break-word">{title.trim() || "Title"}</p>
        <p className="type-body text-(--text-secondary) wrap-break-word whitespace-pre-line">
          {body.trim() || "Your message"}
        </p>
      </div>
    </div>
  );
}
