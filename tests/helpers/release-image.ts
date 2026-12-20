import { createHash } from 'node:crypto';

const indexType = 'application/vnd.oci.image.index.v1+json';
const ociManifestType = 'application/vnd.oci.image.manifest.v1+json';
export const dockerManifestType = 'application/vnd.docker.distribution.manifest.v2+json';
export const digest = (bytes: string) =>
  'sha256:' + createHash('sha256').update(bytes).digest('hex');
const configDigest = digest('config');
export const layerDigests = ['base', 'app'].map(digest);
const revision = 'a'.repeat(40);

export function manifest(
  mediaType: string,
  layers = layerDigests,
  config = configDigest,
  layerType = mediaType === dockerManifestType
    ? 'application/vnd.docker.image.rootfs.diff.tar.gzip'
    : 'application/vnd.oci.image.layer.v1.tar+gzip'
) {
  return JSON.stringify({
    schemaVersion: 2,
    mediaType,
    config: { digest: config },
    layers: layers.map((digest) => ({ digest, mediaType: layerType })),
  });
}

export function fixture(duplicatePlatform = false, layerType?: string) {
  const platformManifest = manifest(ociManifestType, layerDigests, configDigest, layerType);
  const platform = {
    mediaType: ociManifestType,
    digest: digest(platformManifest),
    size: Buffer.byteLength(platformManifest),
    platform: { os: 'linux', architecture: 'amd64' },
  };
  const index = {
    schemaVersion: 2,
    mediaType: indexType,
    manifests: [
      platform,
      duplicatePlatform
        ? platform
        : { ...platform, platform: { os: 'unknown', architecture: 'unknown' } },
    ],
  };
  const rootManifest = JSON.stringify(index);
  const repository = 'registry.example.test/project/app';
  const tag = 'v1.2.3';
  const indexDigest = digest(rootManifest);
  const image = `${repository}@${indexDigest}`;

  return {
    release: {
      repository,
      tag,
      indexDigest,
      platformDigest: platform.digest,
      configDigest,
      layerDigests: [...layerDigests],
      revision,
    },
    registry: { reference: `${repository}:${tag}`, manifest: rootManifest, platformManifest },
    dokploy: {
      version: 'v0.31.12',
      sourceType: 'docker',
      dockerImage: image,
      registryId: null,
      buildRegistryId: null,
      rollbackRegistryId: null,
      rollbackActive: false,
      pullAccess: 'anonymous',
      targetPlatforms: ['linux/amd64'],
    },
    runtime: { imageId: configDigest, revision },
  };
}
