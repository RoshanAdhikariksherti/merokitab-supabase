import { BlobServiceClient, StorageSharedKeyCredential } from "@azure/storage-blob";

const conn = process.env.AZURE_STORAGE_CONNECTION_STRING?.trim() || "";
const accountName = process.env.AZURE_STORAGE_ACCOUNT?.trim() || "";
const accountKey = process.env.AZURE_STORAGE_KEY?.trim() || "";
const containerName = process.env.AZURE_STORAGE_CONTAINER?.trim() || "merokitab-uploads";
const publicBaseUrl = process.env.AZURE_STORAGE_PUBLIC_BASE_URL?.trim() || "";

let blobServiceClient: BlobServiceClient | null = null;

export function isBlobStorageConfigured() {
  const conn = process.env.AZURE_STORAGE_CONNECTION_STRING?.trim() || "";
  const accountName = process.env.AZURE_STORAGE_ACCOUNT?.trim() || "";
  const accountKey = process.env.AZURE_STORAGE_KEY?.trim() || "";
  return Boolean(conn || (accountName && accountKey));
}

function getBlobServiceClient() {
  if (blobServiceClient) return blobServiceClient;

  if (conn) {
    blobServiceClient = BlobServiceClient.fromConnectionString(conn);
    return blobServiceClient;
  }

  if (accountName && accountKey) {
    const url = `https://${accountName}.blob.core.windows.net`;
    blobServiceClient = new BlobServiceClient(
      url,
      new StorageSharedKeyCredential(accountName, accountKey),
    );
    return blobServiceClient;
  }

  return null;
}

function getBlobUrl(blobPath: string) {
  if (publicBaseUrl) {
    return `${publicBaseUrl.replace(/\/+$/, "")}/${blobPath.replace(/^\/+/, "")}`;
  }
  if (accountName) {
    return `https://${accountName}.blob.core.windows.net/${containerName}/${blobPath}`;
  }
  return "";
}

export async function uploadBuffer(options: {
  blobPath: string;
  buffer: Buffer;
  contentType: string;
}) {
  const client = getBlobServiceClient();
  if (!client) return "";

  const safePath = options.blobPath.replace(/^\/+/, "");
  const container = client.getContainerClient(containerName);
  await container.createIfNotExists();
  const blob = container.getBlockBlobClient(safePath);
  await blob.uploadData(options.buffer, {
    blobHTTPHeaders: {
      blobContentType: options.contentType,
      blobCacheControl: "public, max-age=31536000, immutable",
    },
  });
  return getBlobUrl(safePath) || blob.url;
}
