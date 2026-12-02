import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/**
 * Uploads rendered PNG buffer to Cloudflare R2 via its S3-compatible API.
 */
export async function uploadToR2(pngBuffer, config = {}) {
  const accountId = config.accountId || process.env.R2_ACCOUNT_ID;
  const accessKeyId = config.accessKeyId || process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = config.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY;
  const bucket = config.bucket || process.env.R2_BUCKET || "pokeframe-dashboard";
  const key = config.key || process.env.R2_OBJECT_KEY || "dashboard.png";

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error("Missing R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)");
  }

  const client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId, secretAccessKey },
  });

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: pngBuffer,
      ContentType: "image/png",
      CacheControl: "no-store",
    })
  );

  return { bucket, key, bytes: pngBuffer.length };
}
