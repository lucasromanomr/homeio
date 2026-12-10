> **Depends on the interface language PR** (branch `fix/2.0-interface-language`). Until that one is merged this diff also shows its commits. Only the last two commits are new here: the feature, and a small follow-up that reads demo mode from `serverEnv`.

## What this PR does

Adds two cards to **Settings › Network**: **Connections**, to choose which link (cable or Wi-Fi) carries the server's traffic, and **Wi-Fi**, to turn the radio on or off, join a nearby network and forget saved ones. Before this, a server with both cable and Wi-Fi always used whatever NetworkManager picked, and Wi-Fi could only be managed from a shell.

**Connections**
- Lists the wired and Wi-Fi links NetworkManager manages. Docker bridges, veths and Tailscale are left out.
- Shows which one is the main connection (the one that holds the default route), with its address.
- "Make main" makes another connected link the main one. "Automatic" goes back to NetworkManager's own order (cable first, then Wi-Fi).
- A link without a gateway cannot be made the main one (409).

**Wi-Fi**
- Toggle for the Wi-Fi radio, the list of networks nearby, "Join" with a password (8 to 63 characters, or none for a saved/open network), and "Forget" for saved networks.

**Fixed address**
- The existing fixed-address dialog now edits the connection that carries the traffic (NetworkManager's primary connection). Before, it picked the Wi-Fi whenever a radio was associated, even when the server was on cable.

**Safety: nothing here can leave the server unreachable**
- Every change that could cut the server off (make main, Wi-Fi off, join) returns a token. The browser has to reach the server again and confirm it with `POST /api/v1/network/confirm` within 60 seconds (`DBUS_HELPER_CHANGE_ROLLBACK_SECONDS`).
- If no confirm arrives, the helper undoes the change. Make main and join also run under a NetworkManager checkpoint (`CheckpointCreate`, 75 s), so NetworkManager rolls back by itself even if the helper process dies. For join, the checkpoint also deletes the new profile, and the server returns to the network it was on.
- A wrong Wi-Fi password is detected while joining (the device falls back to disconnected/failed) and rolled back right away, with a 401 "Could not join … Check the password."
- Turning Wi-Fi off, or forgetting the network the server is online through, is refused (409) when no other connection with a gateway remains.
- The UI says so before you confirm ("Safe to try. If this page cannot reach homeio again within a minute, the change is undone by itself."). All change routes require the password again (elevated session).

**How it works**
- The choice is a route metric, not a profile edit. The helper gives the chosen link a metric below all the others (50, or lower if needed; NetworkManager's defaults are 100 for wired and 600 for Wi-Fi) and applies it with `Device.Reapply`. The other links stay up as backup and take over if the main one drops.
- The choice is saved in `/var/lib/home-server/network-policy.json` (`{ primary, forgottenSsids }`, mode 0600, written atomically; path overridable with `HOMEIO_NETWORK_POLICY_PATH`). The helper applies it again 5 s after start and a few seconds after each connection change. This is needed on systems where netplan regenerates the NetworkManager profiles in `/run` at every boot (Raspberry Pi OS: `netplan-eth0`, `netplan-wlan0-*`): edits to those profiles would be lost, so they are left alone. Forgetting a netplan Wi-Fi is remembered in the same file and enforced the same way.
- Demo mode (`DEMO_MODE`) serves a made-up cable + Wi-Fi server and a few nearby networks, with the same confirm/undo flow in memory. No real interface is touched.

**Files**
- Helper (root, D-Bus): `services/dbus-helper/network-service.mjs` (devices, set primary, Wi-Fi on/off, guarded join, forget, confirm/undo, policy enforcement), `services/dbus-helper/network-policy.mjs` (policy file, metric plan, "is there another way out" check), `index.mjs` (new RPC methods, policy re-apply), `protocol.mjs` (allowed methods and parameter validation: interface names, SSID, UUID tokens), `config.mjs` (`CHANGE_ROLLBACK_SECONDS`).
- Server: `lib/server/modules/network/connections.ts` (input checks, demo state, calls to the helper), `connections-http.ts` (error mapping), `helper-client.ts` (new helper calls), `service.ts` (demo Wi-Fi scan), `lib/shared/contracts/network.ts` (`NetworkDevicesState`, `PendingNetworkChange`).
- UI: `modules/settings/components/sections/network-connections.tsx` (new), `network-section.tsx` (mounts it).
- Strings: the new UI text is in all five catalogs in `lib/i18n/messages/`.
- Tests: `services/dbus-helper/__tests__/network-routing.test.ts` (metric plan, way-out check, policy file), `services/dbus-helper/__tests__/protocol.test.ts` (new methods), `lib/server/modules/network/__tests__/connections.test.ts` (input checks and the demo flow).

**API** (all under `/api/v1/network`, `Cache-Control: no-store`)
- `GET /connections`: devices, main connection, choice, Wi-Fi radio state, saved networks.
- `PUT /primary` `{ iface: "eth0" | null }`: elevated session. Returns `{ token, rollbackSeconds }`.
- `PUT /wifi` `{ enabled }`: elevated session. Off returns a token; on needs no confirm.
- `POST /wifi/join` `{ ssid, password? }`: elevated session. Waits until the server is on the new network (up to about 50 s), then returns a token.
- `POST /wifi/forget` `{ ssid }`: elevated session.
- `POST /confirm` `{ token }`: keeps the change. Returns 410 if it was already undone or kept.

There is no database migration. The only new state is the policy file above. Docs are not touched.

## Type of change

- [ ] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (1829 tests)
- [x] `npm run lint` passes (0 errors)
- [x] If UI change — screenshot or description of how to verify included below

`npx tsc --noEmit` and `npm run build` also pass.

How to verify:
- With `DEMO_MODE=true`: open Settings › Network. The Connections card shows Cable (eth0) as Main and Wi-Fi (wlan0) with "Make main". Make Wi-Fi the main one, confirm with the password, and check that it stays after the page confirms. Then turn Wi-Fi off, join a nearby network and forget one.
- On a real server with cable and Wi-Fi: make Wi-Fi the main one and run `ip route` (the default route via wlan0 now has the lower metric). Reboot and check that it is still the main one. Choose "Automatic" to go back.
- Undo: make a change, then close the tab before it confirms (or unplug the link you are using). After about a minute the previous setup is back by itself.
- Refusal: on a Wi-Fi-only server, turning Wi-Fi off or forgetting the current network is refused.

## Screenshots (if applicable)

All prints are from demo mode, in English.

Desktop, the Connections and Wi-Fi cards:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/desktop-connections.png" width="800">

Making Wi-Fi the main connection, with the undo notice:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/desktop-make-main.png" width="800">

Wi-Fi card with networks nearby:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/desktop-wifi.png" width="800">

Joining a network:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/desktop-join.png" width="800">

Phone width:
<img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/iphone-connections.png" width="300"> <img src="https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/network-primary/iphone-make-main.png" width="300">
