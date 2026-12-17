# Scoreline

Live cricket and football scores on Android. A Go server polls ESPN's public scoreboard, fixes and ranks
the data, and pushes every change over WebSocket to an Expo (React Native) app.

<p>
  <img src="docs/cricket.png" width="250" alt="Cricket tab: live India v Sri Lanka ODI and upcoming matches">
  <img src="docs/cricket-live.png" width="250" alt="Cricket tab: live first-class and T20 scores">
  <img src="docs/football.png" width="250" alt="Football tab: live Serie A, ISL and Eredivisie matches">
</p>

## How it works

```
ESPN ──fetch──> poller ──publish──> hub ──WebSocket──> app
                (15 s while live,    (full list on connect,
                 5 min otherwise)     then only the matches that changed)
```

- **One request per sport** refreshes every match, so polling stays cheap.
- **The server owns the data rules.** ESPN keeps a cricket match "live" from the toss to the end of its last
  scheduled day, and its live status is often just the toss. The server corrects the state and shows who
  is batting and the run rate instead. It also ranks matches: India sides, then IPL, then other
  internationals for cricket; FIFA competitions, then the Champions League, Premier League and LaLiga for football.
- **The app owns presentation.** It groups matches into Live, Upcoming and Results, orders them by rank, start
  time and id (a total order, so cards never swap places between updates), and shows 5 per section until
  you tap "Show all".

## Layout

```
server/                         Go 1.27, one dependency (coder/websocket)
  main.go                       wiring and graceful shutdown
  internal/match/               the shared Match model, and Rank (which matches come first)
  internal/espn/                ESPN adapter: fetch, parse, cricket state fixes
  internal/poller/              adaptive polling loop over any Source
  internal/hub/                 publish/subscribe of the latest list per sport
  internal/api/                 GET /ws (stream), GET /status (freshness), GET /matches?sport= (debugging)
  internal/check/               invariants the data must satisfy, shared by tests and cmd/smoke
  cmd/smoke/                    end-to-end check of ESPN's feed or a running server

app/                            Expo SDK 58, TypeScript
  App.tsx                       root
  src/screens/ScoresScreen.tsx  the one screen
  src/components/               MatchCard, SportTabs, ShowMoreButton
  src/lib/connection.ts         server stream, reconnects, ESPN fallback (tested)
  src/hooks/useMatches.ts       wires it into React
  src/lib/                      pure logic (sections, formatting, message parsing) with unit tests
  src/types.ts                  mirrors server/internal/match: change both together
  src/theme.ts                  colours and sizes
```

Adding a data source means implementing `poller.Source` (`Fetch(ctx, sport)`) and normalizing into
`match.Match`. Ranking rules live in one place, `server/internal/match/rank.go`.

## Run

```sh
cd server && go run .        # :8080; try curl 'localhost:8080/matches?sport=cricket'
cd app && npm install && npx expo start
```

Open Expo Go on your phone (same Wi-Fi as the computer) and scan the QR code. The app finds the server on the
same machine as the Expo dev server; for a deployed server, set `EXPO_PUBLIC_SERVER_URL=wss://your-host`.

## Hosting

ESPN refuses requests from cloud providers (it returned 403 from Fly.io in two regions), so the server runs
on a Mac at home and [Tailscale Funnel](https://tailscale.com/kb/1223/funnel) gives it a stable public HTTPS
address:

```sh
cd server && go build -o ~/.local/bin/scoreline-server .
# once: a launch agent runs it at login under `caffeinate -s` (no sleep while on power) and restarts it if it exits
sed "s|__HOME__|$HOME|g" ../deploy/com.shubhj46.scoreline.plist > ~/Library/LaunchAgents/com.shubhj46.scoreline.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.shubhj46.scoreline.plist
tailscale funnel --bg 8080                                   # once; Tailscale remembers it
launchctl kickstart -k gui/$(id -u)/com.shubhj46.scoreline  # after each rebuild
```

The release APK has the address built in: `EXPO_PUBLIC_SERVER_URL=wss://<host> ./gradlew assembleRelease`
in `app/android`.

When the Mac is asleep or off, the app notices (the server sends a heartbeat every 20 s, so a silent
connection means it's gone), reads ESPN directly from the phone every 30 s, and shows "live · direct from
ESPN" until the server answers again. A connection attempt that hasn't opened within 10 s counts as gone too, since a
sleeping Mac behind Funnel can leave it hanging. Tap the status in the header to see the app's connection log
(the last 300 events, kept across restarts; also in `adb logcat | grep scoreline`). Phones are ordinary home or
mobile connections, which ESPN serves.
`app/src/lib/espn.ts` is a port of the server's ESPN parsing; both are tested against the same expected
output (`server/internal/espn/testdata/*.want.json`), so a change to one fails the other's tests until it
is made there too.

## Test

```sh
cd server && go vet ./... && go test -race ./...
cd app && npm run typecheck && npm run lint && npm test
```

CI runs both on every push (`.github/workflows/ci.yml`).

## Is it working?

Unit tests can't see the real world, so `cmd/smoke` checks it, using the same invariants as the tests
(`internal/check`: unique ids, two named teams, a status, live matches have scores, no empty sport...).

```sh
cd server
go run ./cmd/smoke -espn                         # ESPN's feed still parses into healthy data
go run ./cmd/smoke -server http://localhost:8080 # a running server: /status, WebSocket, compression, data
```

`GET /status` reports each sport's match count and the age of its last successful poll, with HTTP 503 when a
sport has no data or none newer than 11 minutes. `.github/workflows/live.yml` runs the server check every 6 hours
against the address in the repository secret `SCORELINE_URL` (ESPN blocks GitHub's runners, so it can't run `-espn`).

## License

MIT
