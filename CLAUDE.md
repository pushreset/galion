# gallion

## GitHub account

Use only the `pushreset` GitHub account for this repo: pushes, PRs, PR comments, merges.

- Before any `gh` or `git push` call, check `gh auth status` shows `pushreset` as active; if not, `gh auth switch -u pushreset`.
- Git pushes go through gh (repo-local `credential.https://github.com.helper = !gh auth git-credential`), so they use the active gh account. Never push or comment as another account.

## The service (relay credentials, quick match, leaderboard)

It is not in this repo any more: it is Boudoir, shared with the other games (`pushreset/boudoir`, cloned next to this repo as `../boudoir`). What is Galion's there is `games/galion.js`: its queues, its boards, the check of a run. A push to that repo's `main` deploys it.

- `net.js` calls it at `ICE_URL`, with `g=galion` in every call.
- `qa/quick.mjs` runs `../boudoir/server.mjs` locally; the service's own tests are `node test.mjs` there.
- Checking the live service is read only (`curl -H 'Origin: https://pushreset.github.io' '<ICE_URL>scores?g=galion&b=waves'` answers `{"top":[...],"rank":-1}`): never post a score to the live board.
