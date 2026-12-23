"use client";

import {
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import type { CodexImageInput } from "../../../transport/index.js";
import type { CodexUiLabels } from "../../presentation.js";

export type PendingImage = CodexImageInput & {
  id: string;
  name: string;
};

const ACCEPTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const DEFAULT_MAX_IMAGES = 4;
export const DEFAULT_MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function useImageAttachments({
  enabled,
  labels,
  maxImageBytes,
  maxImages,
}: {
  enabled: boolean;
  labels: CodexUiLabels;
  maxImages: number;
  maxImageBytes: number;
}) {
  const [images, setImages] = useState<PendingImage[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const generationRef = useRef(0);
  const imagesRef = useRef<PendingImage[]>(images);
  imagesRef.current = images;
  const imageInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!enabled) {
      dragDepthRef.current = 0;
      setIsDragging(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const resetDrag = () => {
      dragDepthRef.current = 0;
      setIsDragging(false);
    };
    window.addEventListener("dragend", resetDrag);
    return () => {
      window.removeEventListener("dragend", resetDrag);
    };
  }, []);

  useEffect(() => {
    return () => {
      generationRef.current += 1;
    };
  }, []);

  const addImageFiles = async (files: File[]) => {
    if (!enabled || files.length === 0) return;
    const generation = generationRef.current;
    setImageError(null);
    const availableSlots = Math.max(0, maxImages - imagesRef.current.length);
    if (files.length > availableSlots) {
      setImageError(labels.imageLimitReached(maxImages));
    }
    const pending: PendingImage[] = [];
    for (const [index, file] of files.slice(0, availableSlots).entries()) {
      if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
        setImageError(labels.imageTypeUnsupported(file.name));
        continue;
      }
      if (file.size > maxImageBytes) {
        setImageError(
          labels.imageTooLarge(
            file.name,
            Math.ceil(maxImageBytes / 1024 / 1024),
          ),
        );
        continue;
      }
      try {
        const url = await readFileAsDataUrl(file);
        if (generationRef.current !== generation) return;
        pending.push({
          id: `${Date.now()}-${index}-${file.name}`,
          name: file.name,
          url,
          detail: "auto",
        });
      } catch {
        if (generationRef.current !== generation) return;
        setImageError(labels.imageReadFailed(file.name));
      }
    }
    if (generationRef.current !== generation) return;
    if (pending.length > 0) {
      setImages((current) => [...current, ...pending].slice(0, maxImages));
    }
  };

  const onImageChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    void addImageFiles(files);
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!enabled) return;
    let files = Array.from(event.clipboardData?.files ?? []).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (files.length === 0 && event.clipboardData?.items) {
      files = Array.from(event.clipboardData.items)
        .filter((item) => item.kind === "file")
        .map((item) => item.getAsFile())
        .filter((file): file is File =>
          Boolean(file?.type.startsWith("image/")),
        );
    }
    if (files.length === 0) return;
    event.preventDefault();
    void addImageFiles(files);
  };

  const onDragEnter = (event: DragEvent<HTMLElement>) => {
    if (!enabled || !hasFileDragPayload(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (!enabled || !hasFileDragPayload(event)) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "copy";
    }
  };

  const onDragLeave = () => {
    if (!enabled) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const onDrop = (event: DragEvent<HTMLElement>) => {
    if (!enabled) return;
    dragDepthRef.current = 0;
    setIsDragging(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    void addImageFiles(files);
  };

  const removeImage = (id: string) => {
    setImages((current) => current.filter((candidate) => candidate.id !== id));
  };

  const clearImages = () => {
    generationRef.current += 1;
    setImages([]);
    setImageError(null);
  };

  const restoreImagesIfEmpty = (previous: PendingImage[]) => {
    if (previous.length === 0) return;
    setImages((current) => (current.length === 0 ? previous : current));
  };

  return {
    images,
    imageError,
    imageInput,
    isDragging,
    addImageFiles,
    onImageChange,
    onPaste,
    onDragEnter,
    onDragOver,
    onDragLeave,
    onDrop,
    removeImage,
    clearImages,
    restoreImagesIfEmpty,
  };
}

function hasFileDragPayload(event: DragEvent<HTMLElement>) {
  const dataTransfer = event.dataTransfer;
  if (!dataTransfer) return false;
  if (dataTransfer.files && dataTransfer.files.length > 0) return true;
  if (dataTransfer.types) {
    return Array.from(dataTransfer.types).includes("Files");
  }
  return false;
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(reader.error ?? new Error("codex_image_read_failed"));
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("codex_image_read_failed"));
    reader.readAsDataURL(file);
  });
}
