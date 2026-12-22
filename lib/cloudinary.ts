import { Platform } from "react-native";
import { supabase } from "@/lib/supabase";

export type CloudinaryUploadKind = "book-cover" | "avatar" | "softcopy" | "chat-media";

type UploadSignature = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  publicId: string;
  resourceType: "image" | "raw";
  deliveryType: "upload" | "authenticated";
};

const CLOUD_NAME = String(process.env.EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME || "").trim();

function encodedPath(value: string) {
  return value.split("/").map(encodeURIComponent).join("/");
}

function extensionOf(path: string) {
  const fileName = path.split("/").pop() || "";
  const match = fileName.match(/\.([a-z0-9]+)$/i);
  return match?.[1]?.toLowerCase() || "";
}

// Bucket -> top-level Cloudinary folder. Must stay in sync with
// supabase/functions/_shared/cloudinary.ts so the read public_id matches the upload public_id.
// Covers/avatars go to merokitab_media; chat media and softcopy PDFs go to merokitab_upload.
function folderGroupFor(bucket: string): "merokitab_media" | "merokitab_upload" {
  return bucket === "book-covers" || bucket === "avatars" ? "merokitab_media" : "merokitab_upload";
}

function publicIdFor(bucket: string, path: string, resourceType: "image" | "raw") {
  const withoutImageExtension = resourceType === "image" ? path.replace(/\.[^/.]+$/, "") : path;
  return `${folderGroupFor(bucket)}/${withoutImageExtension}`;
}

export function cloudinaryPublicImageUrl(bucket: "book-covers" | "avatars", path: string) {
  if (!CLOUD_NAME) return "";
  const extension = extensionOf(path);
  if (!extension) return "";
  const publicId = publicIdFor(bucket, path, "image");
  return `https://res.cloudinary.com/${encodeURIComponent(CLOUD_NAME)}/image/upload/f_auto,q_auto/${encodedPath(`${publicId}.${extension}`)}`;
}

export async function uploadCloudinaryMedia(options: {
  kind: CloudinaryUploadKind;
  path: string;
  uri: string;
  contentType: string;
  signal?: AbortSignal;
}) {
  const { data: signature, error: signatureError } = await supabase.functions.invoke<UploadSignature>(
    "cloudinary-upload-signature",
    {
      body: { kind: options.kind, path: options.path, contentType: options.contentType },
    },
  );
  if (signatureError || !signature) {
    throw new Error(signatureError?.message || "Unable to prepare the Cloudinary upload");
  }

  const sig = signature;

  const form = new FormData();
  if (Platform.OS === "web") {
    const fileResponse = await fetch(options.uri, { signal: options.signal });
    if (!fileResponse.ok) throw new Error("Unable to read the selected file");
    form.append("file", await fileResponse.blob(), options.path.split("/").pop() || "upload");
  } else {
    form.append(
      "file",
      {
        uri: options.uri,
        name: options.path.split("/").pop() || "upload",
        type: options.contentType,
      } as unknown as Blob,
    );
  }
  form.append("api_key", sig.apiKey);
  form.append("timestamp", String(sig.timestamp));
  form.append("signature", sig.signature);
  form.append("public_id", sig.publicId);
  form.append("type", sig.deliveryType);
  form.append("overwrite", "false");

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/${sig.resourceType}/upload`,
    { method: "POST", body: form, signal: options.signal },
  );
  const result = (await response.json().catch(() => ({}))) as {
    public_id?: string;
    error?: { message?: string };
  };
  if (!response.ok || result.public_id !== sig.publicId) {
    throw new Error(result.error?.message || "Cloudinary upload failed");
  }
  return options.path;
}

/**
 * Removes a Cloudinary asset through the secure cloudinary-delete edge function (the API secret
 * never lives in the app). Ownership is enforced server-side by the same path rules as upload.
 * Callers that use this for best-effort cleanup should swallow rejections so a failed delete never
 * blocks the user's action.
 */
export async function deleteCloudinaryAsset(options: { kind: CloudinaryUploadKind; path: string }) {
  const { error } = await supabase.functions.invoke("cloudinary-delete", {
    body: { kind: options.kind, path: options.path },
  });
  if (error) throw error;
}

