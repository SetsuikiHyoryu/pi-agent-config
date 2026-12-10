# Pi Agent Config

## Settings versioning

`settings.json` mixes declarative config with runtime bookkeeping that Pi
rewrites on every upgrade:

- `lastChangelogVersion`
- `extensionChangelogVersions`

Tracking the file as-is leaves a dirty working tree after each upgrade.
A git clean filter strips those two keys before they reach the index,
so only real configuration shows up in diffs. The filter is defined in
`.git/config`, which git does not clone; recreate it on a new machine:

```sh
git config --local filter.piSettingsState.clean \
  'jq "del(.lastChangelogVersion, .extensionChangelogVersions)"'
git config --local filter.piSettingsState.smudge cat
git config --local filter.piSettingsState.required true
```

`smudge cat` only passes content through, but it has to exist: with
`required true`, checking out a branch fails with `smudge filter
piSettingsState failed` when no smudge command is configured.

`.gitattributes` binds that filter to `settings.json`. After defining or
changing it, renormalize the index once:

```sh
git add --renormalize settings.json
```

### Windows

Run the commands above in PowerShell or Git Bash, not `cmd.exe`:
`cmd.exe` does not treat single quotes as quoting, so the filter value
is stored mangled. The clean command also needs `jq` on `PATH`
(`winget install jqlang.jq`); because of `required true`, a missing `jq`
fails the commit instead of silently committing the keys.

Verify the filter is live:

```sh
git config --local --get-regexp '^filter\.'
git status --short   # a version bump must not dirty settings.json
```

Consequences worth knowing:

- `git checkout -- settings.json` and `git stash` hand back the committed
  form, which lacks the two keys. Pi shows its changelog once more and
  writes them back.
- `required true` makes a missing or failing `jq` fail the commit. The
  git default (`false`) only prints `error` lines and commits the
  unfiltered file, which would include the bookkeeping keys again.
