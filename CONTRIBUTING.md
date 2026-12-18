# Contributing

## Layout

| Path | What |
|---|---|
| `server/` | Go relay. Serves the web remote and proxies search. |
| `server/web/` | Web remote: plain HTML, CSS and JS, embedded into the server binary. No build step. |
| `ios/` | iPhone app (SwiftUI) that drives the Music app. |

## Run it

```sh
cd server && CONNECT_TOKEN=dev go run .      # http://localhost:8080, token "dev"
```

iPhone app: `cd ios && xcodegen generate && open Connect.xcodeproj`, set your own team and bundle ID, run on a real iPhone. The Xcode project is generated from `ios/project.yml`, so change settings there.

## Checks

CI runs these on every pull request. Run the ones for the part you touched before pushing.

```sh
# server
cd server && gofmt -l . && golangci-lint run ./... && go test -race ./...

# web remote
npx @biomejs/biome@2.6.11 lint server/web

# iPhone app (compiles without signing; behaviour needs a real device)
cd ios && xcodegen generate && xcodebuild build -project Connect.xcodeproj -scheme Connect \
  -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO

# workflows
actionlint
```

## Branches

- `develop` is the default branch. All work lands here first.
- `main` holds released code only. It changes only by merging `develop` into it.
- Work on a short-lived branch off `develop`, named `type/short-description`, e.g. `fix/search-ranking`.

Both branches are protected: changes arrive by pull request, and the `required` and `PR title` checks must pass. The rules are kept in `.github/rulesets/`.

## Commits and pull requests

Pull requests into `develop` are squash-merged, so **the PR title becomes the commit message**. It must be a [Conventional Commit](https://www.conventionalcommits.org):

```
type(optional-scope): lowercase summary, no trailing period
```

Types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Add `!` after the type for a breaking change (`feat!: ...`).

Keep a pull request to one change, link the issue it closes, and say how you tested it. Add or update a test when you change server logic.

## Releases

Every merge of `develop` into `main` is a release. Nobody tags by hand.

1. Open a pull request from `develop` into `main` titled `chore: release`.
2. Merge it with a merge commit, the only method `main` allows.
3. The Release workflow takes over: it computes the version from the commits since the last tag, tags `vX.Y.Z`, writes the release notes, attaches the server binaries, and pushes the image to `ghcr.io/bon4to/comect`.

Versions follow [Semantic Versioning](https://semver.org): `fix` bumps the patch, `feat` the minor. While the version is 0.x a breaking change also bumps the minor. Release notes are built from commit messages (`cliff.toml`), so a clear PR title is the changelog entry.

## Scope

Comect is small on purpose: the server depends on the Go standard library plus one WebSocket package, and the web remote has no framework or build step. A new dependency needs a reason in the pull request.

It works without the paid Apple Developer Program, so features that need the Apple Music API are out of scope for now.
