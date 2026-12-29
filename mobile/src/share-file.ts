import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

export async function shareFile(name: string, content: string, mimeType: "application/json" | "image/svg+xml") {
  if (!await Sharing.isAvailableAsync()) throw new Error("genericError");

  const exports = new Directory(Paths.cache, "greencharge-exports");
  exports.create({ idempotent: true });
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const previous of exports.list()) {
    try {
      if (previous instanceof File && (previous.modificationTime ?? 0) < cutoff) previous.delete();
    } catch { /* Cleanup must not prevent a new export. */ }
  }
  const file = new File(exports, name);
  try {
    file.write(content);
    await Sharing.shareAsync(file.uri, { mimeType, UTI: mimeType === "application/json" ? "public.json" : "public.svg-image" });
  } catch (error) {
    if (file.exists) file.delete();
    throw error;
  }
  // On Android the chooser can resolve before a receiving app reads the URI.
  // Keep successful exports for the recipient. The OS can reclaim the cache.
}
