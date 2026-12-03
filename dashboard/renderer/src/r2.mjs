import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

function makeClient(config = {}) {
  const accountId = config.accountId || process.env.R2_ACCOUNT_ID;
  const accessKeyId = config.accessKeyId || process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = config.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY;

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error("Missing R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)");
  }

  return new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId, secretAccessKey },
  });
}

/**
 * Uploads rendered PNG buffer to Cloudflare R2 via its S3-compatible API.
 */
export async function uploadToR2(pngBuffer, config = {}) {
  const bucket = config.bucket || process.env.R2_BUCKET || "pokeframe-dashboard";
  const key = config.key || process.env.R2_OBJECT_KEY || "dashboard.png";
  const client = makeClient(config);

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

/**
 * Serializes an object as JSON and uploads it to Cloudflare R2.
 */
export async function uploadJsonToR2(key, obj, config = {}) {
  const bucket = config.bucket || process.env.R2_BUCKET || "pokeframe-dashboard";
  const client = makeClient(config);

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: JSON.stringify(obj),
      ContentType: "application/json",
      CacheControl: "no-store",
    })
  );

  return { bucket, key };
}

/**
 * Downloads and parses a JSON file from Cloudflare R2; returns null if not found.
 */
export async function downloadJsonFromR2(key, config = {}) {
  const bucket = config.bucket || process.env.R2_BUCKET || "pokeframe-dashboard";
  const client = makeClient(config);

  try {
    const res = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      })
    );
    const text = await res.Body.transformToString();
    return JSON.parse(text);
  } catch (err) {
    if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) {
      return null;
    }
    throw err;
  }
}
