---
title: Deployment guide
description: Deploy Allowealth with pre-flight checks, staged rollout, and post-release verification.
draft: false
head: []
audience:
  - developer
---

This is the release procedure of this project: checks before a deployment, the rollout, and the way back. To run Allowealth at home, follow [Self-host](/self-host/).

## Pre-deployment

Run quality gates from the repository root:

```bash
bun run lint
bun run stylelint
bun run format
bun run typecheck
bun run test
bun run build
```

Validate documentation:

```bash
bun run docs:check
bun run docs:build
```

## Prebuilt images on Dokploy

For Dokploy v0.32.x, use the Application Docker provider with the published
`registry/namespace/image@sha256:…` index reference. Use provider pull access
only. For a private image, confirm the provider credential can read the package
and lacks package write access. Clear the Swarm, build, and rollback registry
selections and disable registry-based rollback. Swarm and build registry uploads
can reuse the source image tag. Review Dokploy's behavior before using this
procedure on a new minor or major version. A patch update within v0.32 is
trusted without a review, and the settings and running image checks still apply.
See the
[Docker provider](https://docs.dokploy.com/docs/core/providers#docker-applications),
[rollback settings](https://docs.dokploy.com/docs/core/applications/rollbacks), and the
reviewed
[v0.32.1 upload implementation](https://github.com/Dokploy/dokploy/blob/v0.32.1/packages/server/src/utils/cluster/upload.ts).

Keep a release record from the publisher with the repository and version tag,
index digest, linux/amd64 manifest digest, config digest, ordered compressed
layer digests, and source revision. Keep the same record for the last healthy
release. Preserve the immutable artifacts and confirm the previous image can
open the database after the planned migrations. The Previous Release check in CI
covers the main pages on demo data, against the release published when the
check ran. Look at the release commit's run for warnings about an approved
exception: such a release needs the old container stopped first. Verify a backup
before rollout.
If the previous image cannot open the migrated database, approve a compatible
recovery procedure before rollout.

For this repository, take the index digest from the Build and push Docker
image step's Buildx output in the successful Publish Docker Image workflow run
for the reviewed release tag and source commit. Fetch that index by digest and
fetch the linux/amd64 child by its descriptor digest. Record the child's config
and layer digests before rollout. Use the published tag only for the independent
registry observation.

Before starting either image, confirm the target mounts the intended existing
volume at `/data`, the effective `DATABASE_URL` points to the expected SQLite
file on that volume, and the approved migration window is open. The container
runs migrations during startup, after a
[checked backup](/self-host-details/#go-back-to-the-version-before) that needs free space
for one more copy of the database. For a node-local SQLite volume, constrain the
service to the volume-owning Swarm node and use a single replica for rollout
and rollback. A volume with the same name on another node can hold a different
database.

Run the offline gate from the repository root immediately before starting an
approved deployment:

```sh
bun run aw verify-release-image --phase preflight < evidence.json
```

Prepare the evidence file from these sources:

| Object     | Fields                                                                                                                                                                                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `release`  | `repository` without tag, `tag` without repository, `indexDigest`, `platformDigest`, `configDigest`, `layerDigests` in order, and full Git `revision` from the trusted release record                                                                          |
| `registry` | `reference` as `repository:tag`, `manifest` as the raw registry response body for that reference, and `platformManifest` as the raw body fetched by the recorded child digest                                                                                  |
| `dokploy`  | Approved secret-free readback with `version` (including the leading `v`), `sourceType`, `dockerImage`, `registryId`, `buildRegistryId`, `rollbackRegistryId`, and `rollbackActive`. Record cleared selections as JSON `null` and disabled rollback as `false`. |

Include `dokploy.pullAccess` as `anonymous` when the provider uses no credential
and the image is public. Use `read-only` when trusted access metadata confirms
the provider credential can pull and lacks package write access. Unknown access
blocks the gate.

Include `dokploy.targetPlatforms` with the OS and architecture of every
eligible Swarm node after applying placement constraints. This gate verifies
the linux/amd64 image and requires every eligible node to use that platform.
Keep those constraints in place during rollout and rollback.

Use the Registry HTTP API V2 manifest endpoint with Accept headers for OCI
indexes and OCI or Docker v2 image manifests. Preserve the response bytes when
embedding them as JSON strings. Keep the release record fixed and refresh the
registry observations and settings readback before each check. Include only the
listed fields in the file. A nonzero exit blocks rollout. If settings or tag
ownership can change between readback and rollout, stop until the release can
run in a controlled window with overlapping deployments excluded.

After rollout, refresh the registry bodies and settings. Add a `runtime` object
with `imageId` set to the running image's config digest and `revision` set to
the config's `org.opencontainers.image.revision` label. Collect the identity
on the node running each replica:

- With Docker's classic image store, use the running container's `.Image`
  config digest and inspect that exact image for its revision label.
- With Docker's containerd image store, `.Image` may identify the index or a
  manifest. Use the running container's `.ImageManifestDescriptor.digest` and
  require an exact match to the verified platform manifest digest. From the
  Docker-managed containerd content store, read that manifest by digest and
  read the config blob named by its `config.digest`. Verify each blob's digest
  and record the config digest and its revision label. Neither the index digest
  nor the platform manifest digest belongs in `runtime.imageId`.

Run the check for each running replica:

```sh
bun run aw verify-release-image --phase postflight < evidence.json
```

The registry index, platform manifest, and image config each have their own
digest. Compare the ordered compressed layer digests from the platform
manifest. A replacement manifest with identical
config and layers still fails the release tag check. Continue with health,
mount, and application checks after the gate passes.

If the rollout fails, use the same pull-only Application path with the
previously verified index digest. Use the previous release record and fetch the
root manifest from `repository@sha256:…`, recording that exact reference in
`registry.reference`. Run `rollback-preflight` with a fresh readback of the
configured rollback image and pull-only settings before starting the rollback.
Run `rollback-postflight` with fresh registry, settings, and runtime evidence
afterward. Verify the existing volume mount and health. Leave any drifted source
tag in the incident record for separate review.

```sh
bun run aw verify-release-image --phase rollback-preflight < rollback-before.json
bun run aw verify-release-image --phase rollback-postflight < rollback-after.json
```

## Database preparation

For the prebuilt Dokploy path, follow the startup migration and backup checks
above. Use the manual migration step below for environments that apply
migrations separately.

1. Confirm that `DATABASE_URL` points to the intended SQLite file.
2. Apply [SQLite migrations](/developers/database-migrations/#migrate-a-deployed-database) with `bun run db:migrate` before deploying code.
3. Verify secrets and API keys are set in the target environment.

## Rollout sequence

1. Deploy to staging
2. Run smoke tests:
   - Login and signup
   - Dashboard loads
   - Create a transaction
   - View budget updates
3. Deploy to production
4. Verify that `/api/ready` answers `200` and key pages load

## Post-deployment verification

Monitor for 30-60 minutes:

- Check error rates in logs
- Verify background jobs run
- Test email and MCP integrations
- Document the release with owner and rollback steps

## Rollback triggers

For the prebuilt Dokploy path, stop the rollout and confirm the rollback image
is compatible with the current database before starting it. If it is
incompatible, follow the approved recovery procedure.

Rollback immediately if:

- Login/signup failure rate increases
- Critical API endpoints return 5xx
- Data integrity checks fail
- Dashboard or transaction write paths break

:::tip[💡 Tip]
Deploy schema and auth changes during low-traffic windows for safer rollbacks.
:::

See [Commands](/reference/commands/) for exact syntax.
