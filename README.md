<img src="static/icons/icon.svg" width="96" height="96" alt="">

# nostrcheck keys

Nostr keys and identity, in your browser. This extension keeps your Nostr keys encrypted on your device and signs for the sites you allow.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/extension-dark.png">
  <img src="docs/images/extension-light.png" alt="Three windows of the extension. A warning before a list of people is emptied, a sign in with what to do next time, and the profile of the key.">
</picture>

**This is an early version and nobody outside the project has reviewed it. Use a test key.**

## What it does

- Signs for any site that uses NIP-07, with NIP-44 and NIP-04 encryption.
- Keeps several keys. Create them, import an nsec, a key in hex or an ncryptsec, and save protected copies.
- Asks before it signs, under its icon or in a small window, and says in plain words what the site wants.
- Shows what the site in front can do and takes it back. Each site can have its own key.
- Keeps a list of what was signed on each site, encrypted and for 30 days. You can turn it off.
- Reads your current profile or list before a site replaces it, and shows what would be lost, also when only the order changes. If most of a list would go, the window turns red. If it can't read it, it doesn't sign. If few of your own relays answered, it says so.
- Shows your profile name, your address and whether it points to your key.
- Edits your relays (kinds 10002 and 10050) and your file servers (kind 10063). If your own relays don't answer, you can still take them off your list, after a warning.

It works with any relay, any file server and any address provider.

It speaks English, Spanish, Catalan, German, French, Italian, Japanese and Portuguese. Another language is one more file in `src/i18n` and one in `static/_locales`, and the tests say what is missing.

## Build it

You need Node.js 20 or newer.

```
npm ci --ignore-scripts
npm run check
npm test
npm run build
```

The result is in `dist/chromium` and `dist/firefox`. It is not minified, so you can read it.

## Try it

In Chrome, Edge, Brave and other Chromium browsers, version 116 or newer

1. Open `chrome://extensions` (`edge://extensions` in Edge).
2. Turn on developer mode.
3. Choose "Load unpacked" and select the `dist/chromium` folder.

In Firefox 140 or newer

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose "Load Temporary Add-on" and select `dist/firefox/manifest.json`.
3. Firefox removes it when it closes, with the keys in it. Save a copy first.

The Firefox build was tried by hand in Firefox 162, on a computer.

Reload the pages that were already open. If you have another signer, turn it off while you try this one, because a page can only use one.

## Permissions

| Permission | Why |
|---|---|
| `storage` | Your encrypted keys, settings and site permissions are kept in the browser |
| `alarms` | To lock the keys after a time without use |
| `favicon` | To show the icon of a site from the ones the browser already has. Not in Firefox |
| `scripting` | To renew the script of the extension in the pages that are open when the extension is updated. Not in Firefox, which does it itself |
| `activeTab` | To know which site is in front when you open the popup, and only then |
| Read and change data on all sites | To offer `window.nostr` to the pages you visit. It adds that object and carries its messages, and does not read the page |

Firefox shows when installing that it handles personal information. It is your public key and what you publish, which go to your relays and to the sites you allow. Never your private keys.

There is no telemetry, no account and no remote code. The extension connects to your relays and your starting relays when you open its panel, when a site wants to replace a profile or a list, when a site you allowed asks for your relays, and to show the names of the people a note is for, never of private messages nor in a private window. It also asks the domain of your address where it points, and loads your profile picture from where it is kept. The signing window uses a small copy of that picture kept in the browser. They see your IP address, as with any Nostr app.

The starting relays are `wss://relay.nostrcheck.me`, `wss://relay.damus.io`, `wss://relay.primal.net`, `wss://nos.lol` and `wss://purplepag.es`. You can change them in the settings.

What is kept and what is sent is in [PRIVACY.md](PRIVACY.md).

## How keys are kept

- On disk each key is an ncryptsec ([NIP-49](https://github.com/nostr-protocol/nips/blob/master/49.md)) under your password. There is no mode without a password, and nobody can recover it.
- While unlocked, the keys are in the memory the browser gives to extensions (`storage.session`), which pages and content scripts can't read. The password is not kept.
- The list of what was signed is encrypted with a key that comes from each private one, so it can't be read while they are locked. Of private messages only how many is kept, and of private windows nothing.
- What a site was refused without asking you is only kept in memory until the browser closes, as what it was and how many times.
- They lock after 15 minutes without use, or the time you choose, and when the browser closes. If the stored copy of one is damaged, the others still open.
- Pages never get a private key. They don't get your public key either until you allow it.
- A site can be allowed to see your public key and relays, to encrypt messages, and to sign notes, reposts, reactions, comments, live chat, relay sign ins, file uploads and sign ins to its own address without asking, for 30 days at most. Reading private messages can be allowed too, on its own or with everything an app usually does. Profiles, lists, articles, deletions, wallet requests and sign ins to other addresses are asked every time. So is everything from a site without a secure connection, except one on this same computer (`localhost`), and everything in a private window.

A password doesn't protect you from a program that already controls your computer while the keys are unlocked.

## Security

See [SECURITY.md](SECURITY.md) to report a problem in private.

## Licence

[MIT](LICENSE)
