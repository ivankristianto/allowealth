import { describe, expect, test } from 'bun:test';
import {
  digest,
  dockerManifestType,
  fixture,
  layerDigests,
  manifest,
} from '../../../tests/helpers/release-image';
import { verifyReleaseImage } from './verify-release-image';

describe('release image gate', () => {
  test('passes the pinned index before rollout and the exact config and revision after rollout', () => {
    const { runtime, ...evidence } = fixture();
    expect(verifyReleaseImage('preflight', evidence)).toBe(evidence.dokploy.dockerImage);
    expect(verifyReleaseImage('postflight', { ...evidence, runtime })).toBe(
      evidence.dokploy.dockerImage
    );
  });

  for (const field of ['buildRegistryId', 'rollbackRegistryId']) {
    test(`blocks rollout with ${field} set`, () => {
      const { runtime: _, ...evidence } = fixture();
      expect(() =>
        verifyReleaseImage('preflight', {
          ...evidence,
          dokploy: { ...evidence.dokploy, [field]: 'registry' },
        })
      ).toThrow(/upload/);
    });
  }

  for (const version of ['v0.32.0', 'v0.32.1', 'v0.32.15']) {
    test(`accepts Dokploy release ${version}`, () => {
      const evidence = fixture();
      evidence.dokploy.version = version;
      expect(verifyReleaseImage('preflight', evidence)).toBe(evidence.dokploy.dockerImage);
    });
  }

  for (const version of [
    'v0.31.13',
    'v0.33.0',
    'v1.32.1',
    'v0.320.1',
    'v0.32',
    '0.32.1',
    'v0.32.2-beta.1',
    'v0.32.1 patched',
    'v0.32.1\n',
    'v0.33.0\nv0.32.1',
    '',
  ]) {
    test(`blocks Dokploy version ${JSON.stringify(version)}`, () => {
      const evidence = fixture();
      evidence.dokploy.version = version;
      expect(() => verifyReleaseImage('preflight', evidence)).toThrow(
        'Unreviewed Dokploy version or source type'
      );
    });
  }

  test('blocks rollback uploads, missing settings and mutable image refs', () => {
    const { runtime: _, ...evidence } = fixture();
    for (const overrides of [
      { rollbackActive: true },
      { registryId: undefined },
      { dockerImage: evidence.release.repository + ':v1.2.3' },
      { sourceType: 'github' },
      { pullAccess: undefined },
      { pullAccess: 'read-write' },
      { targetPlatforms: [] },
      { targetPlatforms: ['linux/amd64', 'linux/arm64'] },
    ]) {
      expect(() =>
        verifyReleaseImage('preflight', {
          ...evidence,
          dokploy: { ...evidence.dokploy, ...overrides },
        })
      ).toThrow();
    }
  });

  test('blocks an index replaced by a Docker manifest even when all content digests match', () => {
    const evidence = fixture();
    evidence.registry.manifest = manifest(dockerManifestType);
    expect(() => verifyReleaseImage('preflight', evidence)).toThrow(/tag drift.*content matches/i);
    expect(() => verifyReleaseImage('postflight', evidence)).toThrow(/tag drift.*content matches/i);
  });

  test('checks every ordered layer and the config in a replacement manifest', () => {
    const evidence = fixture();
    for (const replacement of [
      manifest(dockerManifestType, [...layerDigests].reverse()),
      manifest(dockerManifestType, layerDigests.slice(0, 1)),
      manifest(dockerManifestType, layerDigests, digest('wrong-config')),
    ]) {
      evidence.registry.manifest = replacement;
      expect(() => verifyReleaseImage('postflight', evidence)).toThrow(
        /tag drift.*content differs/i
      );
    }
  });

  test('rejects platform bytes, config, or layers that fail their publication checks', () => {
    for (const change of [
      (evidence: ReturnType<typeof fixture>) => (evidence.registry.platformManifest += '\n'),
      (evidence: ReturnType<typeof fixture>) => (evidence.release.platformDigest = digest('other')),
      (evidence: ReturnType<typeof fixture>) => (evidence.release.configDigest = digest('other')),
      (evidence: ReturnType<typeof fixture>) => evidence.release.layerDigests.reverse(),
      (evidence: ReturnType<typeof fixture>) =>
        (evidence.release.layerDigests[layerDigests.length - 1] = digest('other')),
    ]) {
      const evidence = fixture();
      change(evidence);
      expect(() => verifyReleaseImage('postflight', evidence)).toThrow(/platform manifest/i);
    }
  });

  test('requires exactly one linux/amd64 descriptor', () => {
    const evidence = fixture(true);
    expect(() => verifyReleaseImage('postflight', evidence)).toThrow(/exactly one linux\/amd64/);
  });

  test('rejects uncompressed or unknown media types even when the layer hashes match', () => {
    for (const mediaType of ['application/vnd.oci.image.layer.v1.tar', 'application/unknown']) {
      expect(() => verifyReleaseImage('preflight', fixture(false, mediaType))).toThrow(
        /platform manifest/i
      );
    }
  });

  test('requires runtime config identity and revision after rollout', () => {
    const evidence = fixture();
    for (const runtime of [
      undefined,
      { ...evidence.runtime, imageId: evidence.release.indexDigest },
      { ...evidence.runtime, imageId: evidence.release.platformDigest },
      { ...evidence.runtime, revision: 'b'.repeat(40) },
    ]) {
      expect(() => verifyReleaseImage('postflight', { ...evidence, runtime })).toThrow(/runtime/i);
    }
  });

  test('verifies rollback via its immutable index and keeps the release tag check separate', () => {
    const evidence = fixture();
    const image = evidence.dokploy.dockerImage;
    expect(() => verifyReleaseImage('rollback-preflight', evidence)).toThrow(/different image/);
    evidence.registry.reference = image;
    expect(verifyReleaseImage('rollback-preflight', evidence)).toBe(image);
    expect(verifyReleaseImage('rollback-postflight', evidence)).toBe(image);
    expect(() => verifyReleaseImage('postflight', evidence)).toThrow(/different image/);
    evidence.registry.manifest = manifest(dockerManifestType);
    expect(() => verifyReleaseImage('rollback-preflight', evidence)).toThrow(/rollback index/i);
  });

  test('blocks rollback when an upload is configured or the settings are incomplete', () => {
    const evidence = fixture();
    evidence.registry.reference = evidence.dokploy.dockerImage;
    for (const overrides of [
      { registryId: 'configured' },
      { buildRegistryId: 'configured' },
      { rollbackRegistryId: 'configured' },
      { rollbackActive: undefined },
      { pullAccess: 'unknown' },
    ]) {
      expect(() =>
        verifyReleaseImage('rollback-preflight', {
          ...evidence,
          dokploy: { ...evidence.dokploy, ...overrides },
        })
      ).toThrow();
    }
  });
});
