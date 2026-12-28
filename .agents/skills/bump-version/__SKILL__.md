# OpenTabs releases

Confirm the requested package set and release type. Keep the seven platform packages at one stable version. Standalone plugins have independent versions. The root package and docs site keep their existing versioning.

## Prepare

- Read `docs/content/docs/contributing/publishing.mdx` in the repository. Check the latest Git tag and npm versions. For a patch release use the next available patch. Confirm major and minor changes with the maintainer.
- Preview the publisher list with `npm run release:trust -- --target=platform --dry-run`. Use `--check` for a live audit. Only establish trust with explicit authorization close to the first release. Complete npm verification directly in npm.
- For a version PR, align the seven manifests, internal dependency ranges, Chrome manifest and root lockfile. Run `npm run check:platform-versions` and the repository checks. An untagged version on main automatically releases after successful CI.
- The manual **Publish Platform Packages** workflow defaults to `patch`. It reuses an untagged version or increments a tagged version once. Enter an explicit version for a minor or major release. Keep dry-run enabled for rehearsals. A real release requires the user's authorization.

## Verify

Confirm published versions and provenance for every package, the release commit and tag, then the separate plugin release run. On interruption check which artifacts reached npm before retrying. Never overwrite a conflicting version or expose credentials, login links or one-time codes in chat.
