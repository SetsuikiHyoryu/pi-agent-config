# Pi Agent Config

## Settings versioning

`settings.json` mixes declarative config with runtime bookkeeping that Pi
writes on its own:

- `lastChangelogVersion`
- `extensionChangelogVersions`
- `radiusIntroShown`

Tracking the file as-is leaves a dirty working tree after an upgrade or
after the first fullscreen start. A git clean filter strips those keys
before they reach the index, so only real configuration shows up in
diffs. `.gitattributes` binds that filter to `settings.json`, but the
filter itself lives in `.git/config`, which git does not clone: register
it once per clone.

```sh
node scripts/setup-git-filter.mts
```

The script holds the key list, finds `jq` on `PATH` and then in the
platform install locations (WinGet package directory, Homebrew prefix,
`/usr/local/bin`), writes `filter.piSettingsState.*`, and renormalizes
the index. It needs no shell-specific quoting, so the same command works
in PowerShell, Git Bash, and macOS or Linux shells. Node 22.18 or newer
is required; `--dry-run` prints the `git config` commands instead of
running them.

`smudge cat` only passes content through, but it has to exist: with
`required true`, checking out a branch fails with `smudge filter
piSettingsState failed` when no smudge command is configured.

Verify the filter is live:

```sh
git config --local --get-regexp '^filter\.'
# an upgrade or a new animation must leave it clean
git status --short
```

Consequences worth knowing:

- `git checkout -- settings.json` and `git stash` hand back the committed
  form, which lacks the stripped keys. Pi writes them back, and the
  changelog shows once more.
- `required true` makes a missing or failing `jq` fail the commit. The
  git default (`false`) only prints `error` lines and commits the
  unfiltered file, which would include the bookkeeping keys again.
- When `jq` is not on `PATH`, the script stores an absolute path in the
  clean command. Upgrading or moving that package invalidates the filter
  until the script runs again.
