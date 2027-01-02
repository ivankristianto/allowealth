import { createHash } from 'node:crypto';
import * as v from 'valibot';

const INDEX = 'application/vnd.oci.image.index.v1+json';
const IMAGE_MANIFESTS = [
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
] as const;
const digest = v.pipe(v.string(), v.regex(/^sha256:[a-f0-9]{64}$/));
const revision = v.pipe(v.string(), v.regex(/^[a-f0-9]{40}$/));
const descriptor = v.object({ digest });
const compressedLayer = v.object({
  digest,
  mediaType: v.picklist([
    'application/vnd.oci.image.layer.v1.tar+gzip',
    'application/vnd.oci.image.layer.v1.tar+zstd',
    'application/vnd.docker.image.rootfs.diff.tar.gzip',
  ]),
});
const imageManifest = v.object({
  schemaVersion: v.literal(2),
  mediaType: v.picklist(IMAGE_MANIFESTS),
  config: descriptor,
  layers: v.array(compressedLayer),
});
const imageIndex = v.object({
  schemaVersion: v.literal(2),
  mediaType: v.literal(INDEX),
  manifests: v.array(
    v.object({
      digest,
      size: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
      mediaType: v.string(),
      platform: v.optional(v.object({ os: v.string(), architecture: v.string() })),
    })
  ),
});
const registryId = v.nullable(v.pipe(v.string(), v.nonEmpty()));
const evidenceSchema = v.strictObject({
  release: v.strictObject({
    repository: v.pipe(v.string(), v.regex(/^[a-z0-9.:-]+(?:\/[a-z0-9._-]+)+$/)),
    tag: v.pipe(v.string(), v.regex(/^[\w][\w.-]{0,127}$/)),
    indexDigest: digest,
    platformDigest: digest,
    configDigest: digest,
    layerDigests: v.array(digest),
    revision,
  }),
  registry: v.strictObject({
    reference: v.string(),
    manifest: v.string(),
    platformManifest: v.string(),
  }),
  dokploy: v.strictObject({
    version: v.string(),
    sourceType: v.string(),
    dockerImage: v.string(),
    registryId,
    buildRegistryId: registryId,
    rollbackRegistryId: registryId,
    rollbackActive: v.boolean(),
    pullAccess: v.picklist(['anonymous', 'read-only']),
    targetPlatforms: v.pipe(v.array(v.literal('linux/amd64')), v.minLength(1)),
  }),
  runtime: v.optional(v.strictObject({ imageId: digest, revision })),
});

const reviewedDokployMinorLine = /^v0\.32\.\d+$/;
const phaseSchema = v.picklist([
  'preflight',
  'postflight',
  'rollback-preflight',
  'rollback-postflight',
]);
type Evidence = v.InferOutput<typeof evidenceSchema>;
type Release = Evidence['release'];

function sha256(rawText: string): string {
  return 'sha256:' + createHash('sha256').update(rawText, 'utf8').digest('hex');
}

export function parseJson(rawText: string): unknown {
  try {
    return JSON.parse(rawText);
  } catch {
    return undefined;
  }
}

function contentMatches(manifest: v.InferOutput<typeof imageManifest>, release: Release): boolean {
  return (
    manifest.config.digest === release.configDigest &&
    manifest.layers.length === release.layerDigests.length &&
    manifest.layers.every((layer, index) => layer.digest === release.layerDigests[index])
  );
}

function verifyPullSettings(dokploy: Evidence['dokploy'], image: string): void {
  if (!reviewedDokployMinorLine.test(dokploy.version) || dokploy.sourceType !== 'docker') {
    throw new Error('Unreviewed Dokploy version or source type');
  }
  if (
    dokploy.registryId ||
    dokploy.buildRegistryId ||
    dokploy.rollbackRegistryId ||
    dokploy.rollbackActive
  ) {
    throw new Error('Dokploy registry upload or registry rollback is configured');
  }
  if (dokploy.dockerImage !== image) {
    throw new Error('Dokploy image must use the published index digest');
  }
}

function verifyRegistry(
  registry: Evidence['registry'],
  release: Release,
  image: string,
  rollback: boolean
): void {
  const expectedReference = rollback ? image : `${release.repository}:${release.tag}`;
  if (registry.reference !== expectedReference) {
    throw new Error('Registry observation is for a different image reference');
  }

  const registryDocument = parseJson(registry.manifest);
  if (sha256(registry.manifest) !== release.indexDigest) {
    if (rollback) {
      throw new Error('Rollback index digest differs from the release record');
    }
    const replacement = v.safeParse(imageManifest, registryDocument);
    const detail = replacement.success
      ? contentMatches(replacement.output, release)
        ? 'platform manifest content matches'
        : 'platform manifest content differs'
      : 'published index digest differs';
    throw new Error(`Registry tag drift (${detail})`);
  }
  const index = v.safeParse(imageIndex, registryDocument);
  if (!index.success) {
    throw new Error('Image reference must resolve to an OCI index');
  }
  const linuxAmd64 = index.output.manifests.filter(
    ({ platform }) => platform?.os === 'linux' && platform.architecture === 'amd64'
  );
  if (linuxAmd64.length !== 1) {
    throw new Error('Release index must contain exactly one linux/amd64 manifest');
  }
  const [platform] = linuxAmd64;
  const manifest = v.safeParse(imageManifest, parseJson(registry.platformManifest));
  if (
    platform.digest !== release.platformDigest ||
    sha256(registry.platformManifest) !== platform.digest ||
    Buffer.byteLength(registry.platformManifest) !== platform.size ||
    !manifest.success ||
    manifest.output.mediaType !== platform.mediaType ||
    !contentMatches(manifest.output, release)
  ) {
    throw new Error('Platform manifest does not match the published descriptor and content');
  }
}

export function verifyReleaseImage(phase: string, input: unknown): string {
  if (!v.is(phaseSchema, phase)) {
    throw new Error('Unknown release verification phase');
  }
  const evidence = v.safeParse(evidenceSchema, input);
  if (!evidence.success) {
    throw new Error('Incomplete or invalid release evidence');
  }
  const { release, registry, dokploy, runtime } = evidence.output;
  const image = `${release.repository}@${release.indexDigest}`;
  const rollback = phase.startsWith('rollback-');

  verifyPullSettings(dokploy, image);
  verifyRegistry(registry, release, image, rollback);
  if (
    phase.endsWith('postflight') &&
    (!runtime || runtime.imageId !== release.configDigest || runtime.revision !== release.revision)
  ) {
    throw new Error('Runtime image config or revision does not match the release');
  }
  return image;
}
