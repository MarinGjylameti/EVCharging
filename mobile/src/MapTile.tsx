import { useEffect, useState } from "react";
import { Image, type ImageStyle } from "react-native";

const headers = { "User-Agent": "greencharge (al.evcharging.mobile; +https://ocppgreencharge.al/)" };

async function loadTile(url: string, signal: AbortSignal) {
  // Use the native HTTP cache and inspect status before handing the tile to Image.
  const response = await fetch(url, { headers, credentials: "omit", signal });
  const blob: Blob & { close?: () => void } = await response.blob();
  try {
    const type = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (!response.ok || !blob.size || type !== "image/png") throw new Error("Map tile unavailable");
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Invalid map tile"));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob.slice(0, blob.size, type));
    });
  } finally {
    blob.close?.();
  }
}

export function MapTile({ url, style, onError }: { url: string; style: ImageStyle; onError: () => void }) {
  const [uri, setUri] = useState<string>();

  useEffect(() => {
    const request = new AbortController();
    void loadTile(url, request.signal).then(result => {
      if (!request.signal.aborted) setUri(result);
    }).catch(() => {
      if (!request.signal.aborted) onError();
    });
    return () => request.abort();
  }, [url, onError]);

  return uri ? <Image accessible={false} fadeDuration={0} source={{ uri }} style={style} onError={onError}/> : null;
}
