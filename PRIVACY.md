# Privacy

nostrcheck keys keeps your Nostr keys in your browser and signs for the sites you allow. It has no account, no ads, no analytics and no server that collects data about you.

## What stays in your browser

- Your private keys, encrypted with your password. They are never sent to anyone, us included, and nobody can recover the password.
- Your settings, which key each site gets and what each site can do.
- A list of what was signed on each site for 30 days, encrypted. Of private messages it only keeps how many. You can turn it off.
- A copy of your public profile and its pictures.
- What a site was refused without asking you, until the browser closes.

Removing the extension erases all of it. In the extension you can also remove a key or forget a site.

## What is sent, and to whom

- **Sites you allow** get your public key, the addresses of your relays if they ask for them, and what you sign, encrypt or decrypt for them. What they do with it is up to them.
- **Nostr relays**, yours and the starting ones in the settings, are asked for your public profile and lists, and for the public names of the people a note is for. They get what you publish from the extension. One of the starting relays, relay.nostrcheck.me, is run by the author of this extension. You can change them, and at least two are needed.
- **The domain of your Nostr address** is asked which key the address points to.
- **The server where your profile picture is** is asked for that picture.

All of them see your IP address and what they are asked for, as with any Nostr app. What is published on Nostr is public and may not be possible to erase.

The extension doesn't read the pages you visit. It notices that you press something in a page, only to know that a request is yours, and keeps neither what nor where.

We don't sell or give data to anyone, and don't use it for anything else than what is written here.

## Contact

Open an issue in the repository of the extension. Never send a private key.
