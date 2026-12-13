# Scoreline

Live cricket and football scores: a Go server polls ESPN's public scoreboard and pushes
changes over WebSocket to an Expo (React Native) app.

<p>
  <img src="docs/cricket.png" width="250" alt="Cricket tab: live India v Sri Lanka ODI and upcoming matches">
  <img src="docs/cricket-live.png" width="250" alt="Cricket tab: live first-class and T20 scores">
  <img src="docs/football.png" width="250" alt="Football tab: live Serie A, ISL and Eredivisie matches">
</p>

```
server/  Go 1.27: pollers (15s while anything is live, 5min otherwise), WebSocket fan-out
app/     Expo SDK 58, TypeScript: Cricket / Football tabs, Live / Upcoming / Results
```

## Run

```sh
cd server && go run .                  # :8080; curl 'localhost:8080/matches?sport=cricket'
cd app && npx expo start               # scan the QR code with Expo Go (phone on the same Wi-Fi)
```

The app finds the server on the same machine as the Expo dev server. For a deployed server,
set `EXPO_PUBLIC_SERVER_URL=wss://your-host`.

## Test

```sh
cd server && go test -race ./...
cd app && npx tsc --noEmit
```
